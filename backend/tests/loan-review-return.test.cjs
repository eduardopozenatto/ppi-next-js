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
  const past = new Date(Date.now() - 4 * 86_400_000);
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
  const replacement = await prisma.inventoryItem.create({
    data: { name: randomUUID(), categoryId: category.id, quantity: 2, availableQuantity: 2 },
  });
  const edit = (loan, body) => request(student, `/${loan.id}`, 'PATCH', body);
  assert.equal((await edit(loan, { notes: 'Pedido editado', items: [
    { inventoryItemId: replacement.id, quantity: 2 },
  ] })).status, 200);
  assert.deepEqual(await stock(item), [1, 0]);
  assert.deepEqual(await stock(replacement), [0, 0]);
  assert.equal((await edit(loan, { notes: 'Não deve ser gravado', items: [
    { inventoryItemId: replacement.id, quantity: 3 },
  ] })).status, 409);
  assert.equal((await prisma.loan.findUniqueOrThrow({ where: { id: loan.id } })).notes, 'Pedido editado');
  assert.deepEqual(await stock(replacement), [0, 0]);
  assert.equal((await edit(loan, { items: [{ inventoryItemId: 'zzzz-material-inexistente', quantity: 1 }] })).status, 409);
  assert.deepEqual(await stock(replacement), [0, 0]);
  assert.equal(await prisma.loanItem.count({ where: { loanId: loan.id, inventoryItemId: replacement.id } }), 1);
  assert.equal((await edit(loan, { items: [] })).status, 400);
  assert.equal((await edit(loan, { items: [
    { inventoryItemId: replacement.id, quantity: 1 }, { inventoryItemId: replacement.id, quantity: 1 },
  ] })).status, 400);
  assert.equal((await request(approver, `/${loan.id}`, 'PATCH', { notes: 'Outro titular' })).status, 404);
  assert.equal((await request(student, `/${loan.id}/status`, 'PUT', { status: 'in_review' })).status, 403);
  assert.equal((await transition(loan, 'in_review', { returnCondition: 'damaged' })).status, 400);
  assert.equal((await transition(loan, 'in_review')).status, 200);
  assert.equal((await (await request(student, '/?status=awaiting_decision')).json()).total, 1);
  assert.equal((await request(student, `/${loan.id}`, 'PATCH', { notes: 'Revisado' })).status, 409);
  assert.equal((await edit(loan, { items: [{ inventoryItemId: item.id, quantity: 1 }] })).status, 409);
  assert.deepEqual(await stock(replacement), [0, 0]);
  assert.equal((await transition(loan, 'active', { labObservation: 'Aprovado' })).status, 200);
  assert.deepEqual(await stock(replacement), [0, 2]);
  assert.equal((await transition(loan, 'returned', { returnCondition: 'normal', returnObservation: 'x'.repeat(501) })).status, 400);
  assert.equal((await transition(loan, 'returned', { returnCondition: 'normal' })).status, 200);
  const { data: returned } = await (await request(student, `/${loan.id}`)).json();
  assert.equal(returned.returnedLate, false);
  assert.equal(returned.returnCondition, 'normal');
  assert.equal(returned.labObservation, 'Aprovado');
  assert.deepEqual(await stock(replacement), [2, 0]);

  const cancellation = await fixture('in_review');
  assert.equal((await request(student, `/${cancellation.loan.id}/cancel`, 'POST')).status, 200);
  assert.deepEqual(await stock(cancellation.item), [1, 0]);

  const rejection = await fixture('in_review');
  assert.equal((await transition(rejection.loan, 'cancelled')).status, 200);
  assert.deepEqual(await stock(rejection.item), [1, 0]);

  const overdue = await fixture('active', past);
  const damagedLine = await prisma.loanItem.findFirstOrThrow({ where: { loanId: overdue.loan.id } });
  const responses = await Promise.all(Array.from({ length: 2 }, () => transition(overdue.loan, 'returned', {
    returnCondition: 'damaged', returnObservation: ' Cabo danificado ',
    damagedItems: [{ loanItemId: damagedLine.id, quantity: 1 }],
  })));
  assert.equal(responses.filter(response => response.status === 200).length, 1);
  assert.ok(responses.every(response => [200, 400, 409].includes(response.status)));
  assert.deepEqual(await stock(overdue.item), [0, 0]);
  const { data: incident } = await (await request(student, `/${overdue.loan.id}`)).json();
  assert.equal(incident.returnedLate, true);
  assert.equal(incident.returnCondition, 'damaged');
  assert.equal(incident.items[0].damagedQuantity, 1);
  assert.equal(incident.returnObservation, 'Cabo danificado');

  const racing = await fixture('pending');
  const [amendment, review] = await Promise.all([
    edit(racing.loan, { notes: 'Edição concorrente', items: [{ inventoryItemId: replacement.id, quantity: 1 }] }),
    transition(racing.loan, 'in_review'),
  ]);
  assert.equal(review.status, 200);
  assert.ok([200, 409].includes(amendment.status));
  const raced = await prisma.loan.findUniqueOrThrow({ where: { id: racing.loan.id }, include: { items: true } });
  assert.equal(raced.status, 'in_review');
  const editedFirst = amendment.status === 200;
  assert.equal(raced.items[0].inventoryItemId, editedFirst ? replacement.id : racing.item.id);
  assert.equal(raced.notes, editedFirst ? 'Edição concorrente' : null);
  assert.deepEqual(await stock(racing.item), [editedFirst ? 1 : 0, 0]);
  assert.deepEqual(await stock(replacement), [editedFirst ? 1 : 2, 0]);
  assert.equal((await edit(racing.loan, { notes: 'Edição tardia' })).status, 409);

  const legacy = await fixture('returned');
  assert.equal((await (await request(student, `/${legacy.loan.id}`)).json()).data.returnCondition, null);

  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-04T12:00:00Z') });
  const dueFriday = '2027-01-15T00:00:00.000Z';
  const weekend = await fixture('pending', new Date(dueFriday));
  assert.equal((await edit(weekend.loan, { notes: 'Tentativa', dueDate: '2027-01-16T12:00:00Z' })).status, 400);
  for (const dueDate of ['2027-01-16T12:00:00Z', '2027-01-17T12:00:00Z', '2027-01-18T00:00:00Z']) {
    const response = await transition(weekend.loan, 'active', { dueDate });
    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /segunda a sexta-feira/);
  }
  assert.deepEqual(await stock(weekend.item), [0, 0]);
  assert.equal((await transition(weekend.loan, 'active')).status, 200);
  assert.equal((await prisma.loan.findUniqueOrThrow({ where: { id: weekend.loan.id } })).dueDate.toISOString(), dueFriday);

  const corrected = await fixture('pending', new Date('2027-01-16T00:00:00Z'));
  assert.equal((await transition(corrected.loan, 'active')).status, 400);
  assert.equal((await transition(corrected.loan, 'active', { dueDate: '2027-01-18T12:00:00Z' })).status, 200);

  const normalized = await fixture('pending', new Date(dueFriday));
  assert.equal((await transition(normalized.loan, 'active', { dueDate: '2027-01-16T00:00:00Z' })).status, 200);
  assert.equal((await prisma.loan.findUniqueOrThrow({ where: { id: normalized.loan.id } })).dueDate.toISOString(), '2027-01-15T12:00:00.000Z');

  const returnedAt = '2027-01-16T13:45:00.000Z';
  t.mock.timers.setTime(Date.parse(returnedAt));
  assert.equal((await transition(weekend.loan, 'returned', { returnCondition: 'normal' })).status, 200);
  const { data: saturday } = await (await request(student, `/${weekend.loan.id}`)).json();
  assert.equal(saturday.returnedDate, returnedAt);
  assert.equal(saturday.dueDate, dueFriday);
  assert.equal(saturday.returnedLate, false);
  assert.deepEqual(await stock(weekend.item), [1, 0]);
});
