const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const ExcelJS = require('exceljs');

test('persiste até quatro categorias e inclui categorias adicionais nos filtros e relatórios', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-categorias';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const server = require('../src/app.ts').default.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const prefix = randomUUID();

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrower: { email: { startsWith: prefix } } } });
    await prisma.inventoryItem.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const tag = await prisma.tag.create({ data: {
    name: prefix, color: '#000000', description: '',
    permissions: { manipular_estoque: true, gerar_relatorios: true, gerenciar_categorias: true },
  } });
  const manager = await prisma.user.create({ data: {
    name: 'Gestor', email: prefix + '@example.test', password: 'fixture', tagId: tag.id,
  } });
  const categories = await Promise.all(['Cabos', 'Periféricos', 'Vídeo', 'Áudio', 'Acessórios'].map(name =>
    prisma.category.create({ data: { name: prefix + ' ' + name } })));
  const [primary, second, third, fourth, fifth] = categories.map(category => category.id);
  const assignment = [primary, second, third, fourth];
  const item = { name: prefix + ' Equipamento múltiplo', quantity: 4, availableQuantity: 3 };

  function manage(path, method = 'GET', body) {
    return fetch(base + path, {
      method, headers: { Cookie: 'token=' + signToken(manager.id), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  }

  const anonymous = await fetch(base + '/inventory', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...item, categoryIds: assignment }),
  });
  assert.equal(anonymous.status, 401);

  for (const categoryIds of [[], [primary, primary], [...assignment, fifth], [primary, 'inexistente']]) {
    assert.equal((await manage('/inventory', 'POST', { ...item, categoryIds })).status, 400);
  }

  const created = await manage('/inventory', 'POST', { ...item, categoryIds: assignment });
  assert.equal(created.status, 201);
  const { data: saved } = await created.json();
  assert.deepEqual(saved.categories.map(category => category.id), assignment);
  const itemPath = '/inventory/' + saved.id;
  const details = async () => (await (await fetch(base + itemPath)).json()).data;
  assert.deepEqual((await details()).categories.map(category => category.id), assignment);

  const overlapping = new URLSearchParams({ search: item.name, limit: '1' });
  overlapping.append('categoryIds', primary);
  overlapping.append('categoryIds', third);
  const found = await (await fetch(base + '/inventory?' + overlapping)).json();
  assert.equal(found.total, 1);
  assert.equal(found.data[0].id, saved.id);
  const secondary = await (await manage('/categories/' + third)).json();
  assert.equal(secondary.data.linkedItemsCount, 1);
  assert.equal((await manage('/categories/' + third, 'DELETE')).status, 409);
  for (const categoryId of [second, third, fourth]) {
    const matches = await (await fetch(base + '/inventory?' + new URLSearchParams({ categoryId }))).json();
    assert.deepEqual(matches.data.map(row => row.id), [saved.id]);
  }
  const byName = await (await fetch(base + '/inventory?' + new URLSearchParams({ category: categories[2].name }))).json();
  assert.deepEqual(byName.data.map(row => row.id), [saved.id]);

  assert.equal((await manage(itemPath, 'PUT', { categoryId: primary })).status, 200);
  const invalid = await manage(itemPath, 'PUT', { name: prefix + ' não salvo', categoryIds: [primary, 'inexistente'] });
  assert.equal(invalid.status, 400);
  const unchanged = await details();
  assert.equal(unchanged.name, item.name);
  assert.deepEqual(unchanged.categories.map(category => category.id), assignment);

  await prisma.loan.create({ data: {
    borrowerId: manager.id, status: 'returned', loanDate: new Date(), dueDate: new Date(),
    items: { create: { inventoryItemId: saved.id, inventoryItemName: saved.name, quantity: 2 } },
  } });
  const reports = '/reports/inventory';
  const report = await manage(reports);
  assert.equal(report.status, 200);
  const { data: totals } = await report.json();
  assert.equal(totals.itemsByCategory.find(group => group.categoryId === third).availableQuantity, 3);
  assert.ok(totals.itemsByCategory.reduce((sum, group) => sum + group.totalItems, 0) > totals.summary.totalItems);
  const listReport = await manage(reports + '/items?categoryId=' + third);
  assert.deepEqual((await listReport.json()).data.map(row => row.id), [saved.id]);
  const demand = await manage(reports + '/demand?categoryId=' + third);
  assert.equal((await demand.json()).data.ranking.find(row => row.itemId === saved.id).borrowedQuantity, 2);
  const exported = await manage('/reports/export/inventory?categoryId=' + third);
  assert.equal(exported.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));
  assert.equal(workbook.getWorksheet('Estoque').getCell('B2').value, categories.slice(0, 4).map(category => category.name).join(' · '));

  for (const categoryIds of [[second, third, fourth], [fourth, fifth], [primary]]) {
    const response = await manage(itemPath, 'PUT', { categoryIds });
    assert.equal(response.status, 200);
    assert.deepEqual((await details()).categories.map(category => category.id), categoryIds);
  }
  assert.equal((await manage('/categories/' + third, 'DELETE')).status, 200);
});
