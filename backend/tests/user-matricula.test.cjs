const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

test('garante matrícula única sob concorrência e aceita múltiplas matrículas nulas', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-matricula';
  const { prisma } = require('../src/config/database.ts');
  const key = randomUUID();
  const create = (suffix, matricula) => prisma.user.create({
    data: { id: key + suffix, name: 'Aluno', email: key + suffix + '@example.test',
      password: 'fixture', matricula },
  });
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { startsWith: key } } });
    await prisma.$disconnect();
  });

  const results = await Promise.allSettled([create('-a', key), create('-b', key)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'P2002');
  assert.equal(await prisma.user.count({ where: { matricula: key } }), 1);

  await Promise.all([create('-c', null), create('-d', null), create('-e', key + '-outra')]);
  await assert.rejects(
    prisma.user.update({ where: { id: key + '-c' }, data: { matricula: key } }),
    { code: 'P2002' },
  );
  assert.equal(await prisma.user.count({ where: { id: { startsWith: key }, matricula: null } }), 2);
});
