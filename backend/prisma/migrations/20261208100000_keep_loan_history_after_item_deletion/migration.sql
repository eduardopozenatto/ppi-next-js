BEGIN;

ALTER TABLE "loan_items" DROP CONSTRAINT "loan_items_inventoryItemId_fkey";
ALTER TABLE "loan_items" ALTER COLUMN "inventoryItemId" DROP NOT NULL;
ALTER TABLE "loan_items" ADD CONSTRAINT "loan_items_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "loan_items_inventoryItemId_idx" ON "loan_items"("inventoryItemId");

COMMIT;
