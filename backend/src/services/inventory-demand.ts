import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import type { reportLoanPeriod } from '../schemas/report-period';

interface DemandRow {
  itemId: string;
  itemName: string;
  categoryName: string;
  isActive: boolean;
  availableQuantity: number;
  borrowedQuantity: number;
  requestCount: number;
}

export const lowStockWhere = {
  isActive: true, availableQuantity: { in: [0, 1] },
} satisfies Prisma.InventoryItemWhereInput;

export function rankInventoryDemand(
  period: ReturnType<typeof reportLoanPeriod>,
  categoryId?: string,
  db: Prisma.TransactionClient = prisma,
  order: 'quantity' | 'requests' = 'quantity',
) {
  const dates = period.where.createdAt;
  const byDate = dates ? Prisma.sql`
    AND l."createdAt" >= (${dates.gte.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    AND l."createdAt" < (${dates.lt.toISOString()}::timestamptz AT TIME ZONE 'UTC')
  ` : Prisma.empty;
  const byCategory = categoryId ? Prisma.sql`AND i."categoryId" = ${categoryId}` : Prisma.empty;

  const rankedBy = order === 'requests'
    ? Prisma.sql`"requestCount" DESC, "borrowedQuantity" DESC`
    : Prisma.sql`"borrowedQuantity" DESC, "requestCount" DESC`;

  return db.$queryRaw<DemandRow[]>(Prisma.sql`
    SELECT i.id AS "itemId", i.name AS "itemName", c.name AS "categoryName",
      i."isActive", i."availableQuantity",
      sum(li.quantity)::double precision AS "borrowedQuantity",
      count(DISTINCT li."loanId")::int AS "requestCount"
    FROM loan_items li
    JOIN loans l ON l.id = li."loanId"
    JOIN inventory_items i ON i.id = li."inventoryItemId"
    JOIN categories c ON c.id = i."categoryId"
    WHERE l.status IN ('active', 'overdue', 'returned')
      ${byDate}
      ${byCategory}
    GROUP BY i.id, c.name
    ORDER BY ${rankedBy}, i.name ASC, i.id ASC
    LIMIT 5
  `);
}

export async function inventoryDemand(period: ReturnType<typeof reportLoanPeriod>, categoryId?: string) {
  const [ranking, items] = await prisma.$transaction([
    rankInventoryDemand(period, categoryId),
    prisma.inventoryItem.findMany({
      where: lowStockWhere,
      select: {
        id: true, name: true, availableQuantity: true,
        category: { select: { name: true } },
      },
      orderBy: [{ availableQuantity: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    }),
  ], { isolationLevel: 'RepeatableRead' });
  const emptyCount = items.filter(item => item.availableQuantity === 0).length;

  return {
    range: period.range,
    ranking,
    lowStock: { emptyCount, oneLeftCount: items.length - emptyCount, items },
  };
}
