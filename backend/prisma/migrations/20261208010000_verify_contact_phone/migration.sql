BEGIN;

ALTER TABLE "users" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

CREATE TABLE "phone_verifications" (
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL,
    CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "phone_verifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;
