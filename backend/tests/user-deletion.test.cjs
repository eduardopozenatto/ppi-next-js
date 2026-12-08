const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('exclui contas inativas com histórico encerrado e preserva empréstimos e estoque', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tag = await prisma.tag.create({
    data: { name: prefix, color: '#000000', description: '',
      permissions: { gerenciar_usuarios: true, gerenciar_roles: true, aprovar_emprestimos: true } },
  });
  const createUser = (name, tagId) => prisma.user.create({
    data: { name, email: prefix + '-' + name + '@example.test', password: 'fixture', tagId },
  });
  const admin = await createUser('Operador', tag.id);
  const student = await createUser('Aluno');
  const unlinked = await createUser('Semvinculo');
  const concurrent = await createUser('Concorrente');
  const closed = await createUser('Historico');
  await prisma.user.update({ where: { id: closed.id }, data: {
    phone: '54999999999', matricula: prefix, emailVerifiedAt: new Date(), phoneVerifiedAt: new Date(),
    sigaaIdentity: { create: { cpf: '10499827021' } },
  } });
  await prisma.emailVerification.create({ data: { userId: closed.id, email: closed.email,
    digest: 'fixture', issuedAt: new Date(), expiresAt: new Date(), attempts: 1 } });
  const category = await prisma.category.create({ data: { name: prefix } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    const ids = [student.id, admin.id, unlinked.id, concurrent.id, closed.id];
    await prisma.loan.deleteMany({ where: { borrowerId: { in: ids } } });
    await prisma.inventoryItem.deleteMany({ where: { categoryId: category.id } });
    await prisma.category.delete({ where: { id: category.id } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.tag.delete({ where: { id: tag.id } });
    await prisma.$disconnect();
  });

  const request = (path, method, body, user = admin) => fetch(
    `http://127.0.0.1:${server.address().port}/api${path}`,
    { method, headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) },
  );
  const remove = user => request('/users/' + user.id, 'DELETE');
  assert.equal((await remove(admin)).status, 400);
  assert.equal((await remove(unlinked)).status, 200);
  assert.equal((await remove(unlinked)).status, 404);

  const dueDate = new Date(Date.now() + 14 * 86_400_000);
  const loanData = (borrowerId, status) => ({ borrowerId, status, loanDate: new Date(), dueDate });
  for (const status of ['pending', 'in_review', 'active', 'overdue']) {
    const item = await prisma.inventoryItem.create({
      data: { name: randomUUID(), categoryId: category.id, quantity: 1,
        availableQuantity: status === 'returned' ? 1 : 0,
        loanedQuantity: ['active', 'overdue'].includes(status) ? 1 : 0 },
    });
    const loan = await prisma.loan.create({ data: {
      ...loanData(student.id, status),
      items: { create: { inventoryItemId: item.id, inventoryItemName: item.name, quantity: 1 } },
    } });
    assert.equal((await remove(student)).status, 409);
    assert.deepEqual(await prisma.inventoryItem.findUnique({ where: { id: item.id } }), item);
    assert.equal(await prisma.loanItem.count({ where: { loanId: loan.id } }), 1);

    if (status === 'active') {
      assert.equal((await request('/users/' + student.id, 'PUT', { isActive: false })).status, 200);
      assert.equal((await request('/auth/me', 'GET', undefined, student)).status, 401);
      assert.equal((await request('/loans/' + loan.id + '/status', 'PUT', {
        status: 'returned', returnCondition: 'normal',
      })).status, 200);
      const updated = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.deepEqual([updated.availableQuantity, updated.loanedQuantity], [1, 0]);
    }
    await prisma.loan.delete({ where: { id: loan.id } });
  }

  const history = await prisma.loan.create({ data: loanData(closed.id, 'returned') });
  await prisma.loan.create({ data: loanData(closed.id, 'cancelled') });
  assert.equal((await remove(closed)).status, 409);
  assert.equal((await request('/users/' + closed.id, 'PUT', { isActive: false })).status, 200);
  assert.equal((await remove(closed)).status, 200);
  assert.equal((await remove(closed)).status, 404);
  assert.equal((await request('/users/' + closed.id, 'GET')).status, 404);
  assert.equal((await request('/users/' + closed.id, 'PUT', { isActive: true })).status, 404);
  assert.equal((await request('/users/' + closed.id + '/permissions/' + tag.id, 'PUT', { customOverrides: {} })).status, 404);
  const search = await request('/users/search', 'POST', { search: 'Conta excluída' });
  assert.equal((await search.json()).total, 0);
  assert.equal((await request('/auth/me', 'GET', undefined, closed)).status, 401);
  assert.equal(await prisma.user.count({ where: { email: closed.email } }), 0);
  assert.equal(await prisma.sigaaIdentity.count({ where: { userId: closed.id } }), 0);
  assert.equal(await prisma.emailVerification.count({ where: { userId: closed.id } }), 0);
  const retained = await prisma.loan.findUniqueOrThrow({ where: { id: history.id }, include: { borrower: true } });
  assert.equal(retained.status, 'returned');
  assert.equal(retained.borrower.name, 'Conta excluída');
  assert.equal(retained.borrower.phone, null);
  assert.equal(retained.borrower.matricula, null);

  const [deleted, created] = await Promise.allSettled([
    remove(concurrent),
    prisma.loan.create({ data: loanData(concurrent.id, 'pending') }),
  ]);
  assert.equal(deleted.status, 'fulfilled');
  if (created.status === 'fulfilled') {
    assert.equal(deleted.value.status, 409);
    assert.ok(await prisma.loan.findUnique({ where: { id: created.value.id } }));
  } else {
    assert.equal(created.reason.code, 'P2003');
    assert.equal(deleted.value.status, 200);
  }
});
