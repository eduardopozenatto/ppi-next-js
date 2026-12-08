BEGIN;

ALTER TABLE "loan_request_calendar" ADD COLUMN "weeklyWindows" JSONB;

UPDATE "loan_request_calendar" AS calendar
SET "weeklyWindows" = (
  SELECT jsonb_agg(
    CASE WHEN day = ANY(calendar."weekdays")
      THEN jsonb_build_array(jsonb_build_object('opening', calendar."opening", 'closing', calendar."closing"))
      ELSE '[]'::jsonb END
    ORDER BY day
  )
  FROM generate_series(1, 7) AS weekdays(day)
);

COMMIT;
