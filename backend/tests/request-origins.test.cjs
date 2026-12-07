const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

test('permite somente origens configuradas e bloqueia escritas de outras origens', async t => {
  const frontend = 'https://labcontrol.example';
  const preview = 'https://labcontrol-preview.vercel.app';
  process.env.NODE_ENV = 'production';
  process.env.CORS_ORIGIN = ` ${frontend}, ${preview} `;
  process.env.DATABASE_URL = 'postgresql://fixture:fixture@127.0.0.1:1/fixture';
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';

  const app = require('../src/app.ts').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/auth/login`;
  const preflight = origin => fetch(url, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
  });
  const login = headers => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: '{}',
  });

  for (const origin of [frontend, preview]) {
    const response = await preflight(origin);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');

    const allowed = await login({ Origin: origin });
    assert.equal(allowed.status, 400); // A rota recebe a solicitação e valida o corpo.
    assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  }

  for (const origin of [
    'https://outro.vercel.app',
    'http://localhost:3000',
    'https://labcontrol.example.invalid',
    'null',
  ]) {
    const response = await preflight(origin);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    const blocked = await login({ Origin: origin, Cookie: 'token=fixture' });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  }

  assert.equal((await login({ Referer: frontend + '/login' })).status, 400);
  assert.equal((await login({ Referer: 'https://outro.example/login' })).status, 403);
  assert.equal((await login({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await login({})).status, 400);
});
