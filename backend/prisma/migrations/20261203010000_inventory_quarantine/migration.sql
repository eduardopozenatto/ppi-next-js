ALTER TABLE "inventory_items"
ADD COLUMN "quarantinedQuantity" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "inventory_items"
ADD CONSTRAINT "inventory_items_quarantine_balance"
CHECK ("quarantinedQuantity" >= 0 AND (
  "quarantinedQuantity" = 0 OR
  ("availableQuantity" >= 0 AND "loanedQuantity" >= 0 AND
    "availableQuantity"::bigint + "loanedQuantity" + "quarantinedQuantity" <= "quantity")
));

ALTER TABLE "loan_items"
ADD COLUMN "damagedQuantity" INTEGER,
ADD CONSTRAINT "loan_items_damaged_quantity_within_loan"
CHECK ("damagedQuantity" IS NULL OR ("damagedQuantity" >= 0 AND "damagedQuantity" <= "quantity"));

CREATE TABLE "quarantine_releases" (
  "id" TEXT NOT NULL,
  "inventoryItemId" TEXT NOT NULL,
  "releasedById" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quarantine_releases_pkey" PRIMARY KEY ("id")
);
