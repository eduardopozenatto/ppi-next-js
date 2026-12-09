import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { itemCategoryIdsCondition } from './inventory-categories';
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

export const demandStatuses = ['active', 'overdue', 'returned'] as const;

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
  const byCategory = categoryId ? Prisma.sql`AND ${itemCategoryIdsCondition([categoryId])}` : Prisma.empty;

  const rankedBy = order === 'requests'
    ? Prisma.sql`"requestCount" DESC, "borrowedQuantity" DESC`
    : Prisma.sql`"borrowedQuantity" DESC, "requestCount" DESC`;

  return db.$queryRaw<DemandRow[]>(Prisma.sql`
    SELECT i.id AS "itemId", i.name AS "itemName", concat_ws(' · ', c.name, (
        SELECT string_agg(extra.name, ' · ' ORDER BY ic.position)
        FROM inventory_item_categories ic JOIN categories extra ON extra.id = ic."categoryId"
        WHERE ic."itemId" = i.id
      )) AS "categoryName",
      i."isActive", i."availableQuantity",
      sum(li.quantity)::double precision AS "borrowedQuantity",
      count(DISTINCT li."loanId")::int AS "requestCount"
    FROM loan_items li
    JOIN loans l ON l.id = li."loanId"
    JOIN inventory_items i ON i.id = li."inventoryItemId"
    JOIN categories c ON c.id = i."categoryId"
    WHERE l.status IN (${Prisma.join(demandStatuses.map(status => Prisma.sql`${status}::"LoanStatus"`))})
      ${byDate}
      ${byCategory}
    GROUP BY i.id, c.name
    ORDER BY ${rankedBy}, i.name ASC, i.id ASC
    LIMIT 5
  `);
}

export async function inventoryLowStock(db: Prisma.TransactionClient, includeItems = true) {
  if (!includeItems) {
    const groups = await db.inventoryItem.groupBy({
      by: ['availableQuantity'], where: lowStockWhere, _count: { _all: true },
    });
    return {
      emptyCount: groups.find(group => group.availableQuantity === 0)?._count._all ?? 0,
      oneLeftCount: groups.find(group => group.availableQuantity === 1)?._count._all ?? 0,
    };
  }

  const items = await db.inventoryItem.findMany({
    where: lowStockWhere,
    select: { id: true, name: true, availableQuantity: true, category: { select: { name: true } } },
    orderBy: [{ availableQuantity: 'asc' }, { name: 'asc' }, { id: 'asc' }],
  });
  const emptyCount = items.filter(item => item.availableQuantity === 0).length;
  return { emptyCount, oneLeftCount: items.length - emptyCount, items };
}

export async function inventoryDemand(
  period: ReturnType<typeof reportLoanPeriod>, categoryId?: string, includeLowStock = true,
  order: 'quantity' | 'requests' = 'quantity',
) {
  if (!includeLowStock) {
    return { range: period.range, ranking: await rankInventoryDemand(period, categoryId, prisma, order) };
  }

  return prisma.$transaction(async tx => {
    const [ranking, lowStock] = await Promise.all([
      rankInventoryDemand(period, categoryId, tx, order),
      inventoryLowStock(tx),
    ]);
    return { range: period.range, ranking, lowStock };
  }, { isolationLevel: 'RepeatableRead' });
}
