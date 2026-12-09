CREATE TABLE "stored_photos" (
    "id" UUID NOT NULL,
    "contentType" TEXT NOT NULL,
    "contents" BYTEA NOT NULL,
    "userId" TEXT,
    "itemId" TEXT,

    CONSTRAINT "stored_photos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stored_photos_owner_check" CHECK (("userId" IS NULL) <> ("itemId" IS NULL)),
    CONSTRAINT "stored_photos_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "stored_photos_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "stored_photos_userId_key" ON "stored_photos"("userId");
CREATE UNIQUE INDEX "stored_photos_itemId_key" ON "stored_photos"("itemId");
