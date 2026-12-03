const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('preserva a reserva na análise e registra a devolução uma única vez', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tag = await prisma.tag.create({
    data: { name: prefix, color: '#000000', description: '', permissions: { aprovar_emprestimos: true } },
  });
  const student = await prisma.user.create({
    data: { name: 'Aluno', email: prefix + '-aluno@example.test', password: 'fixture' },
  });
  const approver = await prisma.user.create({
    data: { name: 'Operador', email: prefix + '-operador@example.test', password: 'fixture', tagId: tag.id },
  });
  const category = await prisma.category.create({ data: { name: prefix } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loanItem.deleteMany({ where: { loan: { borrowerId: student.id } } });
    await prisma.loan.deleteMany({ where: { borrowerId: student.id } });
    await prisma.inventoryItem.deleteMany({ where: { categoryId: category.id } });
    await prisma.category.delete({ where: { id: category.id } });
    await prisma.user.deleteMany({ where: { id: { in: [student.id, approver.id] } } });
    await prisma.tag.delete({ where: { id: tag.id } });
    await prisma.$disconnect();
  });

  const future = new Date();
  future.setUTCHours(12, 0, 0, 0);
  future.setUTCDate(future.getUTCDate() + 14);
  while ([0, 6].includes(future.getUTCDay())) future.setUTCDate(future.getUTCDate() + 1);
  const past = new Date(Date.now() - 2 * 86_400_000);
  async function fixture(status, dueDate = future) {
    const item = await prisma.inventoryItem.create({
      data: { name: randomUUID(), categoryId: category.id, quantity: 1,
        availableQuantity: 0, loanedQuantity: status === 'active' ? 1 : 0 },
    });
    const loan = await prisma.loan.create({ data: {
      status, borrowerId: student.id, loanDate: new Date(), dueDate,
      items: { create: { inventoryItemId: item.id, inventoryItemName: item.name, quantity: 1 } },
    } });
    return { loan, item };
  }

  function request(user, path, method = 'GET', body) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/loans${path}`, {
      method,
      headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  }

  const transition = (loan, status, details) => request(approver, `/${loan.id}/status`, 'PUT', { status, ...details });
  const stock = async item => {
    const row = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    return [row.availableQuantity, row.loanedQuantity];
  };
  const { loan, item } = await fixture('pending');
  assert.equal((await request(student, `/${loan.id}/status`, 'PUT', { status: 'in_review' })).status, 403);
  assert.equal((await transition(loan, 'in_review', { returnCondition: 'damaged' })).status, 400);
  assert.equal((await transition(loan, 'in_review')).status, 200);
  assert.equal((await (await request(student, '/?status=awaiting_decision')).json()).total, 1);
  assert.equal((await request(student, `/${loan.id}`, 'PATCH', { notes: 'Revisado' })).status, 200);
  assert.deepEqual(await stock(item), [0, 0]);
  assert.equal((await transition(loan, 'active', { labObservation: 'Aprovado' })).status, 200);
  assert.deepEqual(await stock(item), [0, 1]);
  assert.equal((await transition(loan, 'returned', { returnCondition: 'normal', returnObservation: 'x'.repeat(501) })).status, 400);
  assert.equal((await transition(loan, 'returned', { returnCondition: 'normal' })).status, 200);
  const { data: returned } = await (await request(student, `/${loan.id}`)).json();
  assert.equal(returned.returnedLate, false);
  assert.equal(returned.returnCondition, 'normal');
  assert.equal(returned.labObservation, 'Aprovado');
  assert.deepEqual(await stock(item), [1, 0]);

  const cancellation = await fixture('in_review');
  assert.equal((await request(student, `/${cancellation.loan.id}/cancel`, 'POST')).status, 200);
  assert.deepEqual(await stock(cancellation.item), [1, 0]);

  const rejection = await fixture('in_review');
  assert.equal((await transition(rejection.loan, 'cancelled')).status, 200);
  assert.deepEqual(await stock(rejection.item), [1, 0]);

  const overdue = await fixture('active', past);
  const responses = await Promise.all(Array.from({ length: 2 }, () => transition(overdue.loan, 'returned', {
    returnCondition: 'damaged', returnObservation: ' Cabo danificado ',
  })));
  assert.equal(responses.filter(response => response.status === 200).length, 1);
  assert.ok(responses.every(response => [200, 400, 409].includes(response.status)));
  assert.deepEqual(await stock(overdue.item), [1, 0]);
  const { data: incident } = await (await request(student, `/${overdue.loan.id}`)).json();
  assert.equal(incident.returnedLate, true);
  assert.equal(incident.returnCondition, 'damaged');
  assert.equal(incident.returnObservation, 'Cabo danificado');

  const legacy = await fixture('returned');
  assert.equal((await (await request(student, `/${legacy.loan.id}`)).json()).data.returnCondition, null);
});
