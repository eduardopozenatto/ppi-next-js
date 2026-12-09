const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

test('separa comunicados e escolhas de canal e recupera uma entrega SMTP temporariamente recusada', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 30_000,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-teste-notificacoes';
  process.env.SMTP_USER = 'smtp-teste';
  process.env.SMTP_PASS = 'smtp-teste';
  process.env.NOTIFICATION_APP_URL = 'https://labcontrol.example';
  const attempts = [];
  let refuseOnce = true;
  t.mock.method(require('nodemailer'), 'createTransport', () => ({
    sendMail: async message => {
      attempts.push(message);
      if (message.to.startsWith('email-') && refuseOnce) {
        refuseOnce = false;
        throw Object.assign(new Error('Temporary SMTP refusal'), { responseCode: 450 });
      }
      return { accepted: [message.to] };
    },
  }));

  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const { startCatalogNotifications } = require('../src/services/catalog-notifications.ts');
  const { default: app } = require('../src/app.ts');
  const id = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const tags = { operator: id + '-operator', campus: id + '-campus' };
  const grants = { ver_notificacoes: true, ver_itens: true };
  const user = kind => kind + '-' + id;
  const email = kind => user(kind) + '@example.test';
  const kinds = ['operator', 'in-app', 'email', 'both', 'none', 'unverified', 'revoked', 'inactive'];
  let stop = async () => {};
  t.after(async () => {
    await stop();
    await new Promise(resolve => server.close(resolve));
    await prisma.announcement.deleteMany({ where: { authorId: user('operator') } });
    await prisma.inventoryItem.deleteMany({ where: { name: { startsWith: id } } });
    await prisma.category.deleteMany({ where: { id } });
    await prisma.user.deleteMany({ where: { id: { in: kinds.map(user) } } });
    await prisma.tag.deleteMany({ where: { id: { in: Object.values(tags) } } });
    await prisma.$disconnect();
  });
  await prisma.tag.createMany({ data: [
    { id: tags.operator, name: tags.operator, color: '#123456', description: 'Operação', permissions: { ...grants, enviar_comunicados: true, manipular_estoque: true } },
    { id: tags.campus, name: tags.campus, color: '#123456', description: 'Campus', permissions: grants },
  ] });
  await prisma.user.createMany({ data: kinds.map(kind => ({
    id: user(kind), email: email(kind), name: kind, password: 'fixture',
    tagId: kind === 'operator' ? tags.operator : tags.campus, isActive: kind !== 'inactive',
    emailVerifiedAt: kind === 'unverified' ? null : new Date(),
    catalogNotifyInApp: ['in-app', 'both', 'revoked', 'inactive'].includes(kind),
    catalogNotifyEmail: ['email', 'both', 'inactive'].includes(kind),
  })) });
  await prisma.userPermissionOverride.create({ data: { userId: user('revoked'), tagId: tags.campus, customOverrides: { ver_notificacoes: false } } });
  await prisma.category.create({ data: { id, name: id + ' Equipamentos' } });

  function request(kind, path, method = 'GET', payload) {
    return fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: 'Bearer ' + signToken(user(kind)), 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  }
  const preferences = '/notifications/preferences';
  const recipients = { audience: 'tags', tagIds: [tags.campus, tags.campus] };
  const preview = await request('operator', '/notifications/announcements/preview', 'POST', recipients);
  assert.equal((await preview.json()).data.count, 5);
  const announcement = { ...recipients, requestId: randomUUID(), title: 'Aviso do laboratório', body: 'Horário especial.' };
  assert.equal((await request('none', '/notifications/announcements', 'POST', announcement)).status, 403);
  const publishes = await Promise.all([1, 2].map(() => request('operator', '/notifications/announcements', 'POST', announcement)));
  for (const response of publishes) assert.equal((await response.json()).data.delivered, 5);
  const received = await prisma.notification.findMany({ where: { type: 'announcement', userId: { in: kinds.map(user) } } });
  assert.equal(received.length, 5);
  assert.ok(received.every(notice => notice.senderName === 'operator'));
  assert.ok(received.some(notice => notice.userId === user('none')));
  assert.equal((await request('unverified', preferences, 'PUT', { inApp: true, email: true })).status, 409);
  assert.equal((await request('in-app', preferences, 'PUT', { inApp: true, email: false })).status, 200);
  assert.deepEqual((await (await request('in-app', preferences)).json()).data, { inApp: true, email: false, emailVerified: true });

  const legacy = await prisma.inventoryItem.create({ data: { name: id + ' Legado', categoryId: id, catalogPublished: true, isActive: false } });
  assert.equal((await request('operator', '/inventory/' + legacy.id, 'PUT', { isActive: true })).status, 200);
  const draft = await request('operator', '/inventory', 'POST', { name: id + ' Projetor', categoryId: id, quantity: 2, isActive: false });
  assert.equal(draft.status, 201);
  const { data: item } = await draft.json();
  assert.equal(await prisma.catalogPublication.count({ where: { itemId: item.id } }), 0);
  const activations = await Promise.all([1, 2].map(() => request('operator', '/inventory/' + item.id, 'PUT', { isActive: true, categoryId: id })));
  assert.ok(activations.every(response => response.status === 200));
  assert.equal(await prisma.catalogPublication.count({ where: { itemId: item.id } }), 1);
  assert.equal(await prisma.catalogPublication.count({ where: { itemId: legacy.id } }), 0);

  async function waitFor(check) {
    for (let i = 0; i < 120; i++) {
      if (await check()) return;
      await delay(50);
    }
    assert.fail('Tempo esgotado aguardando a fila: ' + JSON.stringify({ deliveries: await deliveries(), attempts: attempts.length }));
  }
  const deliveries = () => prisma.catalogEmailDelivery.findMany({ where: { itemId: item.id }, orderBy: { userId: 'asc' } });
  stop = startCatalogNotifications();
  await waitFor(async () => {
    const rows = await deliveries();
    return rows.some(row => row.status === 'sent') && rows.some(row => row.status === 'pending' && row.attempts === 1);
  });
  await stop();
  assert.deepEqual((await deliveries()).map(row => [row.userId, row.status, row.attempts]), [
    [user('both'), 'sent', 1], [user('email'), 'pending', 1],
  ]);
  const internal = await prisma.notification.findMany({ where: { itemId: item.id, type: 'new_item' } });
  assert.deepEqual(internal.map(notice => notice.userId).sort(), [user('both'), user('in-app')]);
  assert.ok(attempts.every(message => message.text.includes(`https://labcontrol.example/inventory/${item.id}`)));
  assert.equal((await request('operator', '/inventory/' + item.id, 'PUT', { description: 'Editado' })).status, 200);
  await prisma.catalogEmailDelivery.updateMany({ where: { itemId: item.id, status: 'pending' }, data: { nextAttempt: new Date(0) } });
  stop = startCatalogNotifications();
  await waitFor(async () => (await deliveries()).every(row => row.status === 'sent'));
  await stop();
  assert.deepEqual(attempts.map(message => message.to).sort(), [email('both'), email('email'), email('email')]);
  assert.equal(await prisma.notification.count({ where: { itemId: item.id } }), 2);
});
