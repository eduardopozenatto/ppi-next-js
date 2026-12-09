const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

test('vincula avisos ao pedido e protege o contexto do solicitante', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-notificacoes';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const { businessDayAfter } = require('../src/utils/business-days.ts');
  const { loanCalendarDay } = require('../src/schemas/loan.schema.ts');
  const server = require('../src/app.ts').default.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const prefix = randomUUID();
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const members = { email: { startsWith: prefix } };
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrower: members } });
    await prisma.user.deleteMany({ where: members });
    await prisma.inventoryItem.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });
  async function account(name, permissions) {
    const tag = await prisma.tag.create({ data: { name: prefix + name, color: '#123456', description: '', permissions } });
    return prisma.user.create({ data: { name, email: prefix + name + '@example.test', password: 'fixture', tagId: tag.id } });
  }
  const owner = await account('Solicitante', { pedir_emprestimos: true });
  const reviewer = await account('Aprovador', { aprovar_emprestimos: true });
  const other = await account('Outra conta', { pedir_emprestimos: true });
  const category = await prisma.category.create({ data: { name: prefix } });
  const items = await Promise.all(['Projetor', 'Cabo', 'Tripé'].map(name => prisma.inventoryItem.create({
    data: { name: prefix + ' ' + name, categoryId: category.id, quantity: 4, availableQuantity: 4 },
  })));

  function call(user, path, method = 'GET', body) {
    return fetch(base + path, {
      method, headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  }
  async function notifications(user) {
    const response = await call(user, '/notifications');
    assert.equal(response.status, 200);
    return (await response.json()).data;
  }
  async function request() {
    const response = await call(owner, '/loans', 'POST', {
      dueDate: businessDayAfter(loanCalendarDay(new Date()), 8) + "T12:00:00Z",
      items: items.map(item => ({ inventoryItemId: item.id, quantity: 1 })),
    });
    assert.equal(response.status, 201);
    return (await response.json()).data;
  }

  const first = await request();
  const second = await request();
  const queue = await notifications(reviewer);
  assert.deepEqual(new Set(queue.map(notice => notice.loan.id)), new Set([first.id, second.id]));
  const notice = queue.find(entry => entry.loan.id === first.id);
  assert.equal(notice.body, 'O pedido aguarda análise.');
  assert.equal(notice.loan.requesterName, owner.name);
  assert.equal(notice.loan.items.length, 2);
  assert.ok(notice.loan.items.every(item => item.quantity === 1 && items.some(stock => stock.name === item.inventoryItemName)));
  assert.equal(notice.loan.additionalItemCount, 1);
  assert.ok(!JSON.stringify(notice.loan).includes(owner.email));
  assert.equal((await call(reviewer, '/loans/queue/' + first.id)).status, 200);
  assert.equal((await call(other, '/loans/queue/' + first.id)).status, 403);

  const approved = await call(reviewer, '/loans/' + first.id + '/status', 'PUT', { status: 'active' });
  assert.equal(approved.status, 200);
  const rejected = await call(reviewer, '/loans/' + second.id + '/status', 'PUT', { status: 'cancelled', labObservation: 'Equipamento em manutenção' });
  assert.equal(rejected.status, 200);
  const personal = await notifications(owner);
  assert.equal(personal.find(entry => entry.type === 'approval').loan.id, first.id);
  const refusal = personal.find(entry => entry.type === 'rejection');
  assert.equal(refusal.loan.id, second.id);
  assert.match(refusal.body, /Equipamento em manutenção/);
  assert.equal((await call(owner, '/loans/' + first.id)).status, 200);
  assert.equal((await call(other, '/loans/' + first.id)).status, 404);

  await prisma.notification.create({ data: {
    userId: other.id, loanId: first.id, type: 'reminder', title: 'Lembrete', body: 'Aviso',
  } });
  const unrelated = (await notifications(other))[0];
  assert.equal(unrelated.loan, null);
  assert.equal(Object.hasOwn(unrelated, 'loanId'), false);
  const update = await call(other, '/notifications/' + unrelated.id + '/read', 'PUT', { read: true });
  assert.equal(update.status, 200);
  assert.equal(Object.hasOwn((await update.json()).data, 'loanId'), false);

  await prisma.tag.update({ where: { id: reviewer.tagId }, data: { permissions: {} } });
  assert.ok((await notifications(reviewer)).every(entry => entry.loan === null));
  assert.equal((await call(reviewer, '/loans/queue/' + first.id)).status, 403);
  await prisma.loan.delete({ where: { id: second.id } });
  assert.equal((await notifications(owner)).find(entry => entry.id === refusal.id).loan, null);
});
