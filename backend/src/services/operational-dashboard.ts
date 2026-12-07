import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { reportLoanPeriod } from '../schemas/report-period';
import { returnScheduleWindow } from '../utils/loan-calendar-sql';
import { awaitingDecision } from '../utils/loan-status';
import { lowStockWhere, rankInventoryDemand } from './inventory-demand';

const sampleSize = 5;
const itemPreview = {
  items: {
    select: { inventoryItemName: true },
    orderBy: { id: 'asc' },
    take: 3,
  },
  _count: { select: { items: true } },
} satisfies Prisma.LoanSelect;

function equipmentSummary(loan: Prisma.LoanGetPayload<{ select: typeof itemPreview }>) {
  return {
    items: loan.items.map(item => item.inventoryItemName),
    extraItems: loan._count.items - loan.items.length,
  };
}

type ReturnGroup = 'overdue' | 'today' | 'upcoming';
type ReturnSelection = {
  overdue: number;
  today: number;
  upcoming: number;
  sample: { id: string; dueDay: string; group: ReturnGroup }[];
};

export function operationalDashboard(now = new Date()) {
  const period = reportLoanPeriod({ period: '30' }, now);
  const referenceDay = period.range!.endDate;
  const { openLoans, conditions, upcomingEnd } = returnScheduleWindow(referenceDay);

  return prisma.$transaction(async tx => {
    const [queueCounts, oldest, [returns], stockCounts, lowStock, quarantine, demand] = await Promise.all([
      tx.loan.groupBy({
        by: ['status'], where: { status: { in: awaitingDecision } }, _count: { _all: true },
      }),
      tx.loan.findMany({
        where: { status: { in: awaitingDecision } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, status: true, createdAt: true, ...itemPreview },
        take: sampleSize,
      }),
      tx.$queryRaw<ReturnSelection[]>(Prisma.sql`
        WITH open_loans AS (${openLoans}), classified AS (
          SELECT id, due_day, CASE
            WHEN ${conditions.overdue} THEN 'overdue'
            WHEN ${conditions.today} THEN 'today'
            WHEN ${conditions.upcoming} THEN 'upcoming'
          END AS bucket
          FROM open_loans
        )
        SELECT count(*) FILTER (WHERE bucket = 'overdue')::int AS overdue,
          count(*) FILTER (WHERE bucket = 'today')::int AS today,
          count(*) FILTER (WHERE bucket = 'upcoming')::int AS upcoming,
          coalesce((
            SELECT json_agg(json_build_object('id', id, 'dueDay', due_day::text, 'group', bucket)
              ORDER BY due_day, id)
            FROM (
              SELECT id, due_day, bucket FROM classified WHERE bucket IS NOT NULL
              ORDER BY due_day, id LIMIT ${sampleSize}
            ) AS preview
          ), '[]'::json) AS sample
        FROM classified
      `),
      tx.inventoryItem.groupBy({ by: ['availableQuantity'], where: lowStockWhere, _count: { _all: true } }),
      tx.inventoryItem.findMany({
        where: lowStockWhere,
        select: { id: true, name: true, availableQuantity: true, quarantinedQuantity: true },
        orderBy: [{ availableQuantity: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        take: sampleSize,
      }),
      tx.inventoryItem.aggregate({
        where: { isActive: true, quarantinedQuantity: { gt: 0 } },
        _sum: { quarantinedQuantity: true },
      }),
      rankInventoryDemand(period, undefined, tx, 'requests'),
    ]);

    const returnDetails = await tx.loan.findMany({
      where: { id: { in: returns.sample.map(row => row.id) } },
      select: { id: true, ...itemPreview },
    });
    const equipmentByLoan = new Map(returnDetails.map(row => [row.id, equipmentSummary(row)]));

    const pending = queueCounts.find(row => row.status === 'pending')?._count._all ?? 0;
    const inReview = queueCounts.find(row => row.status === 'in_review')?._count._all ?? 0;

    return {
      updatedAt: now.toISOString(),
      referenceDay,
      awaitingDecisionCount: pending + inReview,
      queue: {
        pending, inReview,
        oldest: oldest.map(row => ({
          id: row.id,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
          ...equipmentSummary(row),
        })),
      },
      returns: {
        overdue: returns.overdue,
        today: returns.today,
        upcoming: returns.upcoming,
        upcomingEnd,
        sample: returns.sample.map(row => ({ ...row, ...equipmentByLoan.get(row.id)! })),
      },
      stock: {
        empty: stockCounts.find(row => row.availableQuantity === 0)?._count._all ?? 0,
        oneLeft: stockCounts.find(row => row.availableQuantity === 1)?._count._all ?? 0,
        quarantined: quarantine._sum.quarantinedQuantity ?? 0,
        sample: lowStock,
      },
      demand: {
        range: period.range!,
        ranking: demand.map(({ itemId, itemName, requestCount }) => ({ itemId, itemName, requestCount })),
      },
    };
  }, { isolationLevel: 'RepeatableRead' });
}
