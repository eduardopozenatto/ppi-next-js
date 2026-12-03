const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('calcula dias civis, congela a estimativa e protege a consulta por permissão', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-somente-para-o-teste';
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const { tagPermissionsSchema } = require('../src/schemas/tag.schema.ts');
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const tag = await prisma.tag.create({ data: {
    name: prefix, color: '#000000', description: 'Teste de permissões',
    permissions: { consultar_atrasos: true },
  } });
  const [approver, student] = await Promise.all([
    prisma.user.create({ data: { name: 'Operador', email: prefix + '-op@example.test', password: 'fixture', tagId: tag.id } }),
    prisma.user.create({ data: { name: prefix, email: prefix + '@example.test', password: 'fixture' } }),
  ]);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: student.id } });
    await prisma.user.deleteMany({ where: { id: { in: [student.id, approver.id] } } });
    await prisma.tag.delete({ where: { id: tag.id } });
    await prisma.$disconnect();
  });

  const [{ today }] = await prisma.$queryRaw`SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date::text AS today`;
  const day = offset => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86_400_000);
  const create = (status, dueDate, returnedDate) => prisma.loan.create({
    data: { borrowerId: student.id, status, loanDate: day(-30), dueDate, returnedDate },
  });
  const due = new Date('2026-11-27T00:00:00Z');
  const weekend = await create('returned', due, new Date('2026-11-29T15:00:00Z'));
  const oneDay = await create('returned', due, new Date('2026-12-01T02:59:59Z'));
  const twoDays = await create('returned', due, new Date('2026-12-01T03:00:00Z'));
  const dueToday = await create('active', day(0));
  const open = await create('active', day(-15));
  await create('returned', day(-30));
  await create('cancelled', day(-30));
  await create('pending', day(-30));
  await create('in_review', day(-30));

  let mostRecentWeekday = -1;
  while ([0, 6].includes(day(mostRecentWeekday + 1).getUTCDay())) mostRecentWeekday -= 1;
  const olderOpenDays = Array.from({ length: 15 }, (_, i) => day(i - 14).getUTCDay())
    .filter(weekday => weekday >= 1 && weekday <= 5).length;
  const expectedTotal = (olderOpenDays + 9 + 3) * 100;
  for (let i = 0; i < 9; i++) await create('overdue', day(mostRecentWeekday));

  const post = (user, filters = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/loans/late-fees/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(user.id) },
    body: JSON.stringify({ search: prefix, ...filters }),
  });

  assert.equal((await post(student)).status, 403);
  assert.equal((await post(approver, { page: 0 })).status, 400);
  const first = await (await post(approver)).json();
  assert.equal(first.total, 12);
  assert.equal(first.totalPages, 2);
  assert.equal(first.totalEstimatedCents, expectedTotal);
  assert.equal(first.data.find(row => row.id === open.id).estimatedCents, olderOpenDays * 100);
  assert.ok(first.data.every(row => row.borrowerTotalCents === expectedTotal));
  const second = await (await post(approver, { page: 2 })).json();
  assert.equal(second.data.length, 2);
  assert.equal(second.totalEstimatedCents, expectedTotal);
  assert.ok(second.data.every(row => row.borrowerTotalCents === expectedTotal));

  const closed = await (await post(approver, { state: 'returned' })).json();
  assert.equal(closed.total, 2);
  assert.equal(closed.data.find(row => row.id === oneDay.id).lateDays, 1);
  assert.equal(closed.data.find(row => row.id === oneDay.id).returnedDay, '2026-11-30');
  assert.equal(closed.data.find(row => row.id === twoDays.id).lateDays, 2);
  assert.ok(closed.data.every(row => row.borrowerTotalCents === 300));
  const outstanding = await (await post(approver, { state: 'open' })).json();
  assert.equal(outstanding.total, 10);
  assert.ok(outstanding.data.every(row => row.id !== dueToday.id));
  assert.ok(closed.data.every(row => row.id !== weekend.id));
  assert.equal((await (await post(approver, { search: prefix + '%' })).json()).total, 0);

  const overrides = tagPermissionsSchema.partial();
  assert.deepEqual(overrides.parse({ consultar_atrasos: false }), { consultar_atrasos: false });
  await prisma.userPermissionOverride.create({ data: {
    userId: approver.id, tagId: tag.id, customOverrides: { consultar_atrasos: false },
  } });
  assert.equal((await post(approver)).status, 403);
  await prisma.tag.update({ where: { id: tag.id }, data: { permissions: {} } });
  await prisma.userPermissionOverride.updateMany({
    where: { userId: approver.id }, data: { customOverrides: { consultar_atrasos: true } },
  });
  assert.equal((await post(approver)).status, 200);
});
