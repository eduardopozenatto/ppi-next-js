const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('mede demanda efetiva por item e cruza com o saldo atual, inclusive reservas', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-testes-de-demanda';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const accountIds = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: { in: accountIds } } });
    await prisma.inventoryItem.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const reporterTag = await prisma.tag.create({ data: {
    name: prefix + 'Relator', color: '#000000', description: '', permissions: { gerar_relatorios: true },
  } });
  const borrowerTag = await prisma.tag.create({ data: {
    name: prefix + 'Aluno', color: '#000000', description: '', permissions: { pedir_emprestimos: true },
  } });
  async function account(name, tagId) {
    const user = await prisma.user.create({ data: {
      name, email: prefix + name + '@example.test', password: 'fixture', tagId,
    } });
    accountIds.push(user.id);
    return user;
  }
  const reporter = await account('relator', reporterTag.id);
  const borrower = await account('aluno', borrowerTag.id);
  const cables = await prisma.category.create({ data: { name: prefix + ' Cabos' } });
  const accessories = await prisma.category.create({ data: { name: prefix + ' Acessórios' } });

  async function item(suffix, categoryId, availableQuantity, isActive = true, quantity = 10) {
    return prisma.inventoryItem.create({ data: {
      id: prefix + suffix, name: prefix + ' ' + suffix, categoryId, quantity, availableQuantity, isActive,
    } });
  }
  const renamed = await item('Antigo', cables.id, 1);
  const inactive = await item('Inativo', cables.id, 0, false);
  const alfa = await item('Alfa', cables.id, 1);
  const beta = await item('Beta', cables.id, 2);
  const reserved = await item('Reservável', accessories.id, 1, true, 1);

  async function historicalLoan(label, status, createdAt, entries) {
    await prisma.loan.create({ data: {
      id: prefix + label, borrowerId: borrower.id, status, createdAt: new Date(createdAt),
      loanDate: new Date('2019-12-08T12:00:00Z'), dueDate: new Date('2019-12-13T12:00:00Z'),
      items: { create: entries.map(([stock, quantity]) => ({
        inventoryItemId: stock.id, inventoryItemName: stock.name, quantity,
      })) },
    } });
  }
  await historicalLoan('inicio', 'active', '2024-09-01T03:00:00Z', [[renamed, 2], [renamed, 3], [alfa, 5], [beta, 5]]);
  const current = await prisma.inventoryItem.update({
    where: { id: renamed.id }, data: { name: prefix + ' Atual' },
  });
  await historicalLoan('fim', 'returned', '2024-09-02T02:59:59.999Z', [[current, 2], [inactive, 7], [reserved, 1]]);
  await historicalLoan('atraso', 'overdue', '2024-09-01T12:00:00Z', [[inactive, 1]]);
  for (const state of ['pending', 'in_review', 'cancelled']) {
    await historicalLoan(state, state, '2024-09-01T16:00:00Z', [[current, 50]]);
  }
  await historicalLoan('anterior', 'active', '2024-09-01T02:59:59.999Z', [[current, 30]]);
  await historicalLoan('posterior', 'returned', '2024-09-02T03:00:00Z', [[current, 30]]);

  const base = `http://127.0.0.1:${server.address().port}/api`;
  function request(path, params, user = reporter) {
    return fetch(`${base}/reports${path}?${new URLSearchParams(params)}`, {
      headers: { Cookie: 'token=' + signToken(user.id) },
    });
  }
  const future = new Date();
  future.setUTCHours(12, 0, 0, 0);
  future.setUTCDate(future.getUTCDate() + 12);
  while ([0, 6].includes(future.getUTCDay())) future.setUTCDate(future.getUTCDate() + 1);
  const reservation = await fetch(`${base}/loans`, {
    method: 'POST',
    headers: { Cookie: 'token=' + signToken(borrower.id), 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ inventoryItemId: reserved.id, quantity: 1 }], dueDate: future.toISOString() }),
  });
  assert.equal(reservation.status, 201);

  const period = { period: 'custom', startDate: '2024-09-01', endDate: '2024-09-01' };
  const response = await request('/inventory/demand', { ...period, categoryId: cables.id });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.range, { startDate: period.startDate, endDate: period.endDate });
  assert.deepEqual(data.ranking.map(row => [row.itemId, row.borrowedQuantity, row.requestCount]), [
    [inactive.id, 8, 2], [renamed.id, 7, 2], [alfa.id, 5, 1], [beta.id, 5, 1],
  ]);
  assert.equal(data.ranking[0].isActive, false);
  assert.equal(data.ranking[1].itemName, current.name);
  assert.equal(data.ranking[1].availableQuantity, 1);
  const testStock = data.lowStock.items.filter(row => row.id.startsWith(prefix));
  assert.deepEqual(testStock.map(row => [row.id, row.availableQuantity]), [
    [reserved.id, 0], [alfa.id, 1], [renamed.id, 1],
  ]);
  assert.equal(data.lowStock.emptyCount, data.lowStock.items.filter(row => row.availableQuantity === 0).length);
  assert.equal(data.lowStock.oneLeftCount, data.lowStock.items.filter(row => row.availableQuantity === 1).length);

  const other = await request('/inventory/demand', { ...period, categoryId: accessories.id });
  const otherData = (await other.json()).data;
  assert.deepEqual(otherData.ranking.map(row => [row.itemId, row.borrowedQuantity, row.availableQuantity]), [[reserved.id, 1, 0]]);
  const empty = await request('/inventory/demand', {
    ...period, startDate: '2024-09-03', endDate: '2024-09-03', categoryId: cables.id,
  });
  const emptyData = (await empty.json()).data;
  assert.deepEqual(emptyData.ranking, []);
  assert.deepEqual(emptyData.lowStock.items.filter(row => row.id.startsWith(prefix)), testStock);
  assert.equal((await request('/inventory/demand', period, borrower)).status, 403);
  assert.equal((await request('/inventory/demand', { ...period, categoryId: ' ' })).status, 400);
  const baseline = (await (await request('/inventory', { includeDemand: 'false' })).json()).data;
  assert.deepEqual(baseline.mostBorrowed, []);
  assert.ok(baseline.itemsByCategory.some(row => row.categoryId === cables.id));
  assert.ok(baseline.summary.totalItems >= 5);

  const demandOnly = (await (await request('/inventory/demand', {
    ...period, categoryId: cables.id, includeLowStock: 'false',
  })).json()).data;
  assert.deepEqual(demandOnly, { range: data.range, ranking: data.ranking });

  const stock = (await (await request('/inventory', {
    ...period, categoryId: cables.id, includeDemand: 'false', includeLowStock: 'true',
  })).json()).data;
  assert.ok(Number.isFinite(Date.parse(stock.snapshotAt)));
  assert.deepEqual(stock.lowStock, data.lowStock);
  const byCategory = (a, b) => a.categoryId.localeCompare(b.categoryId);
  assert.deepEqual(stock.itemsByCategory.sort(byCategory), baseline.itemsByCategory.sort(byCategory));

  const ExcelJS = require('exceljs');
  const file = await request('/export/inventory', period);
  assert.equal(file.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()));
  assert.equal(workbook.getWorksheet('Posição').getCell('B1').value, 'Estoque completo, ativos e inativos');
  const names = workbook.getWorksheet('Estoque').getColumn(1).values;
  assert.ok(names.includes(reserved.name));
  assert.ok(names.includes(inactive.name));

  const rankedByRequests = (await (await request('/inventory/demand', {
    ...period, categoryId: cables.id, order: 'requests',
  })).json()).data.ranking;
  assert.deepEqual(rankedByRequests.map(row => row.itemId), [inactive.id, renamed.id, alfa.id, beta.id]);

  const stockPage = (await (await request('/inventory/items', { categoryId: cables.id, page: 2, limit: 2 })).json());
  assert.equal(stockPage.total, 4);
  assert.equal(stockPage.data.length, 2);
  assert.equal((await request('/inventory/items', { categoryId: cables.id }, borrower)).status, 403);
  const categoryFile = await request('/export/inventory', { categoryId: cables.id });
  const categoryWorkbook = new ExcelJS.Workbook();
  await categoryWorkbook.xlsx.load(Buffer.from(await categoryFile.arrayBuffer()));
  assert.equal(categoryWorkbook.getWorksheet('Posição').getCell('B2').value, cables.name);
  const categoryNames = categoryWorkbook.getWorksheet('Estoque').getColumn(1).values;
  assert.ok(!categoryNames.includes(reserved.name));
  const inactiveRow = categoryNames.indexOf(inactive.name);
  assert.equal(categoryWorkbook.getWorksheet('Estoque').getCell(inactiveRow, 4).value, 0);
  assert.ok(stockPage.data.every(item => categoryNames.includes(item.name)));

  const itemScope = { ...period, itemId: renamed.id };
  const detail = await (await request('/loans/list', { ...itemScope, limit: 1 })).json();
  assert.equal(detail.total, 2);
  assert.equal(detail.totalPages, 2);
  assert.ok(detail.data[0].items.every(line => line.inventoryItemId === renamed.id));
  const itemFile = await request('/export/loans', { ...itemScope, page: 2, limit: 1 });
  const itemWorkbook = new ExcelJS.Workbook();
  await itemWorkbook.xlsx.load(Buffer.from(await itemFile.arrayBuffer()));
  assert.equal(itemWorkbook.getWorksheet('Empréstimos').rowCount, 3);
  assert.deepEqual(itemWorkbook.getWorksheet('Empréstimos').getColumn(4).values.slice(2), [2, 5]);
  assert.equal(itemWorkbook.getWorksheet('Período').getCell('B5').value, current.name);


  await prisma.inventoryItem.createMany({
    data: Array.from({ length: 12 }, (_, index) => ({
      id: prefix + 'Saldo' + index,
      name: prefix + ' Saldo ' + index,
      categoryId: accessories.id,
      quantity: 3,
      availableQuantity: index % 2,
    })),
  });
  const summary = (await (await request('/inventory', { includeDemand: 'false', includeLowStock: 'counts' })).json()).data;
  assert.deepEqual(summary.lowStock, {
    emptyCount: stock.lowStock.emptyCount + 6,
    oneLeftCount: stock.lowStock.oneLeftCount + 6,
  });
  const pages = await Promise.all([1, 2].map(async page => {
    const response = await request('/inventory/items', { page, lowStock: 'true' });
    assert.equal(response.status, 200);
    return response.json();
  }));
  assert.equal(pages[0].data.length, 10);
  assert.equal(pages[0].total, summary.lowStock.emptyCount + summary.lowStock.oneLeftCount);
  assert.equal(new Set(pages.flatMap(page => page.data.map(row => row.id))).size, pages[0].data.length + pages[1].data.length);
  assert.ok(pages.flatMap(page => page.data).every(row => row.isActive && row.availableQuantity <= 1));
  assert.equal((await request('/inventory/items', { lowStock: 'true' }, borrower)).status, 403);

});
