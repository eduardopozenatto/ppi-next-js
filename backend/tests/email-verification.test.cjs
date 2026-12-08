const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('confirma o endereço e consome seu código uma única vez', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  process.env.SMTP_USER = 'smtp-teste';
  process.env.SMTP_PASS = 'smtp-teste';
  let code;
  let failDelivery = false;
  t.mock.method(require('nodemailer'), 'createTransport', () => ({
    sendMail: async message => {
      if (failDelivery) throw new Error('SMTP indisponível');
      code = message.text.match(/\b\d{6}\b/)[0];
    },
  }));
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const id = randomUUID();
  const email = id + '@example.test';
  const original = id + '@primeiro-acesso.invalid';
  const other = randomUUID();
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { id: { in: [id, other] } } });
    await prisma.$disconnect();
  });
  await prisma.user.createMany({ data: [
    { id, email: original, password: 'fixture', name: '', mustCompleteProfile: true },
    { id: other, email: other + '@example.test', password: 'fixture', name: 'Outro' },
  ] });
  const post = (path, body, user = id) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(user) },
    body: JSON.stringify(body),
  });
  const request = () => post('request-email-change', { newEmail: email });
  const confirm = (value, address = email, user = id) => post('confirm-email-change', { code: value, newEmail: address }, user);
  const profile = async () => prisma.user.findUniqueOrThrow({ where: { id } });
  const allowResend = () => prisma.emailVerification.update({ where: { userId: id }, data: { issuedAt: new Date(0) } });

  assert.equal((await post('complete-profile', { name: 'Aluno', email })).status, 400);
  assert.equal((await post('request-email-change', { newEmail: 'inválido' })).status, 400);
  assert.equal((await post('request-email-change', { newEmail: other + '@example.test' })).status, 409);
  failDelivery = true;
  assert.equal((await request()).status, 503);
  assert.equal(await prisma.emailVerification.count({ where: { userId: id } }), 0);
  failDelivery = false;
  const sent = await request();
  assert.equal(sent.status, 200);
  assert.equal((await sent.json()).data, null);
  assert.equal((await request()).status, 429);
  assert.equal((await confirm(code, other + '@example.test')).status, 400);
  assert.equal((await confirm(code, email, other)).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await confirm('000000')).status, 400);
  assert.equal((await confirm(code)).status, 400);
  await allowResend();
  await request();
  await prisma.emailVerification.update({ where: { userId: id }, data: { expiresAt: new Date(0) } });
  assert.equal((await confirm(code)).status, 400);
  const oldCode = code;
  await allowResend();
  await request();
  assert.equal((await confirm(oldCode)).status, 400);
  assert.equal((await profile()).email, original);
  const finish = () => post('complete-profile', { name: 'Aluno', email: email.toUpperCase(), code });
  const concurrent = await Promise.all([finish(), finish()]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 400]);
  const updated = await profile();
  assert.equal(updated.mustCompleteProfile, false);
  assert.equal(updated.email, email);
  assert.ok(updated.emailVerifiedAt);
  assert.equal((await request()).status, 409);
  const replacement = 'novo-' + email;
  assert.equal((await post('request-email-change', { newEmail: replacement })).status, 200);
  assert.equal((await profile()).email, email);
  assert.equal((await confirm(code, replacement)).status, 200);
  assert.equal((await profile()).email, replacement);
  assert.equal((await confirm(code, replacement)).status, 400);
});
