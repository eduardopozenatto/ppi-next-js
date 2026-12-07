const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const ExcelJS = require('exceljs');

test('conclui o empréstimo com duas sessões e concilia estoque, avisos e Excel', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-homologacao';
  process.env.CORS_ORIGIN = 'http://localhost:19461';
  const { prisma } = require('../src/config/database.ts');
  const { hashPassword } = require('../src/utils/crypto.ts');
  const app = require('../src/app.ts').default;
  const run = randomUUID();
  const pass = randomUUID();
  const password = await hashPassword(pass);
  const origin = process.env.CORS_ORIGIN;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const studentId = run + '-aluno';
  const operatorId = run + '-laboratorio';
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: studentId } });
    await prisma.inventoryItem.deleteMany({ where: { category: { name: run } } });
    await prisma.category.deleteMany({ where: { name: run } });
    await prisma.user.deleteMany({ where: { id: { in: [studentId, operatorId] } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: run } } });
    await prisma.$disconnect();
  });

  async function account(id, permissions) {
    const tag = await prisma.tag.create({
      data: { name: id, color: '#123456', description: '', permissions },
    });
    const email = id + '@example.test';
    await prisma.user.create({ data: { id, name: id, email, password, tagId: tag.id } });
    const response = await request('/auth/login', {
      method: 'POST', body: { user: email, pass, tipo: 'local' }, status: 200,
    });
    return response.headers.get('set-cookie').split(';', 1)[0];
  }

  async function request(path, { method = 'GET', body, cookie, status = 200 } = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method,
      headers: { Origin: origin, ...(cookie && { Cookie: cookie }),
        ...(body && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    return response;
  }

  const student = await account(studentId, { ver_itens: true, pedir_emprestimos: true });
  const operator = await account(operatorId, {
    manipular_estoque: true, gerenciar_categorias: true, aprovar_emprestimos: true, gerar_relatorios: true,
  });
  await request('/reports/loans', { cookie: student, status: 403 });

  const category = (await (await request('/categories', {
    method: 'POST', body: { name: run }, cookie: operator, status: 201,
  })).json()).data;
  const item = (await (await request('/inventory', {
    method: 'POST', body: { name: run + ' multímetro', categoryId: category.id, quantity: 3 },
    cookie: operator, status: 201,
  })).json()).data;

  const stock = async () => {
    const result = await request('/inventory/management?categoryId=' + category.id, { cookie: operator });
    const [row] = (await result.json()).data;
    return [row.availableQuantity, row.reservedQuantity, row.loanedQuantity, row.quarantinedQuantity];
  };
  assert.deepEqual(await stock(), [3, 0, 0, 0]);

  const due = new Date();
  due.setUTCHours(12, 0, 0, 0);
  due.setUTCDate(due.getUTCDate() + 20);
  while ([0, 6].includes(due.getUTCDay())) due.setUTCDate(due.getUTCDate() + 1);
  const loan = (await (await request('/loans', {
    method: 'POST', cookie: student, status: 201,
    body: { items: [{ inventoryItemId: item.id, quantity: 1 }], dueDate: due.toISOString(), notes: run },
  })).json()).data;
  assert.deepEqual(await stock(), [2, 1, 0, 0]);

  const transition = (status, body, cookie = operator, httpStatus = 200) => request(
    '/loans/' + loan.id + '/status',
    { method: 'PUT', cookie, status: httpStatus, body: { status, ...body } },
  );
  await transition('active', {}, student, 403);
  await transition('active', { labObservation: 'Retirada no laboratório' });
  assert.deepEqual(await stock(), [2, 0, 1, 0]);
  const notices = (await (await request('/notifications', { cookie: student })).json()).data;
  assert.ok(notices.some(notice => notice.type === 'approval'));
  const approved = (await (await request('/loans/' + loan.id, { cookie: student })).json()).data;
  assert.equal(approved.status, 'active');
  assert.equal(approved.labObservation, 'Retirada no laboratório');

  await transition('returned', { returnCondition: 'normal' });
  assert.deepEqual(await stock(), [3, 0, 0, 0]);
  const report = (await (await request('/reports/loans/list?period=7', { cookie: operator })).json()).data;
  assert.ok(report.some(row => row.id === loan.id && row.status === 'returned'));
  const xlsx = new ExcelJS.Workbook();
  const response = await request('/reports/export/loans?period=7', { cookie: operator });
  await xlsx.xlsx.load(await response.arrayBuffer());
  assert.ok(xlsx.getWorksheet('Empréstimos').getColumn(9).values.includes(run));
});
