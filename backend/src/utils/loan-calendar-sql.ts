import { Prisma } from '../generated/prisma/client';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';
import { businessDayAfter } from './business-days';

export function loanDueDaySql(column: Prisma.Sql) {
  // Os vencimentos antigos à meia-noite UTC já representam o dia civil.
  return Prisma.sql`CASE WHEN ${column}::time = TIME '00:00:00' THEN ${column}::date
    ELSE (${column} AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date END`;
}

// Mesma regra de businessDaysBetween, sem expandir uma linha por dia do atraso.
export function businessDaysBetweenSql(start: Prisma.Sql, end: Prisma.Sql) {
  return Prisma.sql`(
    SELECT elapsed / 7 * 5
      + least(5, weekday + elapsed % 7) - least(5, weekday)
      + least(5, greatest(0, weekday + elapsed % 7 - 7))
    FROM (
      SELECT greatest(0, ${end} - ${start}) AS elapsed,
        extract(isodow FROM ${start})::int AS weekday
    ) AS period
  )`;
}

export function returnScheduleWindow(today: string) {
  const upcomingEnd = businessDayAfter(today, 7);
  // No fim de semana, o último dia útil continua na faixa atual da agenda.
  const lastBusinessDay = Prisma.sql`today - greatest(0, extract(isodow FROM today)::int - 5)`;

  return {
    upcomingEnd,
    openLoans: Prisma.sql`
      SELECT id, ${loanDueDaySql(Prisma.sql`"dueDate"`)} AS due_day, ${today}::date AS today
      FROM loans WHERE status IN ('active', 'overdue')
    `,
    conditions: {
      overdue: Prisma.sql`due_day < ${lastBusinessDay}`,
      today: Prisma.sql`due_day BETWEEN ${lastBusinessDay} AND today`,
      upcoming: Prisma.sql`due_day > today AND due_day <= ${upcomingEnd}::date
        AND extract(isodow FROM due_day) <= 5`,
    },
  };
}
