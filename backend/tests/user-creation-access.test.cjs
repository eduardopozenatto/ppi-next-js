const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('cadastra contas locais e institucionais e respeita o vínculo e as permissões', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-cadastro-por-acesso';
  process.env.SMTP_USER = 'smtp-teste';
  process.env.SMTP_PASS = 'smtp-teste';
  const deliveries = [];
  t.mock.method(require('nodemailer'), 'createTransport', () => ({
    sendMail: async message => { deliveries.push(message); },
  }));
  const fetchReal = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (!String(url).startsWith('https://www3.fw.iffarroupilha.edu.br/auth/')) return fetchReal(url, options);
    const data = new URLSearchParams(options.body);
    return Promise.resolve(new Response(JSON.stringify({ status: data.get('pass') === 'senha-campus' ? 'success' : 'fail' })));
  });

  const { prisma } = require('../src/config/database.ts');
  const { hashPassword } = require('../src/utils/crypto.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const suffix = randomUUID();
  const address = label => suffix + '-' + label + '@example.test';
  const cpfs = ['52998224725', '11144477735', '12345678909', '98765432100', '39053344705'];
  const tag = (label, permissions) => prisma.tag.create({ data: { name: suffix + label, color: '#123456', description: '', permissions } });
  const [adminTag, limitedTag, normalTag] = await Promise.all([
    tag('admin', { gerenciar_usuarios: true, gerenciar_roles: true }),
    tag('limitado', { gerenciar_usuarios: true }),
    tag('comum', {}),
  ]);
  const [admin, limited] = await Promise.all([adminTag, limitedTag].map((tag, i) => prisma.user.create({
    data: { name: 'Operador', email: address(i), password: 'fixture', tagId: tag.id },
  })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.user.deleteMany({
      where: { OR: [{ email: { startsWith: suffix } }, { sigaaIdentity: { is: { cpf: { in: cpfs } } } }] },
    });
    await prisma.tag.deleteMany({ where: { name: { startsWith: suffix } } });
    await prisma.$disconnect();
  });

  function post(path, body, cookie, method = 'POST') {
    return fetchReal(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body),
    });
  }
  const session = user => 'token=' + signToken(user.id);
  const create = (body, actor = admin) => post('/users', {
    name: 'Pessoa cadastrada', tagId: normalTag.id, ...body,
  }, session(actor));
  const login = (tipo, user, pass = 'senha-campus') => post('/auth/login', { tipo, user, pass });

  const localInput = { accessType: 'local', email: address('local'), tagId: adminTag.id };
  assert.equal((await create(localInput, limited)).status, 403);
  assert.equal((await create({ accessType: 'local', email: address('papel'), role: 'admin' }, limited)).status, 403);
  assert.equal((await create({ ...localInput, matricula: 'incompatível' })).status, 400);
  assert.equal((await create({ ...localInput, cpf: cpfs[0] })).status, 400);
  const localResponse = await create(localInput);
  assert.equal(localResponse.status, 201);
  const local = (await localResponse.json()).data;
  assert.equal(local.matricula, null);
  assert.match(local.tempPassword, /^\d{6}$/);
  assert.equal((await create({ ...localInput, email: local.email.toUpperCase() })).status, 409);
  const signedIn = await login('local', local.email, local.tempPassword);
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await post('/auth/change-password', { currentPassword: local.tempPassword, newPassword: 'nova-senha-local' }, cookie)).status, 200);
  assert.equal((await login('local', local.email, 'nova-senha-local')).status, 200);

  assert.equal((await create({ accessType: 'sigaa', cpf: '11111111111' })).status, 400);
  const institutional = await create({ accessType: 'sigaa', cpf: '529.982.247-25', email: address('sigaa') });
  assert.equal(institutional.status, 201);
  const student = (await institutional.json()).data;
  assert.equal(student.mustCompleteProfile, true);
  assert.equal(student.mustChangePassword, false);
  assert.equal(student.tempPassword, undefined);
  assert.equal(student.emailVerifiedAt, null);
  assert.equal((await create({ accessType: 'ldap', cpf: cpfs[0] })).status, 409);
  assert.equal((await login('L', cpfs[0])).status, 409);
  assert.equal((await login('S', cpfs[0], 'senha-errada')).status, 401);
  const studentLogin = await login('S', cpfs[0]);
  assert.equal((await studentLogin.json()).data.id, student.id);
  const studentCookie = studentLogin.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await post('/auth/request-email-change', { newEmail: address('sigaa') }, studentCookie)).status, 200);
  const code = deliveries.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.equal((await post('/auth/complete-profile', { name: 'Aluno testado', email: address('sigaa'), code }, studentCookie)).status, 200);
  assert.equal((await prisma.user.findUnique({ where: { id: student.id } })).tagId, normalTag.id);

  const ldapResponse = await create({ accessType: 'ldap', cpf: cpfs[1] });
  assert.equal(ldapResponse.status, 201);
  const ldap = (await ldapResponse.json()).data;
  assert.match(ldap.email, /@primeiro-acesso\.invalid$/);
  assert.equal((await (await login('L', cpfs[1])).json()).data.id, ldap.id);

  const legacy = await prisma.user.create({ data: {
    name: 'Legado', email: address('legacy'), matricula: cpfs[2], password: await hashPassword('senha-legada'),
  } });
  assert.equal((await create({ accessType: 'sigaa', cpf: cpfs[2] })).status, 409);
  assert.equal((await login('local', legacy.matricula, 'senha-legada')).status, 200);
  await prisma.sigaaIdentity.create({ data: { cpf: cpfs[2], userId: legacy.id } });
  assert.equal((await login('S', cpfs[2])).status, 200);
  assert.equal((await login('L', cpfs[2])).status, 200);

  const [provisioned, firstLogin] = await Promise.all([create({ accessType: 'sigaa', cpf: cpfs[3] }), login('S', cpfs[3])]);
  assert.ok([201, 409].includes(provisioned.status));
  assert.equal(firstLogin.status, 200);
  assert.equal(await prisma.sigaaIdentity.count({ where: { cpf: cpfs[3] } }), 1);
  assert.equal((await post('/users/' + student.id, { tagId: adminTag.id }, session(limited), 'PUT')).status, 403);
});
