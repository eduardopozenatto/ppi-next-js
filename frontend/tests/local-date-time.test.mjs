import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateEntry, displayReturnDay, isTime24, parseReturnDay, timeEntry } from '../lib/local-date-time.ts';
import { parseAppointment } from '../lib/loan-appointment.ts';

test('digita e lê datas no formato brasileiro com validação de dias reais', () => {
  assert.equal(dateEntry('15122026'), '15/12/2026');
  assert.equal(displayReturnDay('2026-12-15'), '15/12/2026');
  assert.equal(parseReturnDay('15/12/2026'), '2026-12-15');
  assert.equal(parseReturnDay('29/02/2028'), '2028-02-29');
  assert.equal(parseReturnDay('29/02/2026'), '');
  assert.equal(parseReturnDay('12/15/2026'), '');
});

test('usa horário de 24 horas e mantém a conversão para o fuso do campus', () => {
  assert.equal(timeEntry('1340'), '13:40');
  for (const value of ['00:00', '13:40', '23:59']) assert.ok(isTime24(value), value);
  for (const value of ['', '1:4', '24:00', '13:60', '1:40 PM']) assert.ok(!isTime24(value), value);
  assert.equal(parseAppointment('2026-12-15T13:40'), '2026-12-15T16:40:00.000Z');
});
