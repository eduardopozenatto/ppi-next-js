const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('mantém o diretório disponível e protege a administração contra revogações concorrentes', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-teste-gestao';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const defaults = {
    ver_itens: false, pedir_emprestimos: false, ver_notificacoes: false,
    manipular_estoque: false, gerar_relatorios: false, aprovar_emprestimos: false,
    gerenciar_calendario: false, gerenciar_usuarios: false, gerenciar_acessos: false,
    gerenciar_categorias: false,
  };
  const managerPermissions = { ...defaults, gerenciar_usuarios: true, gerenciar_acessos: true };
  const tag = (name, permissions) => prisma.tag.create({ data: {
    name: prefix + name, color: '#123456', description: 'Tag usada no teste', permissions,
  } });
  const [management, directory, tagsOnly] = await Promise.all([
    tag('admin', managerPermissions),
    tag('diretorio', { ...defaults, gerenciar_usuarios: true }),
    tag('tags', { ...defaults, gerenciar_acessos: true }),
  ]);
  const account = (name, tagId) => prisma.user.create({ data: {
    name, email: `${prefix}-${name}@example.test`, password: 'fixture', tagId,
  } });
  const [first, second, operator, tagManager, assistant] = await Promise.all([
    account('primeiro', management.id), account('segundo', management.id),
    account('operador', directory.id), account('tags', tagsOnly.id),
    account('assistente', directory.id),
  ]);
  await prisma.userPermissionOverride.create({ data: {
    userId: assistant.id, tagId: directory.id, customOverrides: { gerenciar_acessos: true },
  } });

  const request = (actor, path, method = 'GET', body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { Cookie: 'token=' + signToken(actor.id), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const edit = (actor, target, body) => request(actor, '/users/' + target.id, 'PUT', body);
  const override = (actor, target, tag, customOverrides) => request(actor, `/users/${target.id}/permissions/${tag.id}`, 'PUT', { customOverrides });
  const assignTag = (actor, target, body) => request(actor, '/users/' + target.id + '/tag', 'PUT', body);
  const changeTag = (actor, target, permissions) => request(actor, '/tags/' + target.id, 'PUT', { permissions });

  const options = await request(operator, '/users/tag-options');
  assert.equal(options.status, 200);
  const entries = (await options.json()).data;
  assert.deepEqual(entries.find(option => option.id === directory.id), {
    id: directory.id, name: directory.name, color: directory.color, assignable: true,
  });
  assert.equal(entries.find(option => option.id === management.id).assignable, false);
  assert.equal((await request(operator, '/tags')).status, 403);
  assert.equal((await request(tagManager, '/users/tag-options')).status, 200);
  const accessResult = await request(tagManager, '/users/search', 'POST', { search: first.email });
  assert.equal(accessResult.status, 200);
  const accessRow = (await accessResult.json()).data[0];
  assert.deepEqual(Object.keys(accessRow).sort(), ['email', 'id', 'name', 'permissionOverrides', 'tag', 'tagId']);
  assert.equal(accessRow.tag.permissions.gerenciar_acessos, true);
  assert.equal((await request(tagManager, '/users/' + first.id)).status, 403);
  assert.equal((await request(tagManager, '/users')).status, 403);
  assert.equal((await request(tagManager, '/users', 'POST', {})).status, 403);
  assert.equal((await edit(tagManager, first, { name: 'Sem autorização' })).status, 403);
  assert.equal((await request(tagManager, '/users/' + first.id, 'DELETE')).status, 403);
  assert.equal((await assignTag(operator, first, { tagId: directory.id })).status, 403);
  assert.equal((await assignTag(tagManager, operator, { tagId: directory.id, isActive: false })).status, 400);
  assert.equal((await assignTag(tagManager, operator, { tagId: tagsOnly.id })).status, 204);
  assert.equal((await override(tagManager, operator, tagsOnly, { gerenciar_acessos: false })).status, 200);
  assert.equal((await request(operator, '/tags')).status, 403);
  assert.equal((await assignTag(tagManager, operator, { tagId: directory.id })).status, 204);
  const result = await request(operator, '/users/search', 'POST', { search: first.email });
  const row = (await result.json()).data[0];
  assert.equal(row.tag.name, management.name);
  assert.equal(row.tag.permissions, undefined);
  assert.equal(row.permissionOverrides, undefined);
  assert.equal((await edit(operator, first, { name: 'Nome editado', tagId: management.id })).status, 200);
  assert.equal((await override(operator, second, management, { gerenciar_acessos: false })).status, 403);
  assert.equal((await edit(operator, second, { isActive: false })).status, 403);

  assert.equal((await edit(first, first, { tagId: directory.id })).status, 409);
  assert.equal((await changeTag(first, management, { ...managerPermissions, gerenciar_acessos: false })).status, 409);
  assert.equal((await override(first, first, management, { gerenciar_acessos: false })).status, 409);
  assert.equal((await assignTag(tagManager, tagManager, { tagId: directory.id })).status, 409);
  assert.equal((await override(assistant, assistant, directory, {})).status, 409);
  assert.equal((await edit(first, first, { name: 'Novo nome' })).status, 200);
  assert.equal((await override(first, assistant, directory, {})).status, 200);
  assert.equal((await request(assistant, '/users/tag-options')).status, 200);
  assert.equal((await request(assistant, '/tags')).status, 403);
  const restrictedTag = await tag('restrita', defaults);
  await prisma.userPermissionOverride.create({ data: {
    userId: assistant.id, tagId: restrictedTag.id, customOverrides: { gerenciar_acessos: true },
  } });
  assert.equal((await edit(operator, assistant, { tagId: restrictedTag.id })).status, 403);

  const changes = await Promise.all([
    edit(first, second, { isActive: false }),
    edit(second, first, { isActive: false }),
  ]);
  const statuses = changes.map(response => response.status).sort();
  assert.equal(statuses[0], 200);
  assert.ok([401, 403].includes(statuses[1]));
  assert.equal(await prisma.user.count({ where: { tagId: management.id, isActive: true } }), 1);
  const deactivated = await prisma.user.findFirstOrThrow({ where: { tagId: management.id, isActive: false } });
  assert.equal((await edit(operator, deactivated, { isActive: true })).status, 403);
  assert.equal((await changeTag(tagManager, management, { ...managerPermissions, gerenciar_usuarios: false })).status, 200);
  assert.equal((await changeTag(tagManager, management, { ...managerPermissions, gerenciar_acessos: false })).status, 200);
  assert.equal((await changeTag(tagManager, tagsOnly, { ...defaults, gerenciar_acessos: false })).status, 409);
});
