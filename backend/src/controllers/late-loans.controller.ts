import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';

const CENTS_PER_DAY = 100;
const PAGE_SIZE = 10;

const lateLoanQuery = z.object({
  state: z.enum(['open', 'returned']).optional(),
  search: z.string().trim().max(254).default(''),
  page: z.number().int().min(1).max(1_000_000).default(1),
});

interface LateLoanEstimate {
  id: string;
  borrowerName: string;
  borrowerEmail: string;
  dueDay: string;
  returnedDay: string | null;
  lateDays: number;
  estimatedCents: number;
  borrowerTotalCents: number;
}

export async function listLateLoanEstimates(req: Request, res: Response, next: NextFunction) {
  const result = lateLoanQuery.safeParse(req.body);
  if (!result.success) {
    next(new AppError('Filtros inválidos.', 400, result.error.flatten().fieldErrors));
    return;
  }

  const { search, state, page } = result.data;
  const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
  const borrowerFilter = search
    ? Prisma.sql`AND (u."name" ILIKE ${pattern} OR u."email" ILIKE ${pattern})`
    : Prisma.empty;
  const stateFilter = state === 'open'
    ? Prisma.sql`AND l."status" IN ('active', 'overdue')`
    : state === 'returned'
      ? Prisma.sql`AND l."status" = 'returned'`
      : Prisma.empty;

  try {
    // Same due-date convention as loanCalendarDay: legacy UTC midnight stores a civil date.
    const [resultPage] = await prisma.$queryRaw<{
      data: LateLoanEstimate[];
      total: number;
      totalEstimatedCents: bigint;
    }[]>(Prisma.sql`
      WITH calendar_days AS (
        SELECT l."id", l."borrowerId", u."name" AS "borrowerName", u."email" AS "borrowerEmail",
          CASE WHEN l."dueDate"::time = TIME '00:00:00' THEN l."dueDate"::date
            ELSE (l."dueDate" AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date
          END AS "dueDay",
          (l."returnedDate" AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date AS "returnedDay",
          (CURRENT_TIMESTAMP AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date AS "today"
        FROM "loans" l
        JOIN "users" u ON u."id" = l."borrowerId"
        WHERE (l."status" IN ('active', 'overdue') OR (l."status" = 'returned' AND l."returnedDate" IS NOT NULL))
          ${stateFilter}
          ${borrowerFilter}
      ), late AS (
        SELECT *, (COALESCE("returnedDay", "today") - "dueDay") AS "lateDays"
        FROM calendar_days
        WHERE COALESCE("returnedDay", "today") > "dueDay"
      ), page_rows AS (
        SELECT "id", "borrowerName", "borrowerEmail", "dueDay", "returnedDay", "lateDays",
          "lateDays" * ${CENTS_PER_DAY}::integer AS "estimatedCents",
          SUM("lateDays" * ${CENTS_PER_DAY}::integer) OVER (PARTITION BY "borrowerId") AS "borrowerTotalCents"
        FROM late
        ORDER BY "lateDays" DESC, "id"
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
      )
      SELECT COALESCE((SELECT jsonb_agg(row_to_json(p) ORDER BY p."lateDays" DESC, p."id") FROM page_rows p), '[]'::jsonb) AS "data",
        COUNT(*)::integer AS "total",
        COALESCE(SUM("lateDays" * ${CENTS_PER_DAY}::integer), 0)::bigint AS "totalEstimatedCents"
      FROM late
    `);

    res.status(200).json({
      ...resultPage,
      totalEstimatedCents: Number(resultPage.totalEstimatedCents),
      page,
      perPage: PAGE_SIZE,
      totalPages: Math.ceil(resultPage.total / PAGE_SIZE),
    });
  } catch (error) {
    next(error);
  }
}
