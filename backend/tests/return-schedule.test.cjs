const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('separa os prazos no fuso do campus e retira da agenda a baixa confirmada', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-testes-da-agenda';
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2018-06-21T02:30:00Z') });
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const userIds = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.inventoryItem.deleteMany({ where: { id: prefix } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tag.deleteMany({ where: { name: prefix } });
    await prisma.$disconnect();
  });

  const tag = await prisma.tag.create({ data: {
    name: prefix, color: '#000000', description: '', permissions: { aprovar_emprestimos: true },
  } });
  async function account(name, tagId) {
    const user = await prisma.user.create({ data: {
      name, email: prefix + name + '@example.test', password: 'fixture', tagId,
    } });
    userIds.push(user.id);
    return user;
  }
  const reviewer = await account('laboratorista', tag.id);
  const borrower = await account('aluno');
  const category = await prisma.category.create({ data: { name: prefix } });
  const item = await prisma.inventoryItem.create({ data: {
    id: prefix, name: prefix, categoryId: category.id, quantity: 1, availableQuantity: 0, loanedQuantity: 1,
  } });

  async function loan(label, dueDate, status = 'active', withItem = false) {
    return prisma.loan.create({ data: {
      id: prefix + label, borrowerId: borrower.id, status, dueDate: new Date(dueDate),
      loanDate: new Date('2018-06-12T12:00:00Z'),
      items: withItem ? { create: {
        inventoryItemId: item.id, inventoryItemName: item.name, quantity: 1,
      } } : undefined,
    } });
  }
  await loan('vencido-a', '2018-06-20T02:59:59.999Z');
  await loan('vencido-b', '2018-06-19T00:00:00Z', 'overdue');
  await loan('hoje-legado', '2018-06-20T00:00:00Z');
  await loan('hoje-inicio', '2018-06-20T03:00:00Z');
  for (let i = 0; i < 8; i++) await loan('hoje-' + i, '2018-06-20T15:00:00Z');
  const lastToday = await loan('z-hoje-fim', '2018-06-21T02:59:59.999Z', 'active', true);
  await loan('amanha', '2018-06-21T03:00:00Z');
  await loan('limite', '2018-06-30T02:59:59.999Z');
  await loan('fora', '2018-07-02T03:00:00Z');
  await loan('fim-de-semana', '2018-06-23T12:00:00Z');
  await loan('pendente', '2018-06-20T12:00:00Z', 'pending');
  await loan('cancelado', '2018-06-20T12:00:00Z', 'cancelled');

  function request(path, user = reviewer, options = {}) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/loans${path}`, {
      ...options,
      headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
    });
  }
  async function schedule(group, page = 1) {
    const response = await request(`/queue/returns?group=${group}&page=${page}`);
    assert.equal(response.status, 200);
    return response.json();
  }
  const todayStart = await schedule('today');
  const todayEnd = await schedule('today', 2);
  const todayIds = [...todayStart.data, ...todayEnd.data].map(row => row.id);
  assert.equal(todayStart.total, 11);
  assert.equal(todayStart.data.length, 10);
  assert.equal(new Set(todayIds).size, 11);
  assert.equal(todayEnd.data[0].id, lastToday.id);
  assert.equal(todayEnd.data[0].items[0].quantity, 1);

  const overdue = await schedule('overdue');
  assert.deepEqual(overdue.data.map(row => row.id), [prefix + 'vencido-a', prefix + 'vencido-b']);
  assert.equal(overdue.data[0].pastDue, true);
  const upcoming = await schedule('upcoming');
  assert.deepEqual(upcoming.data.map(row => row.id), [prefix + 'amanha', prefix + 'limite']);
  assert.equal(upcoming.data.some(row => todayIds.includes(row.id)), false);

  const options = {
    method: 'PUT',
    body: JSON.stringify({ status: 'returned', expectedUpdatedAt: todayEnd.data[0].updatedAt, returnCondition: 'normal' }),
  };
  t.mock.timers.tick(1_000);
  assert.equal((await request('/' + lastToday.id + '/status', reviewer, options)).status, 200);
  assert.equal((await request('/' + lastToday.id + '/status', reviewer, options)).status, 409);
  const after = await schedule('today', 2);
  assert.deepEqual(after.data, []);
  assert.equal(after.total, 10);
  assert.equal(after.totalPages, 1);
  const stock = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
  assert.deepEqual([stock.availableQuantity, stock.loanedQuantity], [1, 0]);

  const friday = await loan('sexta', '2018-06-22T12:00:00Z');
  const saturdayReturn = await loan('retorno-sabado', '2018-06-22T12:00:00Z');
  t.mock.timers.setTime(new Date('2018-06-23T15:00:00Z').getTime());
  const saturday = await schedule('today');
  assert.ok(saturday.data.some(row => row.id === friday.id && row.pastDue === false));
  assert.ok((await schedule('overdue')).data.every(row => row.id !== friday.id));
  assert.equal((await request('/' + friday.id + '/status', reviewer, {
    method: 'PUT', body: JSON.stringify({ status: 'overdue' }),
  })).status, 409);
  assert.equal((await request('/' + saturdayReturn.id + '/status', reviewer, {
    method: 'PUT', body: JSON.stringify({ status: 'returned', returnCondition: 'normal' }),
  })).status, 200);
  const returned = await prisma.loan.findUniqueOrThrow({ where: { id: saturdayReturn.id } });
  assert.equal(returned.returnedLate, false);
  t.mock.timers.setTime(new Date('2018-06-25T03:00:00Z').getTime());
  const overdueDetail = await request('/queue/' + friday.id);
  assert.equal((await overdueDetail.json()).data.pastDue, true);

  const pending = await loan('em-analise', '2018-06-28T12:00:00Z', 'in_review');
  await prisma.loan.update({ where: { id: pending.id }, data: { loanDate: new Date('2018-06-20T12:00:00Z') } });
  const approve = dueDate => request('/' + pending.id + '/status', reviewer, {
    method: 'PUT', body: JSON.stringify({ status: 'active', dueDate }),
  });
  assert.equal((await approve('2018-06-28T12:00:00Z')).status, 400);
  assert.equal((await approve('2018-06-29T12:00:00Z')).status, 200);

  assert.equal((await request('/queue/returns', borrower)).status, 403);
  assert.equal((await request('/queue/returns?group=invalid')).status, 400);
  assert.equal((await request('/queue/returns?page=0')).status, 400);
  await prisma.tag.update({ where: { id: tag.id }, data: { permissions: {} } });
  assert.equal((await request('/queue/returns')).status, 403);
  assert.equal((await request('/queue/' + lastToday.id)).status, 403);
});
