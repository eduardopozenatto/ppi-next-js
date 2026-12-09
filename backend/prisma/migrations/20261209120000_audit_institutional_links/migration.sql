BEGIN;

CREATE TABLE "institutional_link_audits" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "InstitutionalProvider" NOT NULL,
  "outcome" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "institutional_link_audits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "institutional_link_audits_outcome_check" CHECK ("outcome" IN ('linked', 'provider_confirmed'))
);

CREATE INDEX "institutional_link_audits_userId_createdAt_idx" ON "institutional_link_audits"("userId", "createdAt");

COMMIT;
