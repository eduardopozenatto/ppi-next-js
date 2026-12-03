const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const ExcelJS = require('exceljs');

test('calcula dias civis no fuso do campus e inclui hoje nos atalhos', () => {
  const { reportLoanPeriod } = require('../src/schemas/report-period.ts');
  const week = reportLoanPeriod({ period: '7' }, new Date('2026-12-04T02:30:00Z'));
  assert.deepEqual(week.range, { startDate: '2026-11-27', endDate: '2026-12-03' });
  assert.equal(week.where.createdAt.gte.toISOString(), '2026-11-27T03:00:00.000Z');
  assert.equal(week.where.createdAt.lt.toISOString(), '2026-12-04T03:00:00.000Z');

  const daylightSaving = reportLoanPeriod({ period: 'custom', startDate: '2018-11-04', endDate: '2018-11-04' });
  assert.equal(daylightSaving.where.createdAt.gte.toISOString(), '2018-11-04T03:00:00.000Z');
  assert.equal(daylightSaving.where.createdAt.lt.toISOString(), '2018-11-05T02:00:00.000Z');
});

test('alinha resumo, tabela paginada e planilha pelo mesmo recorte de criação', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-apenas-para-testes-de-relatorio';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  const tag = await prisma.tag.create({ data: {
    name: prefix, color: '#000000', description: '', permissions: { gerar_relatorios: true },
  } });
  const reporter = await prisma.user.create({
    data: { name: 'Relator', email: prefix + 'relator@example.test', password: 'fixture', tagId: tag.id },
  });
  const borrower = await prisma.user.create({
    data: { name: 'Aluno', email: prefix + 'aluno@example.test', password: 'fixture' },
  });
  const rows = [
    ['anterior', '2022-02-03T02:59:59.999Z', 'pending'],
    ['primeiro', '2022-02-03T03:00:00Z', 'pending'],
    ['empate-a', '2022-02-04T01:30:00Z', 'active'],
    ['empate-b', '2022-02-04T01:30:00Z', 'overdue'],
    ['ultimo', '2022-02-04T02:59:59.999Z', 'returned'],
    ['posterior', '2022-02-04T03:00:00Z', 'cancelled'],
  ];
  await prisma.loan.createMany({ data: rows.map(([label, createdAt, status]) => ({
    id: prefix + label, borrowerId: borrower.id, createdAt: new Date(createdAt),
    loanDate: new Date('2021-01-10T12:00:00Z'), dueDate: new Date('2022-02-10T12:00:00Z'),
    notes: label, status,
  })) });

  function request(path, params, user = reporter) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/reports${path}?${new URLSearchParams(params)}`, {
      headers: { Cookie: 'token=' + signToken(user.id) },
    });
  }
  async function report(path, params) {
    const response = await request(path, params);
    assert.equal(response.status, 200);
    return response.json();
  }
  const period = { period: 'custom', startDate: '2022-02-03', endDate: '2022-02-03' };
  const summary = await report('/loans', period);
  assert.deepEqual(summary.data.range, { startDate: period.startDate, endDate: period.endDate });
  assert.deepEqual(summary.data.summary, {
    totalLoans: 4, activeLoans: 1, overdueLoans: 1, returnedLoans: 1, pendingLoans: 1,
  });
  const firstPage = await report('/loans/list', { ...period, limit: 2, page: 1 });
  const secondPage = await report('/loans/list', { ...period, limit: 2, page: 2 });
  const allRows = [...firstPage.data, ...secondPage.data].map(loan => loan.notes);
  assert.deepEqual(allRows, ['ultimo', 'empate-b', 'empate-a', 'primeiro']);
  assert.equal(firstPage.total, summary.data.summary.totalLoans);
  assert.equal(secondPage.totalPages, 2);

  const response = await request('/export/loans', { ...period, limit: 2, page: 2 });
  assert.equal(response.status, 200);
  const xlsx = new ExcelJS.Workbook();
  await xlsx.xlsx.load(await response.arrayBuffer());
  const items = xlsx.getWorksheet('Empréstimos');
  assert.equal(items.actualRowCount, 5);
  assert.deepEqual(items.getColumn(9).values.slice(2), allRows);
  assert.equal(items.getCell('E2').value, '03/02/2022');
  assert.equal(xlsx.getWorksheet('Período').getCell('B3').value, '03/02/2022');

  const empty = await report('/loans/list', { ...period, startDate: '2022-02-15', endDate: '2022-02-15' });
  assert.deepEqual([empty.total, empty.data], [0, []]);
  const year = await request('/loans', { ...period, startDate: '2020-01-01', endDate: '2020-12-31' });
  assert.equal(year.status, 200);
  for (const path of ['/loans', '/loans/list', '/export/loans']) {
    assert.equal((await request(path, period, borrower)).status, 403);
    assert.equal((await request(path, { ...period, startDate: '2022-02-30' })).status, 400);
    assert.equal((await request(path, { ...period, startDate: '2022-02-04' })).status, 400);
    assert.equal((await request(path, { ...period, startDate: '2020-01-01', endDate: '2021-01-01' })).status, 400);
  }
  assert.equal((await request('/loans/list', { ...period, limit: 0 })).status, 400);
});
