const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

test('regulariza contas legadas SIGAA e LDAP na conta original com confirmação administrativa', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-vinculo-institucional';
  const fetchReal = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (!String(url).startsWith('https://www3.fw.iffarroupilha.edu.br/auth/')) return fetchReal(url, options);
    const input = new URLSearchParams(options.body);
    return Promise.resolve(Response.json({ status: input.get('pass') === 'senha-campus' ? 'success' : 'fail' }));
  });

  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const server = require('../src/app.ts').default.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const prefix = randomUUID();
  const [sigaaCpf, ldapCpf, alternativeCpf, conflictCpf, raceCpf, freshCpf] =
    ['52998224725', '11144477735', '12345678909', '98765432100', '39053344705', '86288366757'];
  const cpfs = [sigaaCpf, ldapCpf, alternativeCpf, conflictCpf, raceCpf, freshCpf];

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    const members = { email: { startsWith: prefix } };
    const actors = await prisma.user.findMany({ where: members, select: { id: true } });
    await prisma.institutionalLinkAudit.deleteMany({ where: { actorId: { in: actors.map(actor => actor.id) } } });
    await prisma.loan.deleteMany({ where: { borrower: members } });
    await prisma.user.deleteMany({ where: { OR: [members, { sigaaIdentity: { cpf: { in: cpfs } } }] } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function tag(label, permissions) {
    return prisma.tag.create({ data: { name: prefix + label, color: '#123456', description: '', permissions } });
  }
  const full = await tag('gestão', { gerenciar_usuarios: true, gerenciar_acessos: true });
  const usersOnly = await tag('usuários', { gerenciar_usuarios: true });
  const accessOnly = await tag('acessos', { gerenciar_acessos: true });
  const ordinary = await tag('aluno', { pedir_emprestimos: true });

  function account(label, data = {}) {
    return prisma.user.create({ data: { name: label, email: prefix + '-' + label + '@example.test', password: 'fixture', tagId: ordinary.id, ...data } });
  }
  const operator = await account('admin', { role: 'admin', tagId: full.id });
  const delegate = await account('delegado', { tagId: full.id });
  const contactUser = await account('usuários', { tagId: usersOnly.id });
  const accessUser = await account('acessos', { tagId: accessOnly.id });
  const student = await account('legado-sigaa', { matricula: '529.982.247-25' });
  const teacher = await account('legado-ldap', { matricula: ldapCpf });
  const differentEnrollment = await account('outra-matricula', { matricula: 'IF-2022-473' });
  const unclassified = await account('provedor-antigo', { sigaaIdentity: { create: { cpf: conflictCpf } } });
  const inactive = await account('inativo', { isActive: false });
  const raceOne = await account('corrida-1');
  const raceTwo = await account('corrida-2');

  const loan = await prisma.loan.create({ data: {
    borrowerId: student.id, status: 'returned', loanDate: new Date(), dueDate: new Date(),
  } });

  function call(path, { method = 'GET', body, token } = {}) {
    return fetchReal(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Cookie: 'token=' + token }) },
      body: body && JSON.stringify(body),
    });
  }
  const login = (cpf, tipo, pass = 'senha-campus') => call('/auth/login', { method: 'POST', body: { user: cpf, tipo, pass } });
  const link = (actor, target, cpf, provider = 'sigaa', confirmed = true) => call('/users/' + target.id + '/institutional-link', {
    method: 'POST', body: { cpf, provider, confirmed }, token: signToken(actor.id),
  });
  for (const [cpf, provider] of [[sigaaCpf, 'S'], [ldapCpf, 'L']]) {
    const response = await login(cpf, provider);
    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /Procure a equipe do laboratório/);
  }

  const directory = await call('/users/search', { method: 'POST', token: signToken(operator.id), body: { search: student.name } });
  const data = await directory.json();
  assert.equal(data.data[0].matricula, null);
  assert.equal(data.data[0].legacyCpfMatricula, true);
  assert.ok(!JSON.stringify(data).includes(sigaaCpf) && !JSON.stringify(data).includes(student.matricula));
  const selected = await call('/users/' + teacher.id, { token: signToken(operator.id) });
  assert.equal((await selected.json()).data.matricula, null);

  assert.equal((await link(contactUser, student, sigaaCpf)).status, 403);
  assert.equal((await link(accessUser, student, sigaaCpf)).status, 403);
  assert.equal((await link(operator, operator, raceCpf)).status, 403);
  assert.equal((await link(delegate, operator, raceCpf)).status, 403);
  assert.equal((await link(operator, inactive, raceCpf)).status, 409);
  assert.equal((await link(operator, student, '123')).status, 400);
  assert.equal((await link(operator, student, sigaaCpf, 'sigaa', false)).status, 400);
  assert.equal((await link(operator, raceOne, sigaaCpf)).status, 409);
  assert.equal(await prisma.institutionalLinkAudit.count({ where: { actorId: operator.id } }), 0);

  const linked = await link(operator, student, student.matricula);
  assert.equal(linked.status, 200);
  assert.deepEqual((await linked.json()).data, { provider: 'sigaa', changed: true });
  const again = await link(operator, student, sigaaCpf);
  assert.deepEqual((await again.json()).data, { provider: 'sigaa', changed: false });
  assert.equal((await link(operator, student, sigaaCpf, 'ldap')).status, 409);
  assert.equal((await link(operator, student, alternativeCpf)).status, 409);
  assert.equal((await link(operator, teacher, sigaaCpf, 'ldap')).status, 409);
  assert.equal((await link(operator, teacher, ldapCpf, 'ldap')).status, 200);
  assert.equal((await link(operator, differentEnrollment, alternativeCpf)).status, 200);
  assert.equal((await link(operator, unclassified, conflictCpf, 'ldap')).status, 200);

  assert.equal((await login(sigaaCpf, 'S', 'errada')).status, 401);
  assert.equal((await login(sigaaCpf, 'L')).status, 409);
  for (const [account, cpf, provider] of [[student, sigaaCpf, 'S'], [teacher, ldapCpf, 'L'], [differentEnrollment, alternativeCpf, 'S'], [unclassified, conflictCpf, 'L']]) {
    const session = await login(cpf, provider);
    assert.equal(session.status, 200);
    assert.equal((await session.json()).data.id, account.id);
    assert.match(session.headers.get('set-cookie'), /^token=/);
  }
  const studentAfter = await prisma.user.findUniqueOrThrow({ where: { id: student.id } });
  assert.equal(studentAfter.tagId, student.tagId);
  assert.equal(studentAfter.matricula, student.matricula);
  assert.equal(studentAfter.email, student.email);
  assert.equal((await prisma.loan.findUniqueOrThrow({ where: { id: loan.id } })).borrowerId, student.id);

  const concurrent = await Promise.all([link(operator, raceOne, raceCpf), link(operator, raceTwo, raceCpf)]);
  assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
  assert.equal(await prisma.sigaaIdentity.count({ where: { cpf: raceCpf } }), 1);
  const audit = await prisma.institutionalLinkAudit.findMany({ where: { actorId: operator.id } });
  assert.equal(audit.length, 5);
  assert.equal(audit.find(entry => entry.userId === unclassified.id).outcome, 'provider_confirmed');
  assert.ok(!JSON.stringify(audit).includes(sigaaCpf));

  const fresh = await login(freshCpf, 'L');
  assert.equal(fresh.status, 200);
  const identity = await prisma.sigaaIdentity.findUniqueOrThrow({ where: { cpf: freshCpf }, include: { user: true } });
  assert.equal(identity.provider, 'ldap');
  assert.equal(identity.user.mustCompleteProfile, true);
});
