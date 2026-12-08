CREATE TABLE "password_recoveries" (
  "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL
);

-- Revoke pending codes issued before recovery and phone verification were separated.
UPDATE "password_reset_codes" SET "used" = true WHERE NOT "used";
