const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('sem remetente SMS, o perfil permite salvar telefone sem gerar confirmação', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-de-telefone';
  process.env.PHONE_VERIFICATION_LOG_CODE = '0';
  process.env.TWILIO_ACCOUNT_SID = '';
  process.env.TWILIO_AUTH_TOKEN = '';
  process.env.TWILIO_PHONE_NUMBER = '';

  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const id = randomUUID();
  const phone = '54991234567';
  await prisma.user.create({ data: {
    id, name: 'Conta de teste', email: id + '@example.test', password: 'fixture',
    emailVerifiedAt: new Date(),
  } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.delete({ where: { id } });
    await prisma.$disconnect();
  });

  const request = (path, method, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(id) },
  });

  const profile = async () => (await (await request('me', 'GET')).json()).data;
  assert.equal((await profile()).phoneVerificationAvailable, false);

  const sms = await request('request-phone-change', 'POST', { newPhone: phone });
  assert.equal(sms.status, 503);
  assert.match((await sms.json()).message, /e-mail verificado/);
  assert.equal(await prisma.phoneVerification.count({ where: { userId: id } }), 0);

  assert.equal((await request('me', 'PATCH', { phone })).status, 200);
  const updated = await profile();
  assert.equal(updated.phone, phone);
  assert.equal(updated.phoneVerified, false);
  assert.equal(updated.emailVerified, true);
});
