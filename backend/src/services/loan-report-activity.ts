import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';
import type { reportLoanPeriod } from '../schemas/report-period';

interface ActivityBucket {
  startDate: string;
  endDate: string;
  label: string;
  requests: number;
  returns: number;
}

interface ActivitySeries {
  granularity: 'day' | 'week' | 'month';
  buckets: ActivityBucket[];
  undatedReturns: number;
}

export async function loanReportActivity(period: ReturnType<typeof reportLoanPeriod>) {
  const dates = period.where.createdAt;

  function dateFilter(column: Prisma.Sql) {
    if (!dates) return Prisma.sql`TRUE`;
    // As colunas guardam instantes UTC em timestamps sem fuso. A string ISO mantém o Z no parâmetro.
    return Prisma.sql`
      ${column} >= (${dates.gte.toISOString()}::timestamptz AT TIME ZONE 'UTC')
      AND ${column} < (${dates.lt.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    `;
  }

  const [series] = await prisma.$queryRaw<ActivitySeries[]>(Prisma.sql`
    WITH events AS (
      SELECT "createdAt" AS happened_at, TRUE AS is_request
      FROM loans
      WHERE ${dateFilter(Prisma.sql`"createdAt"`)}
      UNION ALL
      SELECT "returnedDate", FALSE
      FROM loans
      WHERE "returnedDate" IS NOT NULL AND ${dateFilter(Prisma.sql`"returnedDate"`)}
    ),
    local_events AS (
      SELECT (happened_at AT TIME ZONE 'UTC' AT TIME ZONE ${LOAN_CAMPUS_TIME_ZONE})::date AS event_day, is_request
      FROM events
    ),
    requested_bounds AS (
      SELECT
        COALESCE(${period.range?.startDate ?? null}::date, min(event_day)) AS start_day,
        COALESCE(${period.range?.endDate ?? null}::date, max(event_day)) AS end_day
      FROM local_events
    ),
    bounds AS (
      SELECT *,
        CASE
          WHEN end_day - start_day < 31 THEN 'day'
          WHEN end_day - start_day < 92 THEN 'week'
          ELSE 'month'
        END AS granularity
      FROM requested_bounds
    ),
    counts AS (
      SELECT date_trunc(bounds.granularity, event_day::timestamp) AS bucket,
        count(*) FILTER (WHERE is_request)::int AS requests,
        count(*) FILTER (WHERE NOT is_request)::int AS returns
      FROM local_events CROSS JOIN bounds
      GROUP BY bucket
    ),
    calendar AS (
      SELECT
        greatest(bucket.start_at::date, bounds.start_day) AS start_date,
        least((bucket.start_at + size.step)::date - 1, bounds.end_day) AS end_date,
        COALESCE(counts.requests, 0) AS requests,
        COALESCE(counts.returns, 0) AS returns
      FROM bounds
      CROSS JOIN LATERAL (
        SELECT CASE bounds.granularity
          WHEN 'day' THEN interval '1 day'
          WHEN 'week' THEN interval '1 week'
          ELSE interval '1 month'
        END AS step
      ) AS size
      CROSS JOIN LATERAL generate_series(
        date_trunc(bounds.granularity, bounds.start_day::timestamp),
        date_trunc(bounds.granularity, bounds.end_day::timestamp),
        size.step
      ) AS bucket(start_at)
      LEFT JOIN counts ON counts.bucket = bucket.start_at
    )
    SELECT bounds.granularity,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'startDate', start_date,
          'endDate', end_date,
          'label', to_char(start_date, CASE bounds.granularity WHEN 'month' THEN 'MM/YYYY' ELSE 'DD/MM' END),
          'requests', requests,
          'returns', returns
        ) ORDER BY start_date)
        FROM calendar
      ), '[]'::jsonb) AS buckets,
      (SELECT count(*)::int FROM loans WHERE status = 'returned' AND "returnedDate" IS NULL) AS "undatedReturns"
    FROM bounds
  `);

  const totals = series.buckets.reduce(
    (total, bucket) => ({
      requests: total.requests + bucket.requests,
      returns: total.returns + bucket.returns,
    }),
    { requests: 0, returns: 0 },
  );

  return { ...series, totals };
}
