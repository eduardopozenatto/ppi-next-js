const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

test('sincroniza empréstimos e notificações somente com destinatários autorizados', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tags = [];
  const users = [];
  const streams = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    streams.forEach(controller => controller.abort());
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: { in: users } } });
    await prisma.inventoryItem.deleteMany({ where: { category: { name: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.tag.deleteMany({ where: { id: { in: tags } } });
    await prisma.$disconnect();
  });

  async function account(role, permissions) {
    const tag = await prisma.tag.create({ data: {
      name: prefix + role, color: '#000000', description: '', permissions,
    } });
    tags.push(tag.id);
    const user = await prisma.user.create({
      data: { name: role, email: prefix + role + '@example.test', password: 'fixture', tagId: tag.id },
    });
    users.push(user.id);
    return user;
  }
  const owner = await account('aluno', { pedir_emprestimos: true });
  const reviewer = await account('operador', { aprovar_emprestimos: true });
  const other = await account('colega', {});
  const category = await prisma.category.create({ data: { name: prefix } });
  const item = await prisma.inventoryItem.create({
    data: { name: prefix, categoryId: category.id, quantity: 1, availableQuantity: 1 },
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function request(user, path, { method = 'GET', body, signal } = {}) {
    return fetch(base + path, {
      method, body: body && JSON.stringify(body), signal,
      headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
    });
  }
  async function listen(user) {
    const controller = new AbortController();
    streams.push(controller);
    const response = await request(user, '/notifications/live', { signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const events = [];
    void (async () => {
      let buffer = '';
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const frames = buffer.split('\n\n');
        buffer = frames.pop();
        for (const frame of frames) if (frame.startsWith('data: ')) events.push(JSON.parse(frame.slice(6)));
      }
    })().catch(error => { if (!controller.signal.aborted) events.push(error); });
    return events;
  }
  async function expectEvent(events, type) {
    for (let i = 0; i < 100 && !events.some(event => event.type === type); i++) await wait(20);
    assert.ok(events.some(event => event.type === type), type);
  }
  const ownEvents = await listen(owner);
  const ownOtherDevice = await listen(owner);
  const reviewerEvents = await listen(reviewer);
  const otherEvents = await listen(other);

  const future = new Date();
  future.setUTCHours(12, 0, 0, 0);
  future.setUTCDate(future.getUTCDate() + 14);
  while ([0, 6].includes(future.getUTCDay())) future.setUTCDate(future.getUTCDate() + 1);
  const created = await request(owner, '/loans', {
    method: 'POST', body: { items: [{ inventoryItemId: item.id, quantity: 1 }], dueDate: future.toISOString() },
  });
  assert.equal(created.status, 201);
  const { data: loan } = await created.json();
  await expectEvent(reviewerEvents, 'queue');
  await expectEvent(reviewerEvents, 'notifications');
  await expectEvent(ownEvents, 'loans');
  assert.deepEqual(otherEvents, []);
  assert.equal((await request(other, '/loans/queue/' + loan.id)).status, 403);

  reviewerEvents.length = 0;
  assert.equal((await request(owner, '/loans/' + loan.id, { method: 'PATCH', body: { notes: 'Atualizado' } })).status, 200);
  await expectEvent(reviewerEvents, 'queue');
  reviewerEvents.length = 0;
  const decisionPath = '/loans/' + loan.id + '/status';
  assert.equal((await request(reviewer, decisionPath, {
    method: 'PUT', body: { status: 'active', expectedUpdatedAt: loan.updatedAt },
  })).status, 409);
  const detail = await (await request(reviewer, '/loans/queue/' + loan.id)).json();
  assert.equal(detail.data.notes, 'Atualizado');
  assert.equal((await request(reviewer, decisionPath, {
    method: 'PUT', body: { status: 'active', expectedUpdatedAt: detail.data.updatedAt },
  })).status, 200);
  await expectEvent(ownEvents, 'decision');
  await expectEvent(ownOtherDevice, 'decision');
  await expectEvent(reviewerEvents, 'queue');
  const decision = ownEvents.find(event => event.type === 'decision');
  assert.deepEqual(Object.keys(decision).sort(), ['decision', 'notificationId', 'type']);
  assert.equal(decision.decision, 'approval');

  ownOtherDevice.length = 0;
  assert.equal((await request(owner, '/notifications/read-all', { method: 'PUT', body: {} })).status, 200);
  await expectEvent(ownOtherDevice, 'notifications');
  assert.deepEqual(otherEvents, []);

  await prisma.tag.update({ where: { id: reviewer.tagId }, data: { permissions: {} } });
  reviewerEvents.length = 0;
  ownEvents.length = 0;
  assert.equal((await request(owner, '/loans/' + loan.id, {
    method: 'PATCH', body: { notes: 'Bloqueado' },
  })).status, 409);
  assert.equal((await request(reviewer, '/loans/queue')).status, 403);
  // A new committed loan still emits a personal event after the reviewer loses permission.
  await prisma.inventoryItem.update({ where: { id: item.id }, data: { availableQuantity: 1 } });
  assert.equal((await request(owner, '/loans', {
    method: 'POST', body: { items: [{ inventoryItemId: item.id, quantity: 1 }], dueDate: future.toISOString() },
  })).status, 201);
  await expectEvent(ownEvents, 'loans');
  await wait(100);
  assert.deepEqual(reviewerEvents, []);
});
