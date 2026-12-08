BEGIN;

ALTER TABLE "loan_request_calendar_events" ADD COLUMN "windows" JSONB;

UPDATE "loan_request_calendar_events"
SET "windows" = jsonb_build_array(jsonb_build_object('opening', "opening", 'closing', "closing"))
WHERE "type" = 'special_hours';

COMMIT;
