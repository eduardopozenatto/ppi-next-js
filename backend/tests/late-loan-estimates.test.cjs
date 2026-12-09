const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('estima atrasos por equipamento distinto, preserva os totais entre páginas e protege a consulta', {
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
  const category = await prisma.category.create({ data: { name: prefix } });
  const equipment = await prisma.inventoryItem.create({ data: { name: prefix + ' projetor', categoryId: category.id } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loan.deleteMany({ where: { borrowerId: student.id } });
    await prisma.user.deleteMany({ where: { id: { in: [student.id, approver.id] } } });
    await prisma.inventoryItem.deleteMany({ where: { categoryId: category.id } });
    await prisma.category.delete({ where: { id: category.id } });
    await prisma.tag.delete({ where: { id: tag.id } });
    await prisma.$disconnect();
  });

  const [{ today }] = await prisma.$queryRaw`SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date::text AS today`;
  const day = offset => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86_400_000);
  const create = (status, dueDate, returnedDate, quantities = [1]) => prisma.loan.create({
    data: {
      borrowerId: student.id, status, loanDate: day(-30), dueDate, returnedDate,
      // O nome histórico permite identificar itens que saíram do estoque.
      items: { create: quantities.map((quantity, index) => ({ inventoryItemName: 'Equipamento ' + index, quantity })) },
    },
  });
  const due = new Date('2026-11-27T00:00:00Z');
  const weekend = await create('returned', due, new Date('2026-11-29T15:00:00Z'));
  const oneDay = await create('returned', due, new Date('2026-12-01T02:59:59Z'), [4]);
  const twoDays = await create('returned', due, new Date('2026-12-01T03:00:00Z'), [3, 1]);
  const dueToday = await create('active', day(0));
  const open = await create('active', day(-15), undefined, []);
  await prisma.loanItem.createMany({ data: [
    { loanId: open.id, inventoryItemId: equipment.id, inventoryItemName: 'Projetor', quantity: 2 },
    { loanId: open.id, inventoryItemId: equipment.id, inventoryItemName: 'Projetor renomeado', quantity: 3 },
    { loanId: open.id, inventoryItemName: 'Cabo removido', quantity: 1 },
    { loanId: open.id, inventoryItemName: ' CABO REMOVIDO ', quantity: 4 },
    { loanId: open.id, inventoryItemName: 'Sem quantidade', quantity: 0 },
  ] });
  const withoutItems = await create('active', day(-15), undefined, []);
  await create('returned', day(-30));
  await create('cancelled', day(-30));
  await create('pending', day(-30));
  await create('in_review', day(-30));

  let mostRecentWeekday = -1;
  while ([0, 6].includes(day(mostRecentWeekday + 1).getUTCDay())) mostRecentWeekday -= 1;
  const olderOpenDays = Array.from({ length: 15 }, (_, i) => day(i - 14).getUTCDay())
    .filter(weekday => weekday >= 1 && weekday <= 5).length;
  const expectedTotal = (olderOpenDays * 2 + 9 + 1 + 4) * 100;
  for (let i = 0; i < 9; i++) await create('overdue', day(mostRecentWeekday));

  const post = (user, filters = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/loans/late-fees/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'token=' + signToken(user.id) },
    body: JSON.stringify({ search: prefix, ...filters }),
  });

  assert.equal((await post(student)).status, 403);
  assert.equal((await post(approver, { page: 0 })).status, 400);
  const first = await (await post(approver)).json();
  assert.equal(first.total, 13);
  assert.equal(first.totalPages, 2);
  assert.equal(first.totalEstimatedCents, expectedTotal);
  assert.equal(first.data.find(row => row.id === open.id).estimatedCents, olderOpenDays * 200);
  assert.equal(first.data.find(row => row.id === open.id).equipmentCount, 2);
  assert.equal(first.data.find(row => row.id === withoutItems.id).equipmentCount, 0);
  assert.equal(first.data.find(row => row.id === withoutItems.id).estimatedCents, 0);
  assert.ok(first.data.every(row => row.borrowerTotalCents === expectedTotal));
  const second = await (await post(approver, { page: 2 })).json();
  assert.equal(second.data.length, 3);
  assert.equal(second.totalEstimatedCents, expectedTotal);
  assert.ok(second.data.every(row => row.borrowerTotalCents === expectedTotal));

  const closed = await (await post(approver, { state: 'returned' })).json();
  assert.equal(closed.total, 2);
  assert.equal(closed.data.find(row => row.id === oneDay.id).lateDays, 1);
  assert.equal(closed.data.find(row => row.id === oneDay.id).returnedDay, '2026-11-30');
  assert.equal(closed.data.find(row => row.id === twoDays.id).lateDays, 2);
  assert.ok(closed.data.every(row => row.borrowerTotalCents === 500));
  assert.equal(closed.data.find(row => row.id === oneDay.id).equipmentCount, 1);
  assert.equal(closed.data.find(row => row.id === twoDays.id).equipmentCount, 2);
  assert.equal(closed.data.find(row => row.id === oneDay.id).estimatedCents, 100);
  assert.equal(closed.data.find(row => row.id === twoDays.id).estimatedCents, 400);
  const outstanding = await (await post(approver, { state: 'open' })).json();
  assert.equal(outstanding.total, 11);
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
