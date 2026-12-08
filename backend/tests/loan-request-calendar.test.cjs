const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

test('aplica a janela do campus ao criar pedidos sem interromper o atendimento dos existentes', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET = 'segredo-local-do-calendario';
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-04T10:59:00Z') });
  const { prisma } = require('../src/config/database.ts');
  const { ensureLoanRequestsOpen } = require('../src/services/loan-request-calendar.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const existing = await prisma.loanRequestCalendar.findUnique({ where: { id: 1 } });
  if (existing) {
    await prisma.$disconnect();
    assert.fail('O teste requer um banco descartável sem calendário configurado.');
  }
  const app = require('../src/app.ts').default;
  const prefix = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.loanRequestCalendarEvent.deleteMany({ where: { date: { startsWith: '2027-01-' } } });
    await prisma.loanRequestCalendar.deleteMany({ where: { id: 1 } });
    await prisma.loan.deleteMany({ where: { borrower: { email: { startsWith: prefix } } } });
    await prisma.inventoryItem.deleteMany({ where: { category: { name: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function account(label, permissions) {
    const tag = await prisma.tag.create({ data: {
      name: prefix + label, color: '#123456', description: '', permissions,
    } });
    return prisma.user.create({ data: { name: label, email: prefix + label + '@example.test', password: 'fixture', tagId: tag.id } });
  }
  const operator = await account('Operador', { aprovar_emprestimos: true, pedir_emprestimos: true });
  const student = await account('Aluno', { pedir_emprestimos: true });
  const category = await prisma.category.create({ data: { name: prefix } });
  const item = await prisma.inventoryItem.create({ data: {
    name: prefix, categoryId: category.id, quantity: 3, availableQuantity: 3,
  } });
  const path = '/loans/request-calendar';

  function request(user, path, method = 'GET', body) {
    return fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, body: body && JSON.stringify(body),
      headers: { Cookie: 'token=' + signToken(user.id), 'Content-Type': 'application/json' },
    });
  }

  const defaults = (await (await request(operator, path)).json()).data;
  assert.deepEqual(defaults, { revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440, blockedDates: [] });
  const rules = { revision: 0, weekdays: [1, 2, 3, 4, 5], opening: 480, closing: 1080 };
  const events = path + '/events';
  const week = events + '?from=2027-01-04&to=2027-01-10';
  const holiday = { date: '2027-01-06', type: 'holiday', title: 'Feriado no campus', observation: 'Anotação reservada' };
  assert.equal((await request(student, path)).status, 403);
  assert.equal((await request(student, path, 'PUT', rules)).status, 403);
  assert.equal((await request(operator, path, 'PUT', { ...rules, closing: 480 })).status, 400);
  assert.equal((await request(operator, path, 'PUT', { ...rules, blockedDates: ['2027-02-30'] })).status, 400);
  assert.equal((await request(operator, path, 'PUT', rules)).status, 200);
  assert.equal((await request(operator, path, 'PUT', rules)).status, 409);

  assert.equal((await request(student, week)).status, 403);
  assert.equal((await request(student, events, 'POST', holiday)).status, 403);
  assert.equal((await request(operator, events + '?from=2028-01-01&to=2029-01-01')).status, 400);
  assert.equal((await request(operator, events + '?from=2028-01-01&to=2028-12-31')).status, 200);
  assert.equal((await request(operator, path, 'PUT', { ...rules, revision: 1, blockedDates: [holiday.date] })).status, 409);
  assert.equal((await request(operator, events, 'POST', { ...holiday, opening: 120 })).status, 400);
  const competing = await Promise.all([
    request(operator, events, 'POST', holiday),
    request(operator, events, 'POST', holiday),
  ]);
  assert.deepEqual(competing.map(response => response.status).sort(), [201, 409]);
  const holidayEvent = (await competing.find(response => response.status === 201).json()).data;
  assert.deepEqual((await (await request(operator, path)).json()).data.blockedDates, [holiday.date]);
  for (const title of ['Aviso 1', 'Aviso 2']) {
    assert.equal((await request(operator, events, 'POST', { date: holiday.date, type: 'notice', title })).status, 201);
  }
  const special = { date: '2027-01-05', type: 'special_hours', title: 'Plantão', opening: 600, closing: 840 };
  const specialEvent = (await (await request(operator, events, 'POST', special)).json()).data;
  assert.equal((await request(operator, events, 'POST', { ...special, date: '2027-01-09' })).status, 201);

  const { data: calendar } = await (await request(operator, week)).json();
  assert.equal(calendar.events.filter(event => event.date === holiday.date).length, 3);
  assert.deepEqual(calendar.days.find(day => day.date === holiday.date), {
    date: holiday.date, standard: { opening: 480, closing: 1080 }, effective: null, source: 'holiday',
  });
  assert.deepEqual(calendar.days.find(day => day.date === special.date).effective, { opening: 600, closing: 840 });
  assert.equal(calendar.days.find(day => day.date === '2027-01-09').standard, null);

  for (const instant of ['2027-01-05T12:59:00Z', '2027-01-05T17:00:00Z']) {
    await assert.rejects(ensureLoanRequestsOpen(prisma, new Date(instant)), /10:00 às 14:00/);
  }
  for (const instant of ['2027-01-05T13:00:00Z', '2027-01-05T16:59:00Z', '2027-01-09T13:00:00Z']) {
    await ensureLoanRequestsOpen(prisma, new Date(instant));
  }
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-07T02:59:00Z')), /suspendeu/);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-07T03:00:00Z')), /08:00/);

  const eventUrl = events + '/' + specialEvent.id;
  assert.equal((await request(student, eventUrl, 'PUT', { ...special, revision: 1 })).status, 403);
  assert.equal((await request(student, eventUrl, 'DELETE', { revision: 1 })).status, 403);
  const edited = await request(operator, eventUrl, 'PUT', { ...special, title: 'Plantão alterado', revision: 1 });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).data.revision, 2);
  assert.equal((await request(operator, eventUrl, 'DELETE', { revision: 1 })).status, 409);
  assert.equal((await request(operator, eventUrl, 'DELETE', { revision: 2 })).status, 204);
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-05T11:00:00Z'));

  const dueDate = '2027-01-22T12:00:00.000Z';
  const loanBody = { items: [{ inventoryItemId: item.id, quantity: 1 }], dueDate };
  const stock = async () => (await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).availableQuantity;

  for (const [time, message] of [
    ['2027-01-04T10:59:00Z', /08:00/],
    ['2027-01-04T21:00:00Z', /18:00/],
    ['2027-01-06T11:00:00Z', /suspendeu/],
    ['2027-01-10T11:00:00Z', /dia da semana/],
  ]) {
    t.mock.timers.setTime(Date.parse(time));
    const response = await request(student, '/loans', 'POST', loanBody);
    assert.equal(response.status, 409, time);
    const body = await response.json();
    assert.match(body.message, message);
    assert.doesNotMatch(body.message, /Feriado no campus|Anotação reservada/);
  }
  assert.equal(await stock(), 3);

  t.mock.timers.setTime(Date.parse('2027-01-04T11:00:00Z'));
  const created = await request(student, '/loans', 'POST', loanBody);
  assert.equal(created.status, 201);
  const { data: loan } = await created.json();
  assert.equal(await stock(), 2);

  t.mock.timers.setTime(Date.parse('2027-01-06T11:00:00Z'));
  assert.equal((await request(operator, '/loans', 'POST', { ...loanBody, borrowerEmail: student.email })).status, 409);
  assert.equal((await request(operator, '/loans/' + loan.id + '/status', 'PUT', { status: 'active' })).status, 200);
  assert.equal((await request(operator, '/loans/' + loan.id + '/status', 'PUT', { status: 'returned', returnCondition: 'normal' })).status, 200);
  assert.equal(await stock(), 3);

  const cleared = await request(operator, events + '/' + holidayEvent.id, 'DELETE', { revision: holidayEvent.revision });
  assert.equal(cleared.status, 204);
  assert.equal((await request(student, '/loans', 'POST', loanBody)).status, 201);
});
