import { test } from "node:test";
import assert from "node:assert/strict";
import { periodDates, shiftPeriod, validCalendarDate } from "../app/(auth)/approvals/calendar-dates.ts";

test("mantém os limites do calendário na virada de mês e ano", () => {
  assert.deepEqual(periodDates("2027-01-01", "week"), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(periodDates("2021-02-09", "month"), { from: "2021-02-01", to: "2021-02-28" });
  assert.deepEqual(periodDates("2028-02-29", "year"), { from: "2028-01-01", to: "2028-12-31" });
});

test("avança mantendo o dia quando ele existe no período de destino", () => {
  assert.equal(shiftPeriod("2028-01-31", "month", 1), "2028-02-29");
  assert.equal(shiftPeriod("2028-02-29", "year", 1), "2029-02-28");
  assert.equal(shiftPeriod("2027-01-01", "week", -1), "2026-12-25");
  assert.equal(validCalendarDate("2027-02-29"), false);
  assert.equal(validCalendarDate("2028-02-29"), true);
});
