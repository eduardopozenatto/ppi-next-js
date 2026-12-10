const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

test('exclui somente os avisos do titular em todas as páginas e aceita repetição', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-notificacoes-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const users = [randomUUID(), randomUUID()];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  await prisma.user.createMany({ data: users.map(id => ({
    id, name: 'Usuário de teste', email: id + '@example.test', password: 'fixture',
  })) });
  await prisma.notification.createMany({ data: [
    ...Array.from({ length: 105 }, (_, i) => ({
      userId: users[0], title: 'Aviso ' + i, body: 'Teste',
      type: i % 2 === 0 ? 'announcement' : 'new_item', read: i % 3 === 0,
    })),
    { userId: users[1], title: 'De outra conta', body: 'Teste', type: 'reminder' },
  ] });

  const url = `http://127.0.0.1:${server.address().port}/api/notifications`;
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 401);
  const options = { method: 'DELETE', headers: { Authorization: 'Bearer ' + signToken(users[0]) } };
  const responses = await Promise.all([fetch(url + '?type=new_item', options), fetch(url, options)]);
  assert.ok(responses.every(response => response.status === 200));
  const counts = await Promise.all(responses.map(async response => (await response.json()).data.count));
  assert.deepEqual(counts.sort((a, b) => a - b), [0, 105]);
  assert.equal(await prisma.notification.count({ where: { userId: users[0] } }), 0);
  assert.equal(await prisma.notification.count({ where: { userId: users[1] } }), 1);
});
