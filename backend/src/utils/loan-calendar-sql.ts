import { Prisma } from '../generated/prisma/client';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';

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
