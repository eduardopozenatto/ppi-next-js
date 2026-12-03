const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('limita lista e detalhe pessoais ao titular e separa fila de relatórios', {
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
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.tag.deleteMany({ where: { id: { in: tags } } });
    await prisma.$disconnect();
  });

  async function account(name, permissions, role = 'user') {
    const tag = await prisma.tag.create({
      data: { name: prefix + name, color: '#000000', description: '', permissions },
    });
    tags.push(tag.id);
    const user = await prisma.user.create({
      data: { name: prefix + name, email: prefix + name + '@example.test', password: 'fixture', role, tagId: tag.id },
    });
    users.push(user.id);
    return user.id;
  }

  const student = await account('aluno', {});
  const admin = await account('admin', { aprovar_emprestimos: true, gerar_relatorios: true }, 'admin');
  const approver = await account('aprova', { aprovar_emprestimos: true });
  const reporter = await account('relata', { gerar_relatorios: true });
  const createLoan = borrowerId => prisma.loan.create({
    data: { borrowerId, loanDate: new Date(), dueDate: new Date('2030-01-10T12:00:00Z') },
  });
  const studentLoan = await createLoan(student);
  const adminLoan = await createLoan(admin);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const request = (user, path, body) => fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { Cookie: 'token=' + signToken(user), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });

  for (const [user, expected] of [[student, [studentLoan.id]], [admin, [adminLoan.id]], [approver, []], [reporter, []]]) {
    const response = await request(user, '/loans?borrowerId=' + student);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.deepEqual(page.data.map(loan => loan.id), expected);
    assert.equal(page.total, expected.length);
  }
  assert.equal((await request(admin, '/loans/' + studentLoan.id)).status, 404);
  assert.equal((await request(student, '/loans/' + studentLoan.id)).status, 200);
  assert.equal((await request(student, '/loans/queue')).status, 403);
  assert.equal((await request(reporter, '/loans/queue')).status, 403);
  assert.equal((await request(approver, '/reports/loans/list')).status, 403);
  for (const [user, path] of [[approver, '/loans/queue'], [reporter, '/reports/loans/list']]) {
    const response = await request(user, path + '?status=pending&limit=1');
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.data.length, 1);
    assert.ok(page.total >= 2);
    assert.equal(page.totalPages, page.total);
  }
  assert.equal((await request(reporter, '/loans/search', { search: prefix })).status, 403);
  const filtered = await request(approver, '/loans/search', { search: prefix });
  assert.equal(filtered.status, 200);
  assert.equal((await filtered.json()).total, 2);
});
