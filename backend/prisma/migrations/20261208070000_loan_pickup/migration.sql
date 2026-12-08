ALTER TABLE "loans"
    ADD COLUMN "proposedPickupAt" TIMESTAMP(3),
    ADD COLUMN "confirmedPickupAt" TIMESTAMP(3);

CREATE INDEX "loans_confirmedPickupAt_idx" ON "loans"("confirmedPickupAt");
