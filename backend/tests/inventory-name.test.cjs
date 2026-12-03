const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('reserva nomes de materiais inclusive para itens inativos e operações concorrentes', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tag = await prisma.tag.create({ data: { name: prefix, color: '#000000', description: '', permissions: { manipular_estoque: true } } });
  const user = await prisma.user.create({ data: {
    name: 'Operador', email: prefix + '@example.test', password: 'fixture', tagId: tag.id,
  } });
  const category = await prisma.category.create({ data: { name: prefix } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.inventoryItem.deleteMany({ where: { categoryId: category.id } });
    await prisma.category.delete({ where: { id: category.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.tag.delete({ where: { id: tag.id } });
    await prisma.$disconnect();
  });

  const write = (method, path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/inventory${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(user.id) },
    body: JSON.stringify(body),
  });
  const create = (name, isActive = true) => write('POST', '', { name, categoryId: category.id, quantity: 1, isActive });
  const original = await create(`  ${prefix} Adaptador  `, false);
  assert.equal(original.status, 201);
  const { data: item } = await original.json();
  assert.equal(item.name, `${prefix} Adaptador`);

  const duplicate = await create(`${prefix} ADAPTADOR`);
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).message, 'Já existe um item com esse nome.');

  const distinct = await create(`${prefix} Adaptadór`);
  assert.equal(distinct.status, 201);
  const { data: other } = await distinct.json();
  assert.equal((await write('PUT', '/' + other.id, { name: item.name })).status, 409);
  assert.equal((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: other.id } })).name, other.name);
  assert.equal((await write('PUT', '/' + item.id, { name: item.name.toUpperCase() })).status, 200);

  await prisma.inventoryItem.create({
    data: { name: `\t${prefix} Teclado  `, categoryId: category.id },
  });
  assert.equal((await create(`${prefix} teclado`)).status, 409);

  const simultaneous = await Promise.all([create(`${prefix} Mouse`), create(` ${prefix} mouse `)]);
  assert.deepEqual(simultaneous.map(response => response.status).sort(), [201, 409]);
  assert.equal(await prisma.inventoryItem.count({ where: { categoryId: category.id } }), 4);
});
