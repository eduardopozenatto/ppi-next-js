const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('separa danos parciais, registra liberações e preserva empréstimos de itens excluídos', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-quarentena';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const users = [];

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.quarantineRelease.deleteMany({ where: { inventoryItemId: { startsWith: prefix } } });
    await prisma.loan.deleteMany({ where: { borrowerId: { in: users } } });
    await prisma.inventoryItem.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function account(name, permissions) {
    const tag = await prisma.tag.create({ data: {
      name: prefix + name, color: '#000000', description: '', permissions,
    } });
    const user = await prisma.user.create({ data: {
      name, email: prefix + name + '@example.test', password: 'fixture', tagId: tag.id,
    } });
    users.push(user.id);
    return user;
  }
  const student = await account('aluno', { pedir_emprestimos: true });
  const reviewer = await account('analista', { aprovar_emprestimos: true, gerar_relatorios: true });
  const manager = await account('estoque', { manipular_estoque: true });
  const category = await prisma.category.create({ data: { name: prefix } });
  const main = await prisma.inventoryItem.create({ data: {
    id: prefix + '-kit', name: prefix + ' kit', categoryId: category.id, quantity: 3, loanedQuantity: 3,
  } });
  const spare = await prisma.inventoryItem.create({ data: {
    id: prefix + '-cabo', name: prefix + ' cabo', categoryId: category.id, quantity: 1, loanedQuantity: 1,
  } });
  const orphan = await prisma.inventoryItem.create({ data: {
    id: prefix + '-isolado', name: prefix + ' isolado', categoryId: category.id, quantity: 1, quarantinedQuantity: 1,
  } });

  const loan = await prisma.loan.create({
    data: {
      borrowerId: student.id, status: 'active', loanDate: new Date('2023-06-05T12:00:00Z'),
      dueDate: new Date('2023-06-20T12:00:00Z'),
      items: { create: [
        { inventoryItemId: main.id, inventoryItemName: main.name, quantity: 3 },
        { inventoryItemId: spare.id, inventoryItemName: spare.name, quantity: 1 },
      ] },
    }, include: { items: true },
  });
  const line = loan.items.find(item => item.inventoryItemId === main.id);

  function request(user, path, method = 'GET', body) {
    return fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  }
  const balance = async item => {
    const state = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    return [state.availableQuantity, state.loanedQuantity, state.quarantinedQuantity];
  };
  const returned = damagedItems => request(reviewer, '/loans/' + loan.id + '/status', 'PUT', {
    status: 'returned', returnCondition: 'damaged', expectedUpdatedAt: loan.updatedAt.toISOString(), damagedItems,
  });

  assert.equal((await returned()).status, 400);
  assert.equal((await returned([{ loanItemId: 'outra-linha', quantity: 1 }])).status, 400);
  assert.equal((await returned([{ loanItemId: line.id, quantity: 4 }])).status, 400);
  assert.deepEqual(await balance(main), [0, 3, 0]);

  const mainPath = '/inventory/' + main.id;
  assert.equal((await request(student, mainPath, 'DELETE')).status, 403);
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 409);
  await prisma.loan.update({ where: { id: loan.id }, data: { status: 'overdue' } });
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 409);
  await prisma.loan.update({ where: { id: loan.id }, data: { status: 'active', updatedAt: loan.updatedAt } });

  const damage = [{ loanItemId: line.id, quantity: 1 }];
  const results = await Promise.all([returned(damage), returned(damage)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  assert.deepEqual(await balance(main), [2, 0, 1]);
  assert.deepEqual(await balance(spare), [1, 0, 0]);
  assert.equal((await prisma.loanItem.findUniqueOrThrow({ where: { id: line.id } })).damagedQuantity, 1);

  const due = new Date();
  due.setUTCHours(12, 0, 0, 0);
  due.setUTCDate(due.getUTCDate() + 14);
  while ([0, 6].includes(due.getUTCDay())) due.setUTCDate(due.getUTCDate() + 1);
  assert.equal((await request(student, '/loans', 'POST', {
    items: [{ inventoryItemId: main.id, quantity: 3 }], dueDate: due.toISOString(),
  })).status, 400);
  assert.deepEqual(await balance(main), [2, 0, 1]);
  assert.equal((await request(manager, '/inventory/' + main.id, 'PUT', { availableQuantity: 3 })).status, 409);
  assert.equal((await request(manager, '/inventory/' + orphan.id, 'DELETE')).status, 409);
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 409);
  assert.equal((await request(student, '/inventory/management')).status, 403);

  const releasePath = '/inventory/' + main.id + '/quarantine/release';
  const claim = { requestId: randomUUID(), quantity: 1, reason: 'Aprovado na inspeção' };
  const competing = { ...claim, requestId: randomUUID() };
  assert.equal((await request(reviewer, releasePath, 'POST', claim)).status, 403);
  const attempts = await Promise.all([claim, competing].map(body => request(manager, releasePath, 'POST', body)));
  assert.deepEqual(attempts.map(attempt => attempt.status).sort(), [200, 409]);
  const winner = attempts[0].status === 200 ? claim : competing;
  assert.equal((await request(manager, releasePath, 'POST', winner)).status, 200);
  assert.equal((await request(manager, releasePath, 'POST', { ...winner, reason: 'Outro motivo' })).status, 409);
  assert.deepEqual(await balance(main), [3, 0, 0]);
  const history = await prisma.quarantineRelease.findMany({ where: { inventoryItemId: main.id } });
  assert.equal(history.length, 1);
  assert.equal(history[0].releasedById, manager.id);
  assert.equal(history[0].reason, claim.reason);
  assert.equal(history[0].quantity, 1);

  const partial = await prisma.inventoryItem.create({ data: {
    id: prefix + '-parcial', name: prefix + ' parcial', categoryId: category.id,
    quantity: 5, availableQuantity: 3,
  } });
  const edit = data => request(manager, '/inventory/' + partial.id, 'PUT', data);
  const reserve = () => request(student, '/loans', 'POST', {
    items: [{ inventoryItemId: partial.id, quantity: 2 }], dueDate: due.toISOString(),
  });
  assert.equal((await edit({ loanedQuantity: 1 })).status, 409);
  assert.equal((await reserve()).status, 201);
  assert.equal((await request(manager, '/inventory/' + partial.id, 'DELETE')).status, 409);
  assert.equal((await edit({ description: 'Descrição atualizada' })).status, 200);
  assert.equal((await edit({ quantity: 2 })).status, 409);
  assert.equal((await edit({ availableQuantity: 4 })).status, 409);
  assert.equal((await edit({ quantity: 4 })).status, 200);
  assert.deepEqual(await balance(partial), [1, 0, 0]);

  const listed = await request(manager, '/inventory/management?categoryId=' + category.id);
  const listedItem = (await listed.json()).data.find(item => item.id === partial.id);
  assert.equal(listedItem.reservedQuantity, 2);
  assert.ok(listedItem.updatedAt);
  const pending = await prisma.loan.findFirstOrThrow({
    where: { items: { some: { inventoryItemId: partial.id } } },
  });
  assert.equal((await request(reviewer, '/loans/' + pending.id + '/status', 'PUT', { status: 'active' })).status, 200);
  const active = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: partial.id } });
  const [returnResponse, editResponse] = await Promise.all([
    request(reviewer, '/loans/' + pending.id + '/status', 'PUT', {
      status: 'returned', returnCondition: 'normal',
    }),
    edit({ quantity: 6, availableQuantity: 1, expectedUpdatedAt: active.updatedAt.toISOString() }),
  ]);
  assert.equal(returnResponse.status, 200);
  assert.ok([200, 409].includes(editResponse.status));
  assert.deepEqual(await balance(partial), [3, 0, 0]);

  const cancelledResponse = await request(student, '/loans', 'POST', {
    items: [{ inventoryItemId: main.id, quantity: 1 }], dueDate: due.toISOString(),
  });
  assert.equal(cancelledResponse.status, 201);
  const cancelled = (await cancelledResponse.json()).data;
  assert.equal((await request(reviewer, '/loans/' + cancelled.id + '/status', 'PUT', { status: 'in_review' })).status, 200);
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 409);
  assert.equal((await request(student, '/loans/' + cancelled.id + '/cancel', 'POST')).status, 200);
  assert.equal((await request(manager, mainPath, 'PUT', { name: main.name + ' renomeado' })).status, 200);
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 200);
  assert.equal((await request(manager, mainPath, 'DELETE')).status, 404);
  assert.equal((await request(student, mainPath)).status, 404);

  for (const [user, path] of [[student, '/loans/' + loan.id], [reviewer, '/loans/queue/' + loan.id]]) {
    const response = await request(user, path);
    assert.equal(response.status, 200);
    const { items } = (await response.json()).data;
    assert.deepEqual(items.find(item => item.id === line.id), {
      id: line.id, inventoryItemId: null, inventoryItemName: main.name, quantity: 3, damagedQuantity: 1,
    });
    assert.ok(items.some(item => item.inventoryItemId === spare.id));
  }

  const report = await request(reviewer, '/reports/loans/list?period=all');
  assert.equal(report.status, 200);
  assert.ok((await report.json()).data.find(entry => entry.id === loan.id).items.some(item => item.id === line.id && item.inventoryItemName === main.name));
  const cancelledDetails = (await (await request(student, '/loans/' + cancelled.id)).json()).data;
  assert.equal(cancelledDetails.status, 'cancelled');
  assert.equal(cancelledDetails.items[0].inventoryItemId, null);
  assert.equal(cancelledDetails.items[0].inventoryItemName, main.name);
  assert.equal(await prisma.quarantineRelease.count({ where: { inventoryItemId: main.id } }), 1);

  const replacement = await prisma.inventoryItem.create({ data: {
    id: prefix + '-novo', name: main.name, categoryId: category.id, quantity: 1, availableQuantity: 1,
  } });
  assert.equal((await prisma.loanItem.findUniqueOrThrow({ where: { id: line.id } })).inventoryItemId, null);

  const [newRequest, deletion] = await Promise.all([
    request(student, '/loans', 'POST', {
      items: [{ inventoryItemId: replacement.id, quantity: 1 }], dueDate: due.toISOString(),
    }),
    request(manager, '/inventory/' + replacement.id, 'DELETE'),
  ]);
  if (newRequest.status === 201) {
    assert.equal(deletion.status, 409);
    const newLoan = (await newRequest.json()).data;
    assert.equal((await prisma.loanItem.findFirstOrThrow({ where: { loanId: newLoan.id } })).inventoryItemId, replacement.id);
  } else {
    assert.ok([400, 409].includes(newRequest.status));
    assert.equal(deletion.status, 200);
  }

});
