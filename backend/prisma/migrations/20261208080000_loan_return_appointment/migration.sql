BEGIN;

ALTER TABLE "loans"
    ADD COLUMN "proposedReturnAt" TIMESTAMP(3),
    ADD COLUMN "confirmedReturnAt" TIMESTAMP(3);

CREATE INDEX "loans_confirmedReturnAt_idx" ON "loans"("confirmedReturnAt");

COMMIT;
