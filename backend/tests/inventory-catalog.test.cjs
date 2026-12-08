const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('filtra o catálogo completo antes de paginar e preserva a busca legada', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-teste-de-catalogo';
  const { prisma } = require('../src/config/database.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.inventoryItem.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const category = await prisma.category.create({ data: { name: prefix + ' Cabos' } });
  const otherCategory = await prisma.category.create({ data: { name: prefix + ' Periféricos' } });
  const fixtures = Array.from({ length: 27 }, (_, i) => ({
    name: prefix + ' Cabo ' + String(i + 1).padStart(2, '0'),
    description: i === 26 ? 'Ligação de vídeo 100% blindada' : 'Conexão comum',
    categoryId: category.id, quantity: 2, availableQuantity: i < 10 ? 0 : 2,
  }));
  await prisma.inventoryItem.createMany({ data: [
    ...fixtures,
    { ...fixtures[26], name: prefix + ' Inativo', isActive: false },
    { ...fixtures[26], name: prefix + ' Outra categoria', categoryId: otherCategory.id },
  ] });

  async function request(params) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/inventory?${new URLSearchParams(params)}`);
  }
  async function list(params) {
    const response = await request(params);
    assert.equal(response.status, 200);
    return response.json();
  }
  const thirdPage = await list({ categoryId: category.id, page: 3, limit: 12 });
  assert.equal(thirdPage.total, 27);
  assert.equal(thirdPage.totalPages, 3);
  assert.deepEqual(thirdPage.data.map(item => item.name), fixtures.slice(24).map(item => item.name));

  const available = await list({ categoryId: category.id, availableOnly: 'true', page: 2, limit: 12 });
  assert.equal(available.total, 17);
  assert.equal(available.totalPages, 2);
  assert.deepEqual(available.data.map(item => item.name), fixtures.slice(22).map(item => item.name));
  assert.ok(available.data.every(item => item.isActive && item.availableQuantity > 0));

  const byDescription = await list({ categoryId: category.id, search: 'VÍDEO 100%', searchDescription: 'true' });
  assert.equal(byDescription.total, 1);
  assert.equal(byDescription.data[0].name, fixtures[26].name);
  const literalWildcard = await list({ categoryId: category.id, search: '%', searchDescription: 'true' });
  assert.equal(literalWildcard.total, 1);
  assert.equal((await list({ categoryId: category.id, search: 'Conexão comum' })).total, 0);
  assert.equal((await list({ category: category.name, search: 'Cabo 27' })).total, 1);
  assert.equal((await list({ category: category.name, limit: 100, includeInactive: 'true' })).total, 28);
  assert.equal((await request({ page: 0 })).status, 400);
  assert.equal((await request({ limit: 101 })).status, 400);
  assert.equal((await request({ availableOnly: 'sim' })).status, 400);

  const names = ['Ábaco', 'alicate', 'amperímetro', 'Áudio', 'Bancada', 'ÁUDIO'.normalize('NFD')];
  const sortedFixtures = names.map((name, i) => ({
    id: `${prefix}-sort-${i}`,
    name: `${prefix} ${name}`,
    description: 'Linha de ensaio',
    categoryId: otherCategory.id,
    quantity: 1,
    availableQuantity: i === 4 ? 0 : 1,
  }));
  await prisma.inventoryItem.createMany({ data: sortedFixtures });
  const ids = sortedFixtures.map(item => item.id);
  const query = {
    categoryId: otherCategory.id, search: 'Linha de ensaio', searchDescription: 'true', availableOnly: 'true', limit: 3,
  };
  for (const [sort, expected] of [
    ['name-asc', [ids[0], ids[1], ids[2], ids[3], ids[5]]],
    ['name-desc', [ids[3], ids[5], ids[2], ids[1], ids[0]]],
  ]) {
    const first = await list({ ...query, sort });
    const second = await list({ ...query, sort, page: 2 });
    assert.equal(first.total, 5);
    assert.equal(first.totalPages, 2);
    assert.deepEqual(first.data.map(item => item.id), expected.slice(0, 3));
    assert.deepEqual(second.data.map(item => item.id), expected.slice(3));
  }
  assert.equal((await request({ sort: 'inválida' })).status, 400);

  const combined = new URLSearchParams({
    search: prefix, searchDescription: 'true', availableOnly: 'true', sort: 'name-desc', limit: '12',
  });
  combined.append('categoryIds', category.id);
  combined.append('categoryIds', otherCategory.id);
  combined.append('categoryIds', category.id);
  const combinedFirst = await list(combined);
  combined.set('page', '2');
  const combinedSecond = await list(combined);
  assert.equal(combinedFirst.total, 23);
  assert.equal(combinedSecond.totalPages, 2);
  assert.equal(combinedSecond.data.length, 11);
  const combinedRows = [...combinedFirst.data, ...combinedSecond.data];
  assert.equal(new Set(combinedRows.map(item => item.id)).size, 23);
  assert.equal(new Set(combinedRows.map(item => item.category)).size, 2);
  assert.ok(combinedRows.every(item => item.isActive && item.availableQuantity > 0));

  assert.equal((await list({ categoryIds: category.id })).total, 27);
  assert.equal((await list({ categoryIds: 'categoria-removida' })).total, 0);
  assert.equal((await request({ categoryIds: '' })).status, 400);
  assert.equal((await request({ categoryId: category.id, categoryIds: otherCategory.id })).status, 400);
});
