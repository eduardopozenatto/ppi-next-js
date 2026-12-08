const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('recupera contas locais e institucionais com e-mail verificado e consome o código uma vez', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-de-recuperacao';
  process.env.SMTP_USER = 'smtp-teste';
  process.env.SMTP_PASS = 'smtp-teste';
  let failDelivery = false;
  const deliveries = [];
  t.mock.method(require('nodemailer'), 'createTransport', () => ({
    sendMail: async message => {
      deliveries.push(message.html.match(/\b\d{6}\b/)[0]);
      if (failDelivery) throw new Error('SMTP indisponível');
    },
  }));
  const { prisma } = require('../src/config/database.ts');
  const app = require('../src/app.ts').default;
  const key = randomUUID();
  const user = (suffix, verified) => prisma.user.create({
    data: { name: 'Teste', email: key + suffix + '@example.test', password: 'fixture',
      emailVerifiedAt: verified ? new Date() : null },
  });
  const local = await user('-local', true);
  const unverified = await user('-pendente', false);
  const institutional = await user('-institucional', true);
  const institutionalUnverified = await user('-institucional-pendente', false);
  await prisma.sigaaIdentity.createMany({ data: [
    { userId: institutional.id, cpf: '83104742019' },
    { userId: institutionalUnverified.id, cpf: '16899525073' },
  ] });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { id: { in: [local.id, unverified.id, institutional.id, institutionalUnverified.id] } } });
    await prisma.$disconnect();
  });

  function post(path, body) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }

  const request = (email = local.email) => post('forgot-password', { email });
  const reset = code => post('reset-password', { email: local.email, code, newPassword: 'senha-nova-teste' });
  const resend = () => prisma.passwordRecovery.update({
    where: { userId: local.id }, data: { issuedAt: new Date(0) },
  });

  const absent = await request(key + '@example.test');
  assert.equal(absent.status, 200);
  const reply = await absent.json();
  assert.deepEqual(await (await request(unverified.email)).json(), reply);
  assert.deepEqual(await (await request(institutionalUnverified.email)).json(), reply);
  assert.equal((await post('reset-password', { email: institutionalUnverified.email, code: '000000', newPassword: 'senha-nova-teste' })).status, 400);
  assert.equal(deliveries.length, 0);

  await prisma.passwordResetCode.create({
    data: { userId: local.id, code: '123456', expiresAt: new Date(Date.now() + 60_000) },
  });
  assert.equal((await reset('123456')).status, 400);

  failDelivery = true;
  assert.deepEqual(await (await request()).json(), reply);
  assert.equal((await reset(deliveries.at(-1))).status, 400);
  failDelivery = false;
  await resend();

  assert.deepEqual(await (await request(local.email.toUpperCase())).json(), reply);
  assert.deepEqual(await (await request()).json(), reply);
  assert.equal(deliveries.length, 2);
  const first = deliveries.at(-1);
  const wrong = first === '000000' ? '111111' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) assert.equal((await reset(wrong)).status, 400);
  assert.equal((await reset(first)).status, 400);

  await resend();
  await request();
  const expired = deliveries.at(-1);
  await prisma.passwordRecovery.update({
    where: { userId: local.id }, data: { expiresAt: new Date(0) },
  });
  assert.equal((await reset(expired)).status, 400);

  await resend();
  await request();
  const code = deliveries.at(-1);
  const results = await Promise.all([reset(code), reset(code)]);
  assert.deepEqual(results.map(response => response.status).sort(), [200, 400]);
  assert.equal((await post('login', { user: local.email, pass: 'senha-nova-teste', tipo: 'local' })).status, 200);
  const sentBefore = deliveries.length;
  assert.deepEqual(await (await request(institutional.email)).json(), reply);
  assert.equal(deliveries.length, sentBefore + 1);
  assert.equal((await post('reset-password', { email: institutional.email, code: deliveries.at(-1), newPassword: 'senha-nova-teste' })).status, 200);
  assert.equal((await post('login', { user: institutional.email, pass: 'senha-nova-teste', tipo: 'local' })).status, 200);
});
