const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { test } = require('node:test');

const secret = 'segredo-local-para-testes-da-api';
const prefix = 'labcontrol-lifecycle-' + randomUUID();

async function startApi(t, databaseUrl) {
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));

  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    env: { ...process.env, PORT: String(port), DATABASE_URL: databaseUrl, JWT_SECRET: secret, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  });

  let output = '';
  const listening = new Promise(resolve => {
    child.stdout.on('data', chunk => {
      output += chunk.toString();
      if (output.includes('Environment: test')) resolve();
    });
  });
  child.stderr.on('data', chunk => { output += chunk.toString(); });

  await Promise.race([
    listening,
    closed.then(([code]) => { throw new Error(`A API encerrou na inicialização (${code}): ${output}`); }),
  ]);

  return { child, closed, url: `http://127.0.0.1:${port}/api` };
}

test('health retorna 503 e desabilita cache quando o banco está indisponível', { timeout: 15_000 }, async t => {
  const api = await startApi(t, 'postgresql://fixture@127.0.0.1:1/labcontrol');
  const response = await fetch(api.url + '/health', { signal: AbortSignal.timeout(12_000) });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.success, false);
  assert.deepEqual(body.data, { status: 'degraded', database: 'disconnected', readiness: 'not_ready' });
});

test('API pronta encerra os dois canais de notificações ao receber SIGTERM', {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 15_000,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = secret;
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const user = await prisma.user.create({
    data: { name: 'Teste de reinício', email: prefix + '@example.test', password: 'fixture' },
  });
  t.after(async () => {
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  const api = await startApi(t, process.env.TEST_DATABASE_URL);
  const ready = await fetch(api.url + '/health');
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await ready.json()).data, { status: 'ok', database: 'connected', readiness: 'ready' });

  const token = signToken(user.id);
  const connections = await Promise.all(['live', 'decisions'].map(async channel => {
    const response = await fetch(api.url + '/notifications/' + channel, {
      headers: { Cookie: 'token=' + token },
      signal: AbortSignal.timeout(8_000),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    const reader = response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /conectado/);
    return reader;
  }));

  api.child.kill('SIGTERM');
  const [result, ...frames] = await Promise.all([api.closed, ...connections.map(reader => reader.read())]);
  assert.deepEqual(result, [0, null]);
  assert.ok(frames.every(frame => frame.done));
});
