CREATE TABLE "loan_request_calendar" (
    "id" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "weekdays" INTEGER[] NOT NULL,
    "opening" INTEGER NOT NULL,
    "closing" INTEGER NOT NULL,
    "blockedDates" TEXT[] NOT NULL,

    CONSTRAINT "loan_request_calendar_pkey" PRIMARY KEY ("id")
);
