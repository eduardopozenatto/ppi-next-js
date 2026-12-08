const { test } = require('node:test');
const assert = require('node:assert/strict');
const { businessDayAfter, businessDaysBetween } = require('../src/utils/business-days.ts');
const { createLoanSchema } = require('../src/schemas/loan.schema.ts');
const { approvalDateError, loanDateAfter, loanReturnDateSchema } = require('../../frontend/lib/validations/loan.ts');

test('usa os mesmos limites úteis na API, nos formulários e na aprovação', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-28T02:00:00Z') });
  const dueDate = day => createLoanSchema.safeParse({
    items: [{ inventoryItemId: 'material', quantity: 1 }], dueDate: day + 'T12:00:00Z',
  });
  assert.equal(loanDateAfter(7), '2026-12-08');
  assert.equal(loanDateAfter(30), '2027-01-08');
  assert.equal(businessDayAfter('2026-11-27', 7), loanDateAfter(7));
  assert.equal(businessDayAfter('2026-11-27', 30), loanDateAfter(30));
  assert.equal(dueDate('2026-12-07').success, false);
  assert.equal(dueDate('2026-12-08').success, true);
  assert.equal(dueDate('2027-01-08').success, true);
  assert.equal(dueDate('2027-01-11').success, false);
  assert.equal(dueDate('2026-12-12').success, false);
  assert.equal(loanReturnDateSchema.safeParse('07/12/2026').success, false);
  assert.equal(loanReturnDateSchema.safeParse('08/12/2026').success, true);
  assert.equal(loanReturnDateSchema.safeParse('08/01/2027').success, true);
  assert.equal(loanReturnDateSchema.safeParse('11/01/2027').success, false);
  assert.match(approvalDateError('2026-12-07', '2026-11-27T12:00:00Z'), /7 dias úteis/);
  assert.equal(approvalDateError('2026-12-08', '2026-11-27T12:00:00Z'), '');
});

test('conta dias de atraso após o vencimento sem incluir sábados ou domingos', () => {
  assert.equal(businessDaysBetween('2026-11-27', '2026-11-29'), 0);
  assert.equal(businessDaysBetween('2026-11-27', '2026-11-30'), 1);
  assert.equal(businessDaysBetween('2026-11-27', '2026-12-01'), 2);
  assert.equal(businessDaysBetween('2026-11-27', '2026-12-18'), 15);
});
