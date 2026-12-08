const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('vincula o SMS à conta e ao telefone e impede reenvio para contato verificado', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-de-telefone';
  process.env.PHONE_VERIFICATION_LOG_CODE = '0';
  process.env.TWILIO_ACCOUNT_SID = 'ACfixture';
  process.env.TWILIO_AUTH_TOKEN = 'fixture';
  process.env.TWILIO_PHONE_NUMBER = '+15555550123';

  const fetchReal = globalThis.fetch;
  let fail = true;
  let code;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://api.twilio.com/')) return fetchReal(url, options);
    assert.equal(options.body.get('To'), '+5554991234567');
    code = options.body.get('Body').match(/\b\d{6}\b/)[0];
    return new Response(null, { status: fail ? 503 : 201 });
  });

  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const id = randomUUID();
  const other = randomUUID();
  await prisma.user.createMany({ data: [id, other].map(id => ({
    id, email: id + '@example.test', name: 'Conta de teste', phone: '(54) 99123-4567',
    emailVerifiedAt: new Date(), password: 'fixture',
  })) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({ where: { id: { in: [id, other] } } });
    await prisma.$disconnect();
  });

  function request(path, method, body, userId = id) {
    return fetchReal(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(userId) },
    });
  }
  const send = (newPhone = '(54) 99123-4567') => request('request-phone-change', 'POST', { newPhone });
  const confirm = (newPhone, userId = id) => request('confirm-phone-change', 'POST', { newPhone, code }, userId);
  const profile = async () => (await (await request('me', 'GET')).json()).data;

  assert.equal((await profile()).emailVerified, true);
  assert.equal((await profile()).phoneVerified, false);
  assert.equal((await profile()).phoneVerificationAvailable, true);
  assert.equal((await send()).status, 503);
  assert.equal((await confirm('54991234567')).status, 400);

  await prisma.phoneVerification.update({ where: { userId: id }, data: { issuedAt: new Date(0) } });
  fail = false;
  assert.equal((await send('+55 (54) 99123-4567')).status, 200);
  assert.equal((await send()).status, 429);
  assert.equal((await confirm('54991234568')).status, 400);
  assert.equal((await confirm('54991234567', other)).status, 400);

  const results = await Promise.all([confirm('54991234567'), confirm('54991234567')]);
  assert.deepEqual(results.map(response => response.status).sort(), [200, 400]);
  assert.equal((await profile()).phoneVerified, true);
  assert.equal((await send()).status, 409);

  assert.equal((await request('me', 'PATCH', { phone: '54991234568' })).status, 200);
  assert.equal((await profile()).phoneVerified, false);
});
