import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';
import { businessDaysBetweenSql, loanDueDaySql } from '../utils/loan-calendar-sql';

const CENTS_PER_EQUIPMENT_PER_DAY = 100;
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
  equipmentCount: number;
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
    const [resultPage] = await prisma.$queryRaw<{
      data: LateLoanEstimate[];
      total: number;
      totalEstimatedCents: string;
    }[]>(Prisma.sql`
      WITH calendar_days AS (
        SELECT l."id", l."borrowerId", u."name" AS "borrowerName", u."email" AS "borrowerEmail",
          ${loanDueDaySql(Prisma.sql`l."dueDate"`)} AS "dueDay",
          (l."returnedDate" AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date AS "returnedDay",
          (CURRENT_TIMESTAMP AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date AS "today"
        FROM "loans" l
        JOIN "users" u ON u."id" = l."borrowerId"
        WHERE (l."status" IN ('active', 'overdue') OR (l."status" = 'returned' AND l."returnedDate" IS NOT NULL))
          ${stateFilter}
          ${borrowerFilter}
      ), elapsed AS (
        SELECT *, ${businessDaysBetweenSql(Prisma.sql`"dueDay"`, Prisma.sql`COALESCE("returnedDay", "today")`)} AS "lateDays"
        FROM calendar_days
        WHERE COALESCE("returnedDay", "today") > "dueDay"
      ), late AS (
        SELECT * FROM elapsed WHERE "lateDays" > 0
      ), equipment_by_loan AS (
        SELECT li."loanId", COUNT(DISTINCT CASE
          WHEN li."inventoryItemId" IS NOT NULL THEN 'id:' || li."inventoryItemId"
          ELSE 'nome:' || normalize(lower(btrim(li."inventoryItemName")))
        END) AS "equipmentCount"
        FROM "loan_items" li
        JOIN late ON late.id = li."loanId"
        WHERE li.quantity > 0
        GROUP BY li."loanId"
      ), estimates AS (
        SELECT late.*, COALESCE(equipment."equipmentCount", 0) AS "equipmentCount",
          late."lateDays"::numeric * COALESCE(equipment."equipmentCount", 0) * ${CENTS_PER_EQUIPMENT_PER_DAY}::integer AS "estimatedCents"
        FROM late
        LEFT JOIN equipment_by_loan equipment ON equipment."loanId" = late.id
      ), page_rows AS (
        SELECT "id", "borrowerName", "borrowerEmail", "dueDay", "returnedDay", "lateDays", "equipmentCount", "estimatedCents",
          SUM("estimatedCents") OVER (PARTITION BY "borrowerId") AS "borrowerTotalCents"
        FROM estimates
        ORDER BY "lateDays" DESC, "id"
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
      )
      SELECT COALESCE((SELECT jsonb_agg(row_to_json(p) ORDER BY p."lateDays" DESC, p."id") FROM page_rows p), '[]'::jsonb) AS "data",
        COUNT(*)::integer AS "total",
        COALESCE(SUM("estimatedCents"), 0)::text AS "totalEstimatedCents"
      FROM estimates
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
