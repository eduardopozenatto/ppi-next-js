const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('confere a triagem operacional com a agenda e os relatórios no mesmo recorte', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-testes-do-painel';
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2018-06-23T15:00:00Z') });
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.inventoryItem.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function account(label, permissions) {
    const tag = permissions && await prisma.tag.create({
      data: { name: prefix + label, color: '#123456', description: '', permissions },
    });
    return prisma.user.create({
      data: { name: label, email: prefix + label + '@example.test', password: 'fixture', tagId: tag?.id },
    });
  }
  const reader = await account('Leitura', { consultar_dashboard_operacional: true });
  const operator = await account('Operação', { aprovar_emprestimos: true, gerar_relatorios: true });
  const borrower = await account('Solicitante privado');
  const category = await prisma.category.create({ data: { name: prefix } });

  async function get(path, user = reader) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      headers: { Cookie: 'token=' + signToken(user.id) },
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const summary = async () => (await get('/dashboard/summary')).data;
  const baseline = await summary();

  const makeItem = (label, availableQuantity, quarantinedQuantity = 0, isActive = true) => prisma.inventoryItem.create({
    data: {
      id: prefix + label, name: label + ' ' + prefix, categoryId: category.id,
      quantity: 10, availableQuantity, quarantinedQuantity, isActive,
    },
  });
  const a = await makeItem('Alicate', 0, 2);
  const b = await makeItem('Balança', 1);
  const c = await makeItem('Calibrador', 5, 1);
  const inactive = await makeItem('Desativado', 0, 4, false);

  async function loan(label, status, dueDate, createdAt, lines = []) {
    return prisma.loan.create({
      data: {
        id: prefix + label, status, borrowerId: borrower.id, notes: 'Nota privada do pedido',
        loanDate: new Date(createdAt), createdAt: new Date(createdAt), dueDate: new Date(dueDate),
        items: { create: lines.map(([item, quantity]) => ({
          inventoryItemId: item.id, inventoryItemName: item.name, quantity,
        })) },
      },
    });
  }
  const oldest = await loan('revisao', 'in_review', '2018-06-26', '2018-06-10', [[inactive, 1]]);
  for (let i = 0; i < 6; i++) {
    await loan('pendente-' + i, 'pending', '2018-06-26', '2018-06-22');
  }
  await loan('atrasado', 'overdue', '2018-06-21T22:00:00Z', '2018-05-25T03:00:00Z', [[a, 1], [b, 1]]);
  await loan('sexta-legado', 'active', '2018-06-22T00:00:00Z', '2018-06-19', [[a, 1], [b, 1]]);
  await loan('sexta-limite', 'active', '2018-06-23T02:59:59.999Z', '2018-06-20', [[c, 8]]);
  await loan('limite-agenda', 'active', '2018-07-03', '2018-06-20');
  await loan('fora-agenda', 'active', '2018-07-05', '2018-06-20');
  await loan('inativo-na-agenda', 'returned', '2018-06-22', '2018-05-25T02:59:59.999Z', [[a, 9]]);
  await loan('cancelado', 'cancelled', '2018-06-22', '2018-06-16', [[c, 9]]);

  const result = await summary();
  assert.equal(result.referenceDay, '2018-06-23');
  assert.equal(result.awaitingDecisionCount, baseline.awaitingDecisionCount + 7);
  assert.equal(result.queue.pending, baseline.queue.pending + 6);
  assert.equal(result.queue.inReview, baseline.queue.inReview + 1);
  assert.equal(result.queue.oldest.length, 5);
  assert.deepEqual(result.queue.oldest[0], {
    id: oldest.id, status: 'in_review', createdAt: oldest.createdAt.toISOString(), items: [inactive.name], extraItems: 0,
  });
  for (const group of ['overdue', 'today', 'upcoming']) {
    const schedule = await get('/loans/queue/returns?group=' + group, operator);
    assert.equal(result.returns[group], schedule.total);
  }
  assert.equal(result.returns.upcomingEnd, '2018-07-03');
  assert.equal(result.returns.upcoming, baseline.returns.upcoming + 1);
  assert.deepEqual(result.returns.sample.map(row => [row.group, row.dueDay]), [
    ['overdue', '2018-06-21'], ['today', '2018-06-22'], ['today', '2018-06-22'], ['upcoming', '2018-07-03'],
  ]);
  assert.equal(result.stock.empty, baseline.stock.empty + 1);
  assert.equal(result.stock.oneLeft, baseline.stock.oneLeft + 1);
  assert.equal(result.stock.quarantined, baseline.stock.quarantined + 3);
  assert.deepEqual(result.stock.sample.map(row => row.id), [a.id, b.id]);
  assert.deepEqual(result.demand.ranking.map(row => [row.itemId, row.requestCount]), [[a.id, 2], [b.id, 2], [c.id, 1]]);
  const { data: report } = await get('/reports/inventory/demand?period=30', operator);
  assert.deepEqual(result.demand.range, report.range);
  assert.deepEqual(report.ranking.map(row => [row.itemId, row.requestCount]), [[c.id, 1], [a.id, 2], [b.id, 2]]);
  assert.equal(JSON.stringify(result).includes(borrower.name), false);
  assert.equal(JSON.stringify(result).includes('Nota privada'), false);

  for (let i = 0; i < 5; i++) {
    const [, snapshot] = await Promise.all([
      prisma.inventoryItem.update({ where: { id: a.id }, data: { availableQuantity: i % 2 } }),
      summary(),
    ]);
    const stockItem = snapshot.stock.sample.find(item => item.id === a.id);
    assert.equal(snapshot.stock.empty, baseline.stock.empty + (stockItem.availableQuantity === 0 ? 1 : 0));
    assert.equal(snapshot.stock.oneLeft, baseline.stock.oneLeft + 1 + stockItem.availableQuantity);
  }
});
