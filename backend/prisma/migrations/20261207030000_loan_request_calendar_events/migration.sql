BEGIN;

CREATE TYPE "LoanRequestCalendarEventType" AS ENUM ('holiday', 'closure', 'special_hours', 'notice');

CREATE TABLE "loan_request_calendar_events" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" "LoanRequestCalendarEventType" NOT NULL,
    "title" TEXT NOT NULL,
    "observation" TEXT,
    "opening" INTEGER,
    "closing" INTEGER,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "loan_request_calendar_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loan_request_calendar_events_window_check" CHECK (
        ("type" = 'special_hours' AND "opening" IS NOT NULL AND "closing" IS NOT NULL
         AND "opening" >= 0 AND "closing" <= 1440 AND "opening" < "closing")
        OR ("type" <> 'special_hours' AND "opening" IS NULL AND "closing" IS NULL)
    )
);

CREATE INDEX "loan_request_calendar_events_date_idx" ON "loan_request_calendar_events"("date");
CREATE UNIQUE INDEX "loan_request_calendar_events_operational_date_key"
    ON "loan_request_calendar_events"("date") WHERE "type" <> 'notice';

INSERT INTO "loan_request_calendar_events" ("id", "date", "type", "title")
SELECT 'legacy-' || dates.day, dates.day, 'closure', 'Bloqueio de solicitações'
FROM (
    SELECT DISTINCT unnest("blockedDates") AS day
    FROM "loan_request_calendar" WHERE "id" = 1
) AS dates;

COMMIT;
