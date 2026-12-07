const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('agrega solicitações e devoluções pelas suas próprias datas no fuso do campus', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-para-testes-de-atividade';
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
    await prisma.tag.deleteMany({ where: { name: prefix } });
    await prisma.$disconnect();
  });

  const tag = await prisma.tag.create({ data: {
    name: prefix, color: '#000000', description: '', permissions: { gerar_relatorios: true },
  } });
  const reporter = await prisma.user.create({ data: {
    name: 'Relator', email: prefix + '-relator@example.test', password: 'fixture', tagId: tag.id,
  } });
  const borrower = await prisma.user.create({ data: {
    name: 'Aluno', email: prefix + '-aluno@example.test', password: 'fixture',
  } });
  const fixtures = [
    ['legado', '2019-03-10T12:00:00Z', '2021-11-08T02:59:59.999Z', 'returned'],
    ['retorno-anterior', '2021-10-20T12:00:00Z', '2021-11-06T02:59:59.999Z', 'returned'],
    ['inicio', '2021-11-06T03:00:00Z', '2021-11-09T03:00:00Z', 'returned'],
    ['sem-data', '2021-11-07T02:59:59.999Z', null, 'returned'],
    ['fim', '2021-11-09T02:59:59.999Z', null, 'pending'],
    ['fora', '2021-11-09T03:00:00Z', null, 'cancelled'],
  ];
  await prisma.loan.createMany({ data: fixtures.map(([label, createdAt, returnedDate, status]) => ({
    id: prefix + label, borrowerId: borrower.id, createdAt: new Date(createdAt),
    returnedDate: returnedDate ? new Date(returnedDate) : null, status,
    loanDate: new Date('2020-01-10T12:00:00Z'), dueDate: new Date('2021-11-18T12:00:00Z'),
  })) });

  function request(params, user = reporter) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/reports/loans/activity?${new URLSearchParams(params)}`, {
      headers: { Cookie: 'token=' + signToken(user.id) },
    });
  }
  async function activity(params) {
    const response = await request(params);
    assert.equal(response.status, 200);
    return (await response.json()).data;
  }

  const days = await activity({ period: 'custom', startDate: '2021-11-06', endDate: '2021-11-08' });
  assert.equal(days.granularity, 'day');
  assert.deepEqual(days.buckets, [
    { startDate: '2021-11-06', endDate: '2021-11-06', label: '06/11', requests: 2, returns: 0 },
    { startDate: '2021-11-07', endDate: '2021-11-07', label: '07/11', requests: 0, returns: 1 },
    { startDate: '2021-11-08', endDate: '2021-11-08', label: '08/11', requests: 1, returns: 0 },
  ]);
  assert.deepEqual(days.totals, { requests: 3, returns: 1 });
  assert.ok(days.undatedReturns >= 1);

  const weeks = await activity({ period: 'custom', startDate: '2021-10-01', endDate: '2021-11-08' });
  assert.equal(weeks.granularity, 'week');
  assert.deepEqual(weeks.buckets[0], {
    startDate: '2021-10-01', endDate: '2021-10-03', label: '01/10', requests: 0, returns: 0,
  });
  assert.equal(weeks.buckets.at(-1).endDate, '2021-11-08');
  assert.deepEqual(weeks.totals, { requests: 4, returns: 2 });

  const months = await activity({ period: 'custom', startDate: '2021-01-15', endDate: '2021-11-06' });
  assert.equal(months.granularity, 'month');
  assert.equal(months.buckets[0].startDate, '2021-01-15');
  assert.deepEqual(months.buckets.at(-1), {
    startDate: '2021-11-01', endDate: '2021-11-06', label: '11/2021', requests: 2, returns: 1,
  });
  assert.deepEqual(months.totals, { requests: 3, returns: 1 });

  const historical = await activity({ period: 'all' });
  assert.equal(historical.granularity, 'month');
  assert.ok(historical.buckets.length > 12);
  assert.equal(historical.buckets.find(bucket => bucket.startDate.startsWith('2019-03')).requests, 1);

  const empty = await activity({ period: 'custom', startDate: '2021-12-14', endDate: '2021-12-15' });
  assert.deepEqual(empty.totals, { requests: 0, returns: 0 });
  assert.equal(empty.buckets.length, 2);
  assert.equal((await request({ period: 'all' }, borrower)).status, 403);
  assert.equal((await request({ period: 'custom', startDate: '2021-02-30', endDate: '2021-03-01' })).status, 400);

  const peakDay = { period: 'custom', startDate: '2021-11-07', endDate: '2021-11-07', event: 'returns' };
  const base = `http://127.0.0.1:${server.address().port}/api/reports`;
  const headers = { Cookie: 'token=' + signToken(reporter.id) };
  const detail = await (await fetch(`${base}/loans/list?${new URLSearchParams(peakDay)}`, { headers })).json();
  assert.equal(detail.total, days.buckets[1].returns);
  assert.equal(detail.data[0].id, prefix + 'legado');
  const workbook = new (require('exceljs').Workbook)();
  const file = await fetch(`${base}/export/loans?${new URLSearchParams(peakDay)}`, { headers });
  assert.equal(file.status, 200);
  await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()));
  assert.equal(workbook.getWorksheet('Empréstimos').getCell('E2').value, '10/03/2019');
  assert.equal(workbook.getWorksheet('Empréstimos').getCell('G2').value, '07/11/2021');
  assert.equal(workbook.getWorksheet('Período').getCell('B1').value, 'Data efetiva da devolução');

});
