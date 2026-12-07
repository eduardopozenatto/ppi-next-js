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
  await prisma.user.update({ where: { id: admin }, data: { name: prefix + 'aluno' } });
  await prisma.sigaaIdentity.create({ data: { cpf: '19426735806', userId: student } });
  await prisma.loan.createMany({ data: Array.from({ length: 11 }, () => ({
    borrowerId: student, loanDate: new Date(), dueDate: new Date('2030-01-10T12:00:00Z'), status: 'returned',
  })) });

  async function search(body) {
    const response = await request(approver, '/loans/search', body);
    assert.equal(response.status, 200);
    return response.json();
  }

  assert.equal((await search({ search: prefix + 'ALUNO' })).total, 13);
  assert.equal((await search({ search: prefix + 'aluno@' })).total, 12);
  for (const cpf of ['19426735806', '194.267.358-06']) {
    const result = await search({ search: cpf });
    assert.equal(result.total, 12);
    assert.ok(result.data.every(loan => loan.borrowerId === student && !('cpf' in loan)));
  }
  const pageTwo = await search({ borrowerId: student, status: 'returned', page: 2 });
  assert.equal(pageTwo.totalPages, 2);
  assert.equal(pageTwo.total, 11);
  assert.equal(pageTwo.data.length, 1);
  assert.equal(pageTwo.data[0].borrowerId, student);
  assert.equal((await search({ borrowerId: admin, status: 'returned' })).total, 0);
  assert.equal((await search({ borrowerId: student, status: 'pending' })).total, 1);
  assert.equal((await search({ search: '19426735807' })).total, 0);
  assert.equal((await request(approver, '/loans/search', {})).status, 400);

  const ownHistoryResponse = await request(student, '/loans?status=history&page=2');
  assert.equal(ownHistoryResponse.status, 200);
  const ownHistory = await ownHistoryResponse.json();
  assert.equal(ownHistory.total, 11);
  assert.equal(ownHistory.totalPages, 2);
  assert.equal(ownHistory.data.length, 1);
  assert.equal(ownHistory.data[0].status, 'returned');
  assert.equal(ownHistory.data[0].borrowerId, student);

  const open = await (await request(student, '/loans?status=open')).json();
  assert.deepEqual(open.data.map(loan => loan.id), [studentLoan.id]);
  assert.equal(open.total, 1);
  assert.equal((await (await request(admin, '/loans?status=history')).json()).total, 0);
  assert.equal((await request(student, '/loans?status=open&page=0')).status, 400);
  assert.equal((await request(approver, '/loans/queue?status=history')).status, 400);

  const history = { borrowerId: student, excludeLoanId: studentLoan.id };
  const historyFirst = await search(history);
  assert.equal(historyFirst.total, 11);
  assert.ok(historyFirst.data.every(loan => loan.borrowerId === student && loan.id !== studentLoan.id));
  assert.equal((await search({ ...history, page: 2 })).data.length, 1);
  assert.equal((await search({ borrowerId: admin, excludeLoanId: adminLoan.id })).total, 0);
  assert.equal((await request(reporter, '/loans/search', history)).status, 403);
  assert.equal((await request(approver, '/loans/search', { status: 'pending', excludeLoanId: studentLoan.id })).status, 400);

});
