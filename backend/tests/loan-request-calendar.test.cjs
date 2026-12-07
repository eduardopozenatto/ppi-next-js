const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('aplica a janela do campus ao criar pedidos sem interromper o atendimento dos existentes', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-do-calendario';
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-04T10:59:00Z') });
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const existing = await prisma.loanRequestCalendar.findUnique({ where: { id: 1 } });
  if (existing) {
    await prisma.$disconnect();
    assert.fail('O teste requer um banco descartável sem calendário configurado.');
  }
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loanRequestCalendar.deleteMany({ where: { id: 1 } });
    await prisma.loan.deleteMany({ where: { borrower: { email: { startsWith: prefix } } } });
    await prisma.inventoryItem.deleteMany({ where: { category: { name: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function account(label, permissions) {
    const tag = await prisma.tag.create({ data: {
      name: prefix + label, color: '#123456', description: '', permissions,
    } });
    return prisma.user.create({ data: { name: label, email: prefix + label + '@example.test', password: 'fixture', tagId: tag.id } });
  }
  const operator = await account('Operador', { aprovar_emprestimos: true, pedir_emprestimos: true });
  const student = await account('Aluno', { pedir_emprestimos: true });
  const category = await prisma.category.create({ data: { name: prefix } });
  const item = await prisma.inventoryItem.create({ data: {
    name: prefix, categoryId: category.id, quantity: 3, availableQuantity: 3,
  } });
  const path = '/loans/request-calendar';

  function request(user, path, method = 'GET', body) {
    return fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, body: body && JSON.stringify(body),
      headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
    });
  }

  const defaults = (await (await request(operator, path)).json()).data;
  assert.deepEqual(defaults, { revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440, blockedDates: [] });
  const rules = { revision: 0, weekdays: [1, 2, 3, 4, 5], opening: 480, closing: 1080, blockedDates: ['2027-01-06'] };
  assert.equal((await request(student, path)).status, 403);
  assert.equal((await request(student, path, 'PUT', rules)).status, 403);
  assert.equal((await request(operator, path, 'PUT', { ...rules, closing: 480 })).status, 400);
  assert.equal((await request(operator, path, 'PUT', { ...rules, blockedDates: ['2027-02-30'] })).status, 400);
  assert.equal((await request(operator, path, 'PUT', rules)).status, 200);
  assert.equal((await request(operator, path, 'PUT', rules)).status, 409);

  const dueDate = '2027-01-22T12:00:00.000Z';
  const loanBody = { items: [{ inventoryItemId: item.id, quantity: 1 }], dueDate };
  const stock = async () => (await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).availableQuantity;

  for (const [time, message] of [
    ['2027-01-04T10:59:00Z', /08:00/],
    ['2027-01-04T21:00:00Z', /18:00/],
    ['2027-01-06T11:00:00Z', /suspendeu/],
    ['2027-01-09T11:00:00Z', /dia da semana/],
  ]) {
    t.mock.timers.setTime(Date.parse(time));
    const response = await request(student, '/loans', 'POST', loanBody);
    assert.equal(response.status, 409, time);
    assert.match((await response.json()).message, message);
  }
  assert.equal(await stock(), 3);

  t.mock.timers.setTime(Date.parse('2027-01-04T11:00:00Z'));
  const created = await request(student, '/loans', 'POST', loanBody);
  assert.equal(created.status, 201);
  const { data: loan } = await created.json();
  assert.equal(await stock(), 2);

  t.mock.timers.setTime(Date.parse('2027-01-06T11:00:00Z'));
  assert.equal((await request(operator, '/loans', 'POST', { ...loanBody, borrowerEmail: student.email })).status, 409);
  assert.equal((await request(operator, '/loans/' + loan.id + '/status', 'PUT', { status: 'active' })).status, 200);
  assert.equal((await request(operator, '/loans/' + loan.id + '/status', 'PUT', { status: 'returned', returnCondition: 'normal' })).status, 200);
  assert.equal(await stock(), 3);

  const cleared = await request(operator, path, 'PUT', { ...defaults, revision: 1 });
  assert.equal(cleared.status, 200);
  assert.equal((await request(student, '/loans', 'POST', loanBody)).status, 201);
});
