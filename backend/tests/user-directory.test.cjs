const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('busca usuários fora da primeira página e classifica ajustes pela tag atual', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tags = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { id: { in: tags } } });
    await prisma.$disconnect();
  });

  async function tag(label, permissions) {
    const { id } = await prisma.tag.create({
      data: { name: prefix + label, color: '#000000', description: '', permissions },
    });
    tags.push(id);
    return id;
  }

  async function account(label, tagId, fields = {}) {
    return prisma.user.create({ data: {
      name: label, email: `${prefix}.${label.replaceAll(' ', '.')}@example.test`,
      password: 'fixture', tagId, ...fields,
    } });
  }

  const mainTag = await tag('atual', {});
  const oldTag = await tag('anterior', {});
  const manager = await account('Gestor', await tag('gestor', { gerenciar_usuarios: true, gerenciar_acessos: true }));
  const denied = await account('Aluno', mainTag);
  const target = await account('Homônimo', mainTag, {
    email: prefix + '.destino@example.test', matricula: prefix + '%_\\789', createdAt: new Date('2020-01-01'),
  });
  const sameName = await account('Homônimo', mainTag);
  const empty = await account('Ajuste vazio', mainTag);
  const withoutTag = await account('Sem tag', null);
  await prisma.user.createMany({ data: Array.from({ length: 101 }, (_, index) => ({
    name: 'Conta de teste', tagId: mainTag, password: 'fixture',
    email: `${prefix}.conta${index}@example.test`, createdAt: new Date('2023-01-01'),
  })) });
  await prisma.userPermissionOverride.createMany({ data: [
    { userId: target.id, tagId: mainTag, customOverrides: { ver_itens: false } },
    { userId: sameName.id, tagId: oldTag, customOverrides: { ver_itens: true } },
    { userId: empty.id, tagId: mainTag, customOverrides: {} },
  ] });

  const url = `http://127.0.0.1:${server.address().port}/api/users/search`;
  const request = (user, body) => fetch(url, {
    method: 'POST',
    headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  async function search(body) {
    const response = await request(manager, body);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.ok(result.data.every(user => !('password' in user)));
    return result;
  }

  const p1 = await search({ search: prefix, tagId: mainTag });
  const p2 = await search({ search: prefix, tagId: mainTag, page: 2 });
  assert.equal(p1.total, 105);
  assert.equal(p1.totalPages, 11);
  assert.equal(p1.data.length, 10);
  assert.ok(p2.data.every(row => !p1.data.some(first => first.id === row.id)));
  assert.ok((await search({ search: prefix, tagId: mainTag, page: 11 })).data.some(user => user.id === target.id));
  assert.deepEqual((await search({ search: prefix + '.DESTINO' })).data.map(user => user.id), [target.id]);
  assert.deepEqual((await search({ search: '%_\\789' })).data.map(user => user.id), [target.id]);
  assert.equal((await search({ search: 'HOMÔNIMO', tagId: mainTag })).total, 2);
  assert.deepEqual((await search({ search: prefix, tagId: null })).data.map(user => user.id), [withoutTag.id]);
  assert.deepEqual((await search({ search: prefix, tagId: mainTag, origin: 'custom' })).data.map(user => user.id), [target.id]);
  assert.deepEqual((await search({ search: 'homônimo', origin: 'default' })).data.map(user => user.id), [sameName.id]);
  assert.equal((await search({ search: 'Ajuste vazio', origin: 'default' })).total, 1);
  assert.equal((await search({ search: prefix, tagId: mainTag, page: 12 })).data.length, 0);
  assert.equal((await request(denied, { search: prefix })).status, 403);
  assert.equal((await request(manager, { origin: 'inválida' })).status, 400);

  const sortedTag = await tag('ordem', {});
  const accessOnly = await account('Gestor de acessos', await tag('acessos', { gerenciar_acessos: true }));
  const names = ['Ágata', 'alice', 'Bruna', 'caio', 'daniel', 'Eva', 'Fábio', 'gabi', 'Helena', 'Iara', 'Júlia', 'júlia', 'zélia'];
  const sortedAccounts = await Promise.all(names.map((name, index) => account(name, sortedTag, {
    id: `${prefix}-sort-${String(index).padStart(2, '0')}`,
    email: `${prefix}.ordem${index}@example.test`,
    createdAt: new Date(2024, 0, index + 1),
  })));

  const ids = sortedAccounts.map(user => user.id);
  const options = { search: `${prefix}.ordem`, tagId: sortedTag };
  const recent = await search(options);
  assert.deepEqual(recent.data.map(user => user.id), [...ids].reverse().slice(0, 10));
  for (const [sort, expected] of [
    ['name-asc', ids],
    ['name-desc', [ids[12], ids[10], ids[11], ...ids.slice(0, 10).reverse()]],
  ]) {
    const firstPage = await search({ ...options, sort });
    const secondPage = await search({ ...options, sort, page: 2 });
    assert.equal(firstPage.total, 13);
    assert.deepEqual(firstPage.data.map(user => user.id), expected.slice(0, 10));
    assert.deepEqual(secondPage.data.map(user => user.id), expected.slice(10));
  }

  const limited = await request(accessOnly, { ...options, sort: 'name-asc', page: 2 });
  assert.equal(limited.status, 200);
  const limitedRows = (await limited.json()).data;
  assert.deepEqual(limitedRows.map(user => user.id), ids.slice(10));
  assert.ok(limitedRows.every(user => !('phone' in user) && !('matricula' in user) && !('password' in user)));
  assert.equal((await request(manager, { sort: 'unknown' })).status, 400);

  const multiTag = { search: prefix, tagIds: [mainTag, sortedTag, mainTag], sort: 'name-asc' };
  assert.equal((await search(multiTag)).total, 118);
  assert.equal((await search({ ...multiTag, includeUntagged: true })).total, 119);
  assert.equal((await search({ ...multiTag, page: 12 })).data.length, 8);
  assert.deepEqual(
    (await search({ search: prefix, tagIds: [oldTag], includeUntagged: true })).data.map(user => user.id),
    [withoutTag.id],
  );
  assert.deepEqual(
    (await search({ ...multiTag, origin: 'custom' })).data.map(user => user.id),
    [target.id],
  );
  assert.equal((await search({ search: prefix, tagIds: ['tag-removida'] })).total, 0);
  assert.equal((await search({ search: prefix, tagIds: [] })).total, (await search({ search: prefix })).total);
  assert.equal((await request(denied, multiTag)).status, 403);
  assert.equal((await request(manager, { tagId: mainTag, tagIds: [sortedTag] })).status, 400);
  assert.equal((await request(manager, { tagIds: [42] })).status, 400);
});
