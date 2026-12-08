import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePickup, pickupInputValue } from "../lib/loan-pickup.ts";

test("converte a retirada entre o horário civil de São Paulo e UTC", () => {
  assert.equal(parsePickup("2027-01-25T09:00"), "2027-01-25T12:00:00.000Z");
  assert.equal(parsePickup("2027-01-25T21:30"), "2027-01-26T00:30:00.000Z");
  assert.equal(pickupInputValue("2027-01-26T00:30:00.000Z"), "2027-01-25T21:30");
  assert.equal(parsePickup("2027-02-30T09:00"), null);
  assert.equal(parsePickup(""), null);
});
