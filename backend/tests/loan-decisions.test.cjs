const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

test('envia a decisão apenas ao titular e somente após confirmar a transação', async t => {
  const loan = { id: 'pedido', borrowerId: 'aluno', items: [], status: 'pending',
    loanDate: new Date('2026-11-01T12:00:00Z'), dueDate: new Date('2026-11-30T12:00:00Z') };
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T12:00:00Z') });
  const tx = {
    loan: { findUnique: async () => loan, updateMany: async () => ({ count: 1 }) },
    loanItem: { findMany: async () => [] },
    notification: { create: async ({ data }) => data },
  };
  let failCommit = false;
  process.env.DATABASE_URL = 'postgres://localhost/test';
  process.env.JWT_SECRET = 'somente-para-teste-local';
  global.prisma = { $transaction: async run => {
    const result = await run(tx);
    if (failCommit) throw new Error('Transação revertida');
    return result;
  } };
  const { streamLoanDecisions } = require('../src/services/loan-notifications.ts');
  const { updateLoanStatus } = require('../src/controllers/loans.controller.ts');
  function connect(id) {
    const response = new EventEmitter();
    const messages = [];
    response.set = () => {};
    response.write = text => { if (text.startsWith('data:')) messages.push(text.trim()); };
    streamLoanDecisions({ user: { id } }, response);
    t.after(() => response.emit('close'));
    return { messages, response };
  }
  const owner = connect('aluno');
  const other = connect('colega');
  const res = { status() { return this; }, json() {} };
  async function decide(status) {
    let error;
    await updateLoanStatus({ user: { id: 'operador' }, params: { id: loan.id }, body: { status } },
      res, err => { error = err; });
    return error;
  }
  assert.equal(await decide('active'), undefined);
  assert.equal(await decide('cancelled'), undefined);
  failCommit = true;
  assert.ok(await decide('active'));
  owner.response.emit('close');
  failCommit = false;
  assert.equal(await decide('active'), undefined);
  assert.deepEqual(owner.messages, ['data: approval', 'data: rejection']);
  assert.deepEqual(other.messages, []);
});
