import { Prisma } from '../generated/prisma/client';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';

export function loanDueDaySql(column: Prisma.Sql) {
  // Os vencimentos antigos à meia-noite UTC já representam o dia civil.
  return Prisma.sql`CASE WHEN ${column}::time = TIME '00:00:00' THEN ${column}::date
    ELSE (${column} AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date END`;
}
