BEGIN;

CREATE TABLE "inventory_item_categories" (
    "itemId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "position" INTEGER NOT NULL CHECK ("position" BETWEEN 1 AND 3),
    CONSTRAINT "inventory_item_categories_pkey" PRIMARY KEY ("itemId", "categoryId"),
    CONSTRAINT "inventory_item_categories_itemId_position_key" UNIQUE ("itemId", "position"),
    CONSTRAINT "inventory_item_categories_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "inventory_item_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "inventory_item_categories_categoryId_idx" ON "inventory_item_categories"("categoryId");

COMMIT;
