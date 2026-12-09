const { test } = require('node:test');
const assert = require('node:assert/strict');

test('pedido com dois itens notifica uma vez por aprovador efetivo', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T12:00:00Z') });
  const notices = [];
  let stock = 2;
  function candidate(id, base, overrides = []) {
    return {
      id, tagId: 'atual', tag: { permissions: { aprovar_emprestimos: base } },
      permissionOverrides: overrides.map(([tagId, grant]) => ({
        tagId, customOverrides: { aprovar_emprestimos: grant },
      })),
    };
  }
  const tx = {
    $queryRaw: async () => [],
    loanRequestCalendar: { findUnique: async () => null },
    loanRequestCalendarEvent: { findFirst: async () => null },
    inventoryItem: {
      findUnique: async ({ where }) => ({ ...where, isActive: true, availableQuantity: where.id === 'b' ? stock : 2 }),
      updateMany: async () => ({ count: 1 }),
    },
    loan: { create: async () => ({ id: 'pedido' }) },
    user: { findUnique: async () => ({ id: "titular" }), findMany: async ({ where }) => {
      assert.equal(where.isActive, true);
      assert.equal(where.id.not, 'titular');
      return [
        candidate('pela-tag', true), candidate('concedido', false, [['atual', true]]),
        candidate('revogado', true, [['atual', false]]), candidate('tag-antiga', false, [['anterior', true]]),
      ];
    } },
    notification: { createMany: async ({ data }) => notices.push(...data) },
  };
  process.env.DATABASE_URL = 'postgres://localhost/test';
  process.env.JWT_SECRET = 'somente-para-teste-local';
  global.prisma = { $transaction: run => run(tx) };
  const { createLoan } = require('../src/controllers/loans.controller.ts');
  async function request() {
    let error;
    await createLoan({
      user: { id: 'titular' },
      body: { dueDate: '2026-12-01T12:00:00Z', items: ['a', 'b'].map(id => ({ inventoryItemId: id, quantity: 1 })) },
    }, { status() { return this; }, json() {} }, err => { error = err; });
    return error;
  }
  assert.equal(await request(), undefined);
  assert.deepEqual(notices.map(n => [n.userId, n.type]), [['pela-tag', 'loan_request'], ['concedido', 'loan_request']]);
  assert.ok(notices.every(n => n.loanId === 'pedido' && n.body === 'O pedido aguarda análise.'));
  stock = 0;
  assert.equal((await request()).statusCode, 400);
  assert.equal(notices.length, 2);
});
