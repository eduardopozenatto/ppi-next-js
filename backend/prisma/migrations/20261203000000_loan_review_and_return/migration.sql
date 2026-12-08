ALTER TYPE "LoanStatus" ADD VALUE 'in_review';

CREATE TYPE "LoanReturnCondition" AS ENUM ('normal', 'damaged');

ALTER TABLE "loans"
  ADD COLUMN "returnCondition" "LoanReturnCondition",
  ADD COLUMN "returnObservation" TEXT;
