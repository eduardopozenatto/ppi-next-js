ALTER TYPE "NotificationType" ADD VALUE 'announcement';
CREATE TYPE "CatalogEmailStatus" AS ENUM ('pending', 'sending', 'sent', 'cancelled', 'failed', 'uncertain');

ALTER TABLE "users"
    ADD COLUMN "catalogNotifyInApp" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "catalogNotifyEmail" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "notifications" ADD COLUMN "itemId" TEXT, ADD COLUMN "senderName" TEXT;

-- Legacy inventory is already known to the catalog, including inactive items.
ALTER TABLE "inventory_items" ADD COLUMN "catalogPublished" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "inventory_items" ALTER COLUMN "catalogPublished" SET DEFAULT false;

CREATE TABLE "announcements" (
    "id" TEXT PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tagIds" TEXT[] NOT NULL,
    "delivered" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "announcements_authorId_requestId_key" ON "announcements"("authorId", "requestId");

CREATE TABLE "catalog_publications" (
    "itemId" TEXT PRIMARY KEY REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3)
);
CREATE INDEX "catalog_publications_processedAt_createdAt_idx" ON "catalog_publications"("processedAt", "createdAt");

CREATE TABLE "catalog_email_deliveries" (
    "itemId" TEXT NOT NULL REFERENCES "catalog_publications"("itemId") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "status" "CatalogEmailStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    PRIMARY KEY ("itemId", "userId")
);
CREATE INDEX "catalog_email_deliveries_userId_idx" ON "catalog_email_deliveries"("userId");
CREATE INDEX "catalog_email_deliveries_status_nextAttempt_idx" ON "catalog_email_deliveries"("status", "nextAttempt");
