const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

test('atualiza sessões afetadas por tag, ajustes individuais e desativação', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-teste-de-sessao';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const permissions = {
    ver_itens: true, pedir_emprestimos: false, ver_notificacoes: true,
    manipular_estoque: false, gerar_relatorios: false, aprovar_emprestimos: false,
    gerenciar_itens: false, gerenciar_usuarios: false, gerenciar_roles: false,
    gerenciar_categorias: false, gerenciar_permissoes: false,
  };
  const streams = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    streams.forEach(stream => stream.abort());
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrower: { email: { startsWith: prefix } } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function tag(label, grants = {}) {
    return prisma.tag.create({ data: {
      name: prefix + label, color: '#000000', description: '', permissions: { ...permissions, ...grants },
    } });
  }
  async function account(label, tagId) {
    const user = await prisma.user.create({ data: {
      name: label, email: prefix + label + '@example.test', password: 'fixture', tagId,
    } });
    return { id: user.id, token: signToken(user.id) };
  }
  const operatorTag = await tag('Operador', { gerenciar_usuarios: true, gerenciar_roles: true });
  const originalTag = await tag('Original');
  const newTag = await tag('Aprovação', { aprovar_emprestimos: true });
  const operator = await account('operador', operatorTag.id);
  const student = await account('aluno', originalTag.id);
  const peer = await account('colega', newTag.id);
  const other = await account('outra-conta', originalTag.id);
  await prisma.userPermissionOverride.create({ data: {
    userId: peer.id, tagId: newTag.id, customOverrides: { aprovar_emprestimos: true },
  } });

  function request(account, path, { method = 'GET', body, signal } = {}) {
    return fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), signal,
      headers: { Cookie: 'token=' + account.token, 'Content-Type': 'application/json' },
    });
  }
  async function listen(account) {
    const stream = new AbortController();
    streams.push(stream);
    const response = await request(account, '/notifications/live', { signal: stream.signal });
    assert.equal(response.status, 200);
    const events = [];
    void (async () => {
      let buffer = '';
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const frames = buffer.split('\n\n');
        buffer = frames.pop();
        for (const frame of frames) if (frame.startsWith('data: ')) events.push(JSON.parse(frame.slice(6)));
      }
    })().catch(error => { if (!stream.signal.aborted) events.push(error); });
    return events;
  }
  async function expectSession(events) {
    for (let i = 0; i < 100 && !events.length; i++) await wait(20);
    assert.deepEqual(events.splice(0), [{ type: 'session' }]);
  }

  const studentEvents = await listen(student);
  const peerEvents = await listen(peer);
  const otherEvents = await listen(other);
  const updateStudent = body => request(operator, '/users/' + student.id, { method: 'PUT', body });
  const override = customOverrides => request(operator, `/users/${student.id}/permissions/${newTag.id}`, {
    method: 'PUT', body: { customOverrides },
  });
  const queue = account => request(account, '/loans/queue');
  const profile = async account => {
    const response = await request(account, '/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return (await response.json()).data;
  };

  assert.equal((await queue(student)).status, 403);
  const dashboard = account => request(account, '/dashboard/summary');
  assert.equal((await profile(student)).userPermissions.consultar_dashboard_operacional, false);
  assert.equal((await dashboard(student)).status, 403);
  assert.equal((await dashboard({ token: 'invalido' })).status, 401);
  assert.equal((await updateStudent({ tagId: newTag.id })).status, 200);
  await expectSession(studentEvents);
  assert.equal((await profile(student)).tag.name, newTag.name);
  assert.equal((await queue(student)).status, 200);

  assert.equal((await override({ aprovar_emprestimos: false })).status, 200);
  await expectSession(studentEvents);
  assert.equal((await profile(student)).userPermissions.aprovar_emprestimos, false);
  assert.equal((await queue(student)).status, 403);

  assert.equal((await request(operator, '/tags/' + newTag.id, {
    method: 'PUT', body: { permissions },
  })).status, 200);
  await Promise.all([expectSession(studentEvents), expectSession(peerEvents)]);
  assert.equal((await queue(peer)).status, 200);
  assert.equal((await queue(student)).status, 403);

  assert.equal((await request(student, '/users/' + other.id, { method: 'PUT', body: { tagId: newTag.id } })).status, 403);
  assert.equal((await override({ aprovar_emprestimos: 'sim' })).status, 400);
  assert.equal((await override({ aprovar_emprestimos: true })).status, 200);
  await expectSession(studentEvents);
  assert.equal((await queue(student)).status, 200);

  const dashboardPermission = { consultar_dashboard_operacional: true };
  const updateTag = grants => request(operator, '/tags/' + newTag.id, {
    method: 'PUT', body: { permissions: { ...permissions, ...grants } },
  });
  const initialCount = await prisma.loan.count({ where: { status: { in: ['pending', 'in_review'] } } });
  await prisma.loan.createMany({
    data: ['pending', 'in_review', 'active'].map(status => ({
      status, borrowerId: other.id, loanDate: new Date(), dueDate: new Date(), notes: 'Observação privada',
    })),
  });

  assert.equal((await updateTag(dashboardPermission)).status, 200);
  await Promise.all([expectSession(studentEvents), expectSession(peerEvents)]);
  assert.equal((await profile(student)).userPermissions.consultar_dashboard_operacional, true);
  const summary = await dashboard(student);
  assert.equal(summary.status, 200);
  assert.equal(summary.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await summary.json()).data, { awaitingDecisionCount: initialCount + 2 });

  assert.equal((await override({ consultar_dashboard_operacional: false })).status, 200);
  await expectSession(studentEvents);
  assert.equal((await profile(student)).userPermissions.consultar_dashboard_operacional, false);
  assert.equal((await dashboard(student)).status, 403);
  assert.equal((await dashboard(peer)).status, 200);

  assert.equal((await updateTag({})).status, 200);
  await Promise.all([expectSession(studentEvents), expectSession(peerEvents)]);
  assert.equal((await override(dashboardPermission)).status, 200);
  await expectSession(studentEvents);
  assert.equal((await dashboard(student)).status, 200);
  assert.equal((await dashboard(peer)).status, 403);
  assert.equal((await request(student, '/loans/fixture/status', { method: 'PUT', body: { status: 'active' } })).status, 403);
  assert.equal((await request(student, '/inventory/fixture', { method: 'PUT', body: {} })).status, 403);
  assert.equal((await request(student, '/reports/export/loans')).status, 403);

  for (const flag of ['mustChangePassword', 'mustCompleteProfile']) {
    await prisma.user.update({ where: { id: student.id }, data: { [flag]: true } });
    assert.equal((await dashboard(student)).status, 403);
    await prisma.user.update({ where: { id: student.id }, data: { [flag]: false } });
  }

  assert.equal((await updateStudent({ isActive: false })).status, 200);
  await expectSession(studentEvents);
  assert.equal((await request(student, '/auth/me')).status, 401);
  assert.equal((await request({ token: 'invalido' }, '/auth/me')).status, 401);
  assert.deepEqual(peerEvents, []);
  assert.deepEqual(otherEvents, []);
});
