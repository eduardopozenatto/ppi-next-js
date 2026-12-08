const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');

test('migra concessões e revogações antigas por camada, sem ativar chaves inertes', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-teste-migracao';
  const { Client } = require('pg');
  const { prisma } = require('../src/config/database.ts');
  const { effectivePermissions } = require('../src/utils/permissions.ts');
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  const prefix = randomUUID();
  await client.connect();
  t.after(async () => {
    await client.end();
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const tag = (name, permissions) => prisma.tag.create({
    data: { name: prefix + name, color: '#123456', description: '', permissions },
  });
  const [legacy, inert, existing] = await Promise.all([
    tag('legacy', { gerenciar_roles: true, aprovar_emprestimos: true, pedir_emprestimos: true, ver_itens: false }),
    tag('inert', { gerenciar_itens: true, gerenciar_permissoes: true }),
    tag('existing', { aprovar_emprestimos: true, gerenciar_calendario: false, gerenciar_roles: true, gerenciar_acessos: false }),
  ]);
  async function account(name, tagId, customOverrides) {
    const user = await prisma.user.create({
      data: { name, email: `${prefix}-${name}@example.test`, tagId, password: 'fixture' },
    });
    if (customOverrides) {
      await prisma.userPermissionOverride.create({ data: { userId: user.id, tagId, customOverrides } });
    }
    return user;
  }
  const inherited = await account('herdada', legacy.id);
  const revoked = await account('revogada', legacy.id, { gerenciar_roles: false, aprovar_emprestimos: false });
  const granted = await account('concedida', inert.id, { gerenciar_roles: true, aprovar_emprestimos: true });
  const inactiveGrants = await account('inertes', inert.id);
  const canonicalDenied = await account('atual', existing.id, { gerenciar_roles: true, gerenciar_acessos: false });
  const audit = readFileSync(new URL('../prisma/audit-permission-transition.sql', `file://${__filename}`), 'utf8');
  const [projection] = (await client.query(audit)).rows;
  assert.ok(projection.new_override_manager_ids.includes(inherited.id));
  assert.ok(projection.new_override_manager_ids.includes(granted.id));
  assert.ok(!projection.new_override_manager_ids.includes(revoked.id));

  const migration = readFileSync(new URL('../prisma/migrations/20261208040000_consolidate_permissions/migration.sql', `file://${__filename}`), 'utf8');
  await client.query(migration);
  await client.query(migration);
  async function grants(user) {
    return effectivePermissions(await prisma.user.findUniqueOrThrow({
      where: { id: user.id }, include: { tag: true, permissionOverrides: true },
    }));
  }
  for (const user of [inherited, granted]) {
    const effective = await grants(user);
    assert.equal(effective.gerenciar_acessos, true);
    assert.equal(effective.gerenciar_calendario, true);
  }
  for (const user of [revoked, canonicalDenied]) {
    const effective = await grants(user);
    assert.equal(effective.gerenciar_acessos, false);
    assert.equal(effective.gerenciar_calendario, false);
  }
  const inertGrants = await grants(inactiveGrants);
  assert.equal(inertGrants.gerenciar_acessos, undefined);
  assert.equal(inertGrants.manipular_estoque, undefined);
  assert.equal((await grants(revoked)).ver_itens, true);
  await prisma.userPermissionOverride.update({
    where: { userId_tagId: { userId: revoked.id, tagId: legacy.id } },
    data: { customOverrides: { pedir_emprestimos: false, aprovar_emprestimos: false } },
  });
  const independent = await grants(revoked);
  assert.equal(independent.ver_itens, false);
  assert.equal(independent.gerenciar_calendario, true);
});
