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
    await prisma.loanRequestCalendarEvent.deleteMany({ where: { OR: [{ date: { startsWith: '2027-01-' } }, { date: '2027-02-01' }, { title: { startsWith: prefix } }] } });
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
  const operator = await account('Calendário', { gerenciar_calendario: true });
  const approver = await account('Aprovações', { aprovar_emprestimos: true, gerenciar_calendario: false, pedir_emprestimos: true });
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

  const published = '/loans/calendar?from=2027-01-04&to=2027-01-10';
  const anonymous = await fetch('http://127.0.0.1:' + server.address().port + '/api' + published);
  assert.equal(anonymous.status, 401);
  const emptyCalendar = await request(student, published);
  assert.equal(emptyCalendar.status, 200);
  assert.equal(emptyCalendar.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await emptyCalendar.json()).data.days[0], {
    date: '2027-01-04', effective: null, effectiveWindows: [], source: 'unpublished',
  });
  assert.equal((await request(student, '/loans/calendar?from=2027-01-01&to=2028-01-02')).status, 400);

  const defaults = (await (await request(operator, path)).json()).data;
  assert.deepEqual(defaults, {
    revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440, blockedDates: [],
    weeklyWindows: Array.from({ length: 7 }, () => [{ opening: 0, closing: 1440 }]),
  });
  const rules = { revision: 0, weekdays: [1, 2, 3, 4, 5], opening: 480, closing: 1080 };
  const events = path + '/events';
  const week = events + '?from=2027-01-04&to=2027-01-10';
  const holiday = { date: '2027-01-06', type: 'holiday', title: 'Feriado no campus', observation: 'Anotação reservada' };
  assert.equal((await request(student, path)).status, 403);
  assert.equal((await request(approver, path)).status, 403);
  assert.equal((await request(approver, path, 'PUT', rules)).status, 403);
  assert.equal((await request(operator, '/loans/queue')).status, 403);
  assert.equal((await request(operator, '/loans/queue/returns')).status, 403);
  assert.equal((await request(approver, '/loans/queue')).status, 200);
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
  const publishedNotice = { date: holiday.date, type: 'notice', title: 'Título restrito', observation: 'Nota privada', publicTitle: 'Atividade no campus' };
  const noticeResponse = await request(operator, events, 'POST', publishedNotice);
  assert.equal(noticeResponse.status, 201);
  const publicNotice = (await noticeResponse.json()).data;
  const bulk = events + '/bulk';
  const recess = { type: 'closure', title: 'Recesso', dates: ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-01'] };
  assert.equal((await request(student, bulk, 'POST', recess)).status, 403);
  assert.equal((await request(approver, bulk, 'POST', recess)).status, 403);
  assert.equal((await request(operator, bulk, 'POST', { ...recess, dates: ['2027-02-30'] })).status, 400);
  assert.equal((await request(operator, bulk, 'POST', { ...recess, dates: [holiday.date, '2027-01-28'] })).status, 409);
  assert.equal(await prisma.loanRequestCalendarEvent.count({ where: { date: '2027-01-28' } }), 0);
  const batches = await Promise.all([request(operator, bulk, 'POST', recess), request(operator, bulk, 'POST', recess)]);
  assert.deepEqual(batches.map(response => response.status).sort(), [201, 409]);
  assert.equal((await batches.find(response => response.status === 201).json()).data.count, 3);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-02-01T15:00:00Z')), /suspendeu/);

  const hours = { type: 'special_hours', title: 'Plantão em lote', opening: 600, closing: 840, dates: ['2027-01-12', '2027-01-14'] };
  assert.equal((await request(operator, bulk, 'POST', { ...hours, closing: 500 })).status, 400);
  assert.equal((await request(operator, bulk, 'POST', hours)).status, 201);
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-14T13:00:00Z'));
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-14T12:59:00Z')), /10:00 às 14:00/);
  const publicBatch = await request(student, '/loans/calendar?from=2027-01-31&to=2027-02-01');
  assert.equal((await publicBatch.json()).data.days.every(day => day.source === 'closure' && day.effective === null), true);

  const special = { date: '2027-01-05', type: 'special_hours', title: 'Plantão', opening: 600, closing: 840 };
  const specialEvent = (await (await request(operator, events, 'POST', special)).json()).data;
  assert.equal((await request(operator, events, 'POST', { ...special, date: '2027-01-09' })).status, 201);

  const { data: calendar } = await (await request(operator, week)).json();
  assert.equal(calendar.events.filter(event => event.date === holiday.date).length, 4);
  const publicCalendar = (await (await request(student, published)).json()).data;
  assert.deepEqual(publicCalendar.events.filter(event => event.date === holiday.date), [
    { id: holidayEvent.id, date: holiday.date, type: 'holiday', title: 'Feriado' },
    { id: publicNotice.id, date: holiday.date, type: 'notice', title: 'Atividade no campus' },
  ]);
  assert.deepEqual(publicCalendar.days.find(day => day.date === special.date), {
    date: special.date, effective: { opening: 600, closing: 840 }, effectiveWindows: [{ opening: 600, closing: 840 }], source: 'special_hours',
  });
  assert.deepEqual(publicCalendar.days.find(day => day.date === '2027-01-10'), {
    date: '2027-01-10', effective: null, effectiveWindows: [], source: 'weekly',
  });
  assert.doesNotMatch(JSON.stringify(publicCalendar), /Título restrito|Nota privada|Anotação reservada|Feriado no campus|observation|revision/);
  assert.equal((await request(operator, events + '/' + publicNotice.id, 'PUT', {
    ...publishedNotice, revision: publicNotice.revision, publicTitle: '',
  })).status, 200);
  const afterRemoval = (await (await request(student, published)).json()).data;
  assert.equal(afterRemoval.events.some(event => event.id === publicNotice.id), false);
  assert.deepEqual(calendar.days.find(day => day.date === holiday.date), {
    date: holiday.date, standard: { opening: 480, closing: 1080 }, effective: null,
    standardWindows: [{ opening: 480, closing: 1080 }], effectiveWindows: [], source: 'holiday',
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
  for (const dueDate of ['2027-01-23T12:00:00Z', '2027-01-24T12:00:00Z', '2027-01-25T00:00:00Z']) {
    const invalid = await request(student, '/loans', 'POST', { ...loanBody, dueDate });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).errors.dueDate[0], /segunda a sexta-feira/);
  }
  assert.equal(await stock(), 3);
  const created = await request(student, '/loans', 'POST', { ...loanBody, dueDate: '2027-01-23T00:00:00Z' });
  assert.equal(created.status, 201);
  const { data: loan } = await created.json();
  assert.equal(loan.dueDate, dueDate);
  assert.equal(await stock(), 2);

  t.mock.timers.setTime(Date.parse('2027-01-06T11:00:00Z'));
  assert.equal((await request(approver, '/loans', 'POST', { ...loanBody, borrowerEmail: student.email })).status, 409);
  assert.equal((await request(operator, '/loans/' + loan.id + '/status', 'PUT', { status: 'active' })).status, 403);
  assert.equal((await request(approver, '/loans/' + loan.id + '/status', 'PUT', { status: 'active' })).status, 200);
  assert.equal((await request(approver, '/loans/' + loan.id + '/status', 'PUT', { status: 'returned', returnCondition: 'normal' })).status, 200);
  assert.equal(await stock(), 3);

  const cleared = await request(operator, events + '/' + holidayEvent.id, 'DELETE', { revision: holidayEvent.revision });
  assert.equal(cleared.status, 204);
  assert.equal((await request(student, '/loans', 'POST', loanBody)).status, 201);

  const morning = { opening: 420, closing: 720 };
  const afternoon = { opening: 810, closing: 1020 };
  const saturday = [{ opening: 1200, closing: 1260 }, { opening: 1260, closing: 1440 }];
  const split = [...Array.from({ length: 5 }, () => [afternoon, morning]), saturday, []];
  const submitted = { revision: 1, weeklyWindows: split };
  assert.equal((await request(student, path, 'PUT', submitted)).status, 403);
  assert.equal((await request(approver, path, 'PUT', submitted)).status, 403);
  for (const invalid of [
    split.slice(0, 6),
    [[morning, { opening: 719, closing: 1020 }], ...split.slice(1)],
    [[{ opening: 900, closing: 600 }], ...split.slice(1)],
    [[{ opening: 900, closing: 1441 }], ...split.slice(1)],
  ]) {
    assert.equal((await request(operator, path, 'PUT', { ...submitted, weeklyWindows: invalid })).status, 400);
  }
  const updates = await Promise.all([
    request(operator, path, 'PUT', submitted),
    request(operator, path, 'PUT', submitted),
  ]);
  assert.deepEqual(updates.map(response => response.status).sort(), [200, 409]);
  assert.equal((await request(operator, path, 'PUT', { ...rules, revision: 2 })).status, 409);

  const { data: newCalendar } = await (await request(operator, week)).json();
  const { data: newPublished } = await (await request(student, published)).json();
  assert.deepEqual(newCalendar.weekly.weeklyWindows[0], [morning, afternoon]);
  assert.deepEqual(newCalendar.days[0].standardWindows, [morning, afternoon]);
  assert.deepEqual(newPublished.days[0].effectiveWindows, [morning, afternoon]);
  assert.deepEqual(newPublished.days[5].effectiveWindows, [{ opening: 600, closing: 840 }]);
  assert.deepEqual(newPublished.days[6].effectiveWindows, []);
  assert.match(JSON.stringify(newCalendar), /weeklyWindows/);

  await prisma.inventoryItem.update({ where: { id: item.id }, data: { quantity: 10, availableQuantity: 10 } });
  for (const [utc, open] of [
    ['09:59', false], ['10:00', true], ['14:59', true], ['15:00', false],
    ['16:29', false], ['16:30', true], ['19:59', true], ['20:00', false],
  ]) {
    t.mock.timers.setTime(Date.parse(`2027-01-04T${utc}:00Z`));
    const response = await request(student, '/loans', 'POST', loanBody);
    assert.equal(response.status, open ? 201 : 409, utc);
    if (!open) assert.match((await response.json()).message, /07:00 às 12:00 e das 13:30 às 17:00/);
  }

  const followingWeek = await request(student, '/loans/calendar?from=2027-01-16&to=2027-01-17');
  assert.deepEqual((await followingWeek.json()).data.days.map(day => day.effectiveWindows), [saturday, []]);
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-17T00:00:00Z'));
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-17T02:59:00Z'));
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-17T03:00:00Z')), /dia da semana/);

  const monday = '2027-01-18';
  const firstTurn = { opening: 540, closing: 630 };
  const secondTurn = { opening: 870, closing: 960 };
  const specialDay = {
    date: monday, type: 'special_hours', title: 'Horário privado', observation: 'Registro interno',
    publicTitle: 'Plantão da biblioteca', windows: [secondTurn, firstTurn],
  };
  const notice = { date: monday, type: 'notice', title: 'Aviso interno', publicTitle: 'Aviso aos alunos' };
  assert.equal((await request(student, events, 'POST', specialDay)).status, 403);
  assert.equal((await request(operator, events, 'POST', { ...notice, windows: [firstTurn] })).status, 400);
  for (const invalid of [[], [firstTurn, { opening: 620, closing: 660 }]]) {
    assert.equal((await request(operator, events, 'POST', { ...specialDay, windows: invalid })).status, 400);
  }
  assert.equal((await request(operator, events, 'POST', { ...specialDay, opening: 540, closing: 960 })).status, 400);
  assert.equal((await request(operator, events, 'POST', notice)).status, 201);
  const specialResponse = await request(operator, events, 'POST', specialDay);
  assert.equal(specialResponse.status, 201);
  const { data: specialMonday } = await specialResponse.json();
  const mondayUrl = events + '/' + specialMonday.id;
  assert.deepEqual(specialMonday.windows, [firstTurn, secondTurn]);
  assert.equal((await request(operator, events, 'POST', { ...holiday, date: monday })).status, 409);

  const scheduleQuery = '?from=2027-01-18&to=2027-01-19';
  const { data: staffWeek } = await (await request(operator, events + scheduleQuery)).json();
  assert.deepEqual(staffWeek.days[0].standardWindows, [morning, afternoon]);
  assert.deepEqual(staffWeek.days[0].effectiveWindows, [firstTurn, secondTurn]);
  const { data: studentWeek } = await (await request(student, '/loans/calendar' + scheduleQuery)).json();
  assert.deepEqual(studentWeek.days.map(day => day.effectiveWindows), [[firstTurn, secondTurn], [morning, afternoon]]);
  assert.deepEqual(studentWeek.events.map(event => event.title).sort(), ['Aviso aos alunos', 'Plantão da biblioteca']);
  assert.doesNotMatch(JSON.stringify(studentWeek), /Horário privado|Registro interno|Aviso interno/);

  const specialLoan = { ...loanBody, dueDate: '2027-01-29T12:00:00.000Z' };
  t.mock.timers.setTime(Date.parse('2027-01-18T14:15:00Z'));
  const pause = await request(student, '/loans', 'POST', specialLoan);
  assert.equal(pause.status, 409);
  assert.match((await pause.json()).message, /09:00 às 10:30 e das 14:30 às 16:00/);
  t.mock.timers.setTime(Date.parse('2027-01-19T14:15:00Z'));
  assert.equal((await request(student, '/loans', 'POST', specialLoan)).status, 201);
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-18T12:00:00Z'));
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-18T17:30:00Z'));

  assert.equal((await request(operator, mondayUrl, 'PUT', {
    date: monday, type: specialDay.type, title: specialDay.title, revision: 1, opening: 540, closing: 960,
  })).status, 409);

  const revised = { ...specialDay, revision: 1, windows: [firstTurn, { opening: 900, closing: 990 }] };
  const revisions = await Promise.all([
    request(operator, mondayUrl, 'PUT', revised),
    request(operator, mondayUrl, 'PUT', revised),
  ]);
  assert.deepEqual(revisions.map(response => response.status).sort(), [200, 409]);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-18T17:30:00Z')), /15:00 às 16:30/);

  const holidayMonday = await request(operator, mondayUrl, 'PUT', { ...holiday, date: monday, revision: 2, windows: null });
  assert.equal(holidayMonday.status, 200);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-18T12:00:00Z')), /suspendeu/);
  assert.equal((await request(operator, mondayUrl, 'DELETE', { revision: 3 })).status, 204);
  await ensureLoanRequestsOpen(prisma, new Date('2027-01-18T14:15:00Z'));
  const { data: restored } = await (await request(student, '/loans/calendar' + scheduleQuery)).json();
  assert.deepEqual(restored.days[0].effectiveWindows, [morning, afternoon]);
  assert.deepEqual(restored.events.map(event => event.title), ['Aviso aos alunos']);

  const batchTitle = prefix + ' — Turnos em lote';
  const batchStart = '2027-01-27';
  const batchEnd = '2027-02-03';
  const conflictingDate = '2027-02-01';
  const noticeDate = '2027-02-02';
  const batch = {
    type: 'special_hours', title: batchTitle, publicTitle: 'Turnos de recesso',
    dates: [batchStart, conflictingDate, noticeDate, batchEnd],
    windows: [afternoon, morning],
  };
  assert.equal((await request(student, bulk, 'POST', batch)).status, 403);
  assert.equal((await request(approver, bulk, 'POST', batch)).status, 403);
  assert.equal((await request(operator, bulk, 'POST', { ...batch, windows: [] })).status, 400);
  assert.equal((await request(operator, bulk, 'POST', {
    ...batch, windows: [morning, { opening: 719, closing: 1020 }],
  })).status, 400);
  assert.equal((await request(operator, bulk, 'POST', { ...batch, opening: 420, closing: 1020 })).status, 400);

  const conflict = await request(operator, bulk, 'POST', batch);
  assert.equal(conflict.status, 409);
  const conflictBody = await conflict.json();
  assert.match(conflictBody.message, /01\/02\/2027/);
  assert.deepEqual(conflictBody.errors.dates, [conflictingDate]);
  assert.equal(await prisma.loanRequestCalendarEvent.count({ where: { title: batchTitle } }), 0);

  assert.equal((await request(operator, events, 'POST', {
    date: noticeDate, type: 'notice', title: prefix + ' — Aviso no recesso', publicTitle: 'Aviso no recesso',
  })).status, 201);
  const chosenDates = [batchStart, noticeDate, batchEnd];
  const applied = await request(operator, bulk, 'POST', { ...batch, dates: [...chosenDates, batchStart] });
  assert.equal(applied.status, 201);
  assert.equal((await applied.json()).data.count, chosenDates.length);
  const batchQuery = '?from=2027-01-27&to=2027-02-03';
  const { data: batchStaff } = await (await request(operator, events + batchQuery)).json();
  const ownEvents = batchStaff.events.filter(event => event.title === batchTitle);
  assert.deepEqual(ownEvents.map(event => event.date), chosenDates);
  assert.equal(new Set(ownEvents.map(event => event.id)).size, chosenDates.length);
  assert.ok(ownEvents.every(event => event.revision === 1));
  const { data: batchPublic } = await (await request(student, '/loans/calendar' + batchQuery)).json();
  assert.deepEqual(batchPublic.days.filter(day => day.source === 'special_hours').map(day => day.date), chosenDates);
  for (const day of batchPublic.days.filter(day => day.source === 'special_hours')) {
    assert.deepEqual(day.effectiveWindows, [morning, afternoon]);
  }
  assert.equal(batchPublic.days.find(day => day.date === '2027-01-28').source, 'weekly');
  assert.equal(batchPublic.days.find(day => day.date === conflictingDate).source, 'closure');
  assert.equal(batchPublic.events.filter(event => event.date === noticeDate).length, 2);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-02-02T15:00:00Z')), /07:00 às 12:00 e das 13:30 às 17:00/);

  const shared = '2027-02-05';
  const contenders = [
    { ...batch, title: prefix + ' — Primeiro lote', dates: ['2027-02-04', shared] },
    { ...batch, title: prefix + ' — Segundo lote', dates: [shared, '2027-02-06'] },
  ];
  const simultaneous = await Promise.all(contenders.map(payload => request(operator, bulk, 'POST', payload)));
  assert.deepEqual(simultaneous.map(response => response.status).sort(), [201, 409]);
  const loser = simultaneous.findIndex(response => response.status === 409);
  assert.deepEqual((await simultaneous[loser].json()).errors.dates, [shared]);
  assert.equal(await prisma.loanRequestCalendarEvent.count({ where: { title: contenders[loser].title } }), 0);

  const startOfYear = Date.parse('2028-01-01');
  const datesAtLimit = Array.from({ length: 366 }, (_, i) => new Date(startOfYear + i * 86_400_000).toISOString().slice(0, 10));
  const atLimit = { ...batch, title: prefix + ' — Limite do lote', dates: datesAtLimit };
  assert.equal((await request(operator, bulk, 'POST', { ...atLimit, dates: [...datesAtLimit, '2029-01-01'] })).status, 400);
  const accepted = await request(operator, bulk, 'POST', atLimit);
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json()).data.count, 366);

  const calendarApprover = await account('Cronograma e pedidos', { gerenciar_calendario: true, aprovar_emprestimos: true });
  t.mock.timers.setTime(Date.parse('2027-01-04T11:00:00Z'));
  const pickupOrder = { ...loanBody, dueDate: '2027-01-29T12:00:00Z' };
  for (const proposedPickupAt of ['2027-01-24T14:00:00Z', '2027-01-25T15:30:00Z', '2027-01-25T20:00:00Z']) {
    const invalid = await request(student, '/loans', 'POST', { ...pickupOrder, proposedPickupAt });
    assert.equal(invalid.status, 409);
    assert.match((await invalid.json()).message, /fora do funcionamento/);
  }
  for (const proposedPickupAt of ['2027-01-04T10:30:00Z', '2027-01-29T12:00:00Z', '2027-01-30T12:00:00Z']) {
    assert.equal((await request(student, '/loans', 'POST', { ...pickupOrder, proposedPickupAt })).status, 400);
  }
  const proposedPickupAt = '2027-01-25T13:00:00.000Z';
  const pickupResponse = await request(student, '/loans', 'POST', { ...pickupOrder, proposedPickupAt });
  assert.equal(pickupResponse.status, 201);
  const { data: pickupLoan } = await pickupResponse.json();
  assert.equal(pickupLoan.proposedPickupAt, proposedPickupAt);
  assert.equal(pickupLoan.confirmedPickupAt, null);
  const pickupPath = '/loans/' + pickupLoan.id;
  const decisionPath = pickupPath + '/status';
  const approvedPickupAt = '2027-01-26T16:30:00.000Z';
  t.mock.timers.setTime(Date.parse('2027-01-04T11:01:00Z'));
  function approve(confirmedPickupAt, expectedUpdatedAt = pickupLoan.updatedAt) {
    return request(calendarApprover, decisionPath, 'PUT', { status: 'active', confirmedPickupAt, expectedUpdatedAt });
  }
  assert.equal((await approve('2027-01-25T15:30:00Z')).status, 409);
  assert.equal((await approve(approvedPickupAt, '2026-01-01T00:00:00.000Z')).status, 409);
  assert.equal((await approve('2027-01-29T13:30:00Z')).status, 400);
  const concurrentApprovals = await Promise.all([approve(approvedPickupAt), approve(approvedPickupAt)]);
  assert.deepEqual(concurrentApprovals.map(response => response.status).sort(), [200, 409]);

  const selectedPickupDay = '?from=2027-01-26&to=2027-01-26';
  const beforeClosure = (await (await request(calendarApprover, events + selectedPickupDay)).json()).data;
  assert.deepEqual(beforeClosure.pickups, [{ id: pickupLoan.id, at: approvedPickupAt, borrowerName: student.name, conflict: false }]);
  const closure = await request(operator, events, 'POST', { date: '2027-01-26', type: 'closure', title: 'Fechamento após aprovação' });
  assert.equal(closure.status, 201);
  const afterClosure = (await (await request(calendarApprover, events + selectedPickupDay)).json()).data;
  assert.equal(afterClosure.pickups[0].conflict, true);
  const scheduleOnly = (await (await request(operator, events + selectedPickupDay)).json()).data;
  assert.deepEqual(scheduleOnly.pickups, []);
  assert.deepEqual(scheduleOnly.pickupConflicts, ['2027-01-26']);
  const publicPickupDay = (await (await request(student, '/loans/calendar' + selectedPickupDay)).json()).data;
  assert.equal(publicPickupDay.pickups, undefined);
  const pickupDetail = (await (await request(student, pickupPath)).json()).data;
  assert.equal(pickupDetail.proposedPickupAt, proposedPickupAt);
  assert.equal(pickupDetail.confirmedPickupAt, approvedPickupAt);

  const returnProposal = {
    ...pickupOrder, proposedPickupAt, proposedReturnAt: '2027-01-29T19:00:00Z',
  };
  for (const [dueDate, proposedReturnAt, expected, message] of [
    ['2027-01-30T12:00:00Z', '2027-01-30T19:00:00Z', 400, /segunda a sexta-feira/],
    [pickupOrder.dueDate, '2027-01-29T15:30:00Z', 409, /horário de devolução está fora/],
    ['2027-01-25T12:00:00Z', '2027-01-25T13:00:00Z', 400, /depois da retirada/],
    ['2027-01-25T12:00:00Z', '2027-01-25T12:00:00Z', 400, /depois da retirada/],
    ['2027-01-28T12:00:00Z', '2027-01-29T19:00:00Z', 400, /corresponder/],
  ]) {
    const invalid = await request(student, '/loans', 'POST', { ...returnProposal, dueDate, proposedReturnAt });
    assert.equal(invalid.status, expected);
    const body = await invalid.json();
    assert.match(body.errors?.dueDate?.[0] ?? body.message, message);
  }
  assert.equal((await request(student, '/loans', 'POST', { ...returnProposal, proposedPickupAt: undefined })).status, 400);
  const timedResponse = await request(student, '/loans', 'POST', returnProposal);
  assert.equal(timedResponse.status, 201);
  const { data: timed } = await timedResponse.json();
  assert.equal(timed.proposedReturnAt, '2027-01-29T19:00:00.000Z');
  assert.equal(timed.confirmedReturnAt, null);

  const returnExceptionResponse = await request(operator, events, 'POST', {
    date: '2027-01-28', type: 'special_hours', title: 'Atendimento estendido',
    windows: [{ opening: 840, closing: 900 }],
  });
  assert.equal(returnExceptionResponse.status, 201);
  const { data: returnException } = await returnExceptionResponse.json();
  const timedPath = '/loans/' + timed.id;
  const returnDecision = (confirmedReturnAt, expectedUpdatedAt = timed.updatedAt) =>
    request(calendarApprover, timedPath + '/status', 'PUT', { status: 'active', confirmedReturnAt, expectedUpdatedAt });
  assert.equal((await returnDecision('2027-01-28T19:00:00Z')).status, 409);
  t.mock.timers.setTime(Date.parse('2027-01-04T11:02:00Z'));
  const confirmedReturnAt = '2027-01-28T17:45:00.000Z';
  const competingReturns = await Promise.all([returnDecision(confirmedReturnAt), returnDecision(confirmedReturnAt)]);
  assert.deepEqual(competingReturns.map(response => response.status).sort(), [200, 409]);
  const approvedReturn = (await (await request(student, timedPath)).json()).data;
  assert.equal(approvedReturn.dueDate, '2027-01-28T12:00:00.000Z');
  assert.equal(approvedReturn.confirmedReturnAt, confirmedReturnAt);
  assert.equal(approvedReturn.proposedReturnAt, '2027-01-29T19:00:00.000Z');

  const closedReturn = await request(operator, events + '/' + returnException.id, 'PUT', {
    date: '2027-01-28', type: 'holiday', title: 'Feriado após aprovar', windows: null, revision: returnException.revision,
  });
  assert.equal(closedReturn.status, 200);
  const returnRange = '?from=2027-01-28&to=2027-01-28';
  assert.deepEqual((await (await request(operator, events + returnRange)).json()).data.returnConflicts, ['2027-01-28']);
  const attendance = (await (await request(approver, '/loans/queue/' + timed.id)).json()).data;
  assert.equal(attendance.confirmedReturnConflict, true);
  assert.equal((await (await request(student, timedPath)).json()).data.confirmedReturnConflict, undefined);
  const returnInstant = '2027-01-30T22:15:00.000Z';
  t.mock.timers.setTime(Date.parse(returnInstant));
  assert.equal((await request(approver, timedPath + '/status', 'PUT', { status: 'returned', returnCondition: 'normal' })).status, 200);
  const returnedOutsideHours = (await (await request(student, timedPath)).json()).data;
  assert.equal(returnedOutsideHours.returnedDate, returnInstant);
  assert.equal(returnedOutsideHours.confirmedReturnAt, confirmedReturnAt);
  assert.equal(returnedOutsideHours.returnedLate, true);
  assert.deepEqual((await (await request(operator, events + returnRange)).json()).data.returnConflicts, []);

  const calendarMine = '/loans/calendar/appointments';
  const calendarQueue = '/loans/queue/appointments';
  const ownItem = await prisma.inventoryItem.create({ data: {
    name: prefix + ' · Lente', categoryId: category.id, quantity: 1, availableQuantity: 0, loanedQuantity: 1,
  } });
  const loanItem = { inventoryItemId: ownItem.id, inventoryItemName: ownItem.name, quantity: 1 };
  const baseLoan = { borrowerId: student.id, loanDate: new Date('2027-02-01T12:00:00Z'), dueDate: new Date('2027-02-12T00:00:00Z') };
  const sameDay = await prisma.loan.create({ data: {
    ...baseLoan, status: 'active', confirmedPickupAt: new Date('2027-02-12T12:00:00Z'),
    confirmedReturnAt: new Date('2027-02-12T19:00:00Z'), items: { create: [loanItem, loanItem, loanItem] },
  } });
  const legacyAppointment = await prisma.loan.create({ data: { ...baseLoan, status: 'overdue' } });
  const crossMonth = await prisma.loan.create({ data: {
    ...baseLoan, status: 'active', dueDate: new Date('2027-03-01T12:00:00Z'),
    confirmedPickupAt: new Date('2027-03-01T02:30:00Z'), confirmedReturnAt: new Date('2027-03-01T03:00:00Z'),
  } });
  const secondStudent = await account('Outro aluno', { pedir_emprestimos: true });
  const otherAppointment = await prisma.loan.create({ data: {
    ...baseLoan, borrowerId: secondStudent.id, status: 'active', confirmedPickupAt: new Date('2027-02-12T15:00:00Z'),
  } });
  for (const status of ['pending', 'in_review', 'cancelled', 'returned']) {
    await prisma.loan.create({ data: { ...baseLoan, status, proposedPickupAt: new Date('2027-02-12T12:00:00Z') } });
  }

  const oneDay = '?from=2027-02-12&to=2027-02-12';
  const personalAnonymous = await fetch('http://127.0.0.1:' + server.address().port + '/api' + calendarMine + oneDay);
  assert.equal(personalAnonymous.status, 401);
  assert.equal((await request(student, calendarMine + oneDay + '&borrowerId=' + secondStudent.id)).status, 400);
  const ownCalendar = await request(student, calendarMine + oneDay);
  assert.equal(ownCalendar.headers.get('cache-control'), 'no-store');
  const mine = (await ownCalendar.json()).data;
  assert.deepEqual(mine.map(({ loanId, type, at }) => [loanId, type, at]), [
    [legacyAppointment.id, 'return', null],
    [sameDay.id, 'pickup', '2027-02-12T12:00:00.000Z'],
    [sameDay.id, 'return', '2027-02-12T19:00:00.000Z'],
  ]);
  assert.equal(mine[1].items.length, 2);
  assert.equal(mine[1].extraItems, 1);
  assert.ok(mine.every(entry => !Object.hasOwn(entry, 'borrowerName')));

  const queueAnonymous = await fetch('http://127.0.0.1:' + server.address().port + '/api' + calendarQueue + oneDay);
  assert.equal(queueAnonymous.status, 401);
  assert.equal((await request(student, calendarQueue + oneDay)).status, 403);
  assert.equal((await request(operator, calendarQueue + oneDay)).status, 403);
  assert.equal((await request(approver, calendarQueue + oneDay + '&borrowerId=' + student.id)).status, 400);
  const teamCalendar = await request(approver, calendarQueue + oneDay);
  assert.equal(teamCalendar.status, 200);
  assert.equal(teamCalendar.headers.get('cache-control'), 'no-store');
  const teamEntries = (await teamCalendar.json()).data;
  assert.deepEqual(teamEntries.map(({ loanId, type, at, borrowerName }) => [loanId, type, at, borrowerName]), [
    ...[legacyAppointment, otherAppointment].sort((a, b) => a.id.localeCompare(b.id))
      .map(loan => [loan.id, 'return', null, loan.borrowerId === student.id ? student.name : secondStudent.name]),
    [sameDay.id, 'pickup', '2027-02-12T12:00:00.000Z', student.name],
    [otherAppointment.id, 'pickup', '2027-02-12T15:00:00.000Z', secondStudent.name],
    [sameDay.id, 'return', '2027-02-12T19:00:00.000Z', student.name],
  ]);
  assert.deepEqual(Object.keys(teamEntries[0]).sort(), ['at', 'borrowerName', 'date', 'extraItems', 'items', 'loanId', 'type']);
  assert.equal((await request(approver, '/loans/queue/' + otherAppointment.id)).status, 200);
  assert.equal((await request(operator, '/loans/queue/' + otherAppointment.id)).status, 403);
  assert.equal((await request(student, '/loans/queue/' + otherAppointment.id)).status, 403);

  const otherCalendar = (await (await request(secondStudent, calendarMine + oneDay)).json()).data;
  assert.equal(otherCalendar.length, 2);
  assert.ok(otherCalendar.every(entry => entry.loanId === otherAppointment.id));
  for (const [date, type] of [['2027-02-28', 'pickup'], ['2027-03-01', 'return']]) {
    const { data: entries } = await (await request(student, calendarMine + '?from=' + date + '&to=' + date)).json();
    assert.deepEqual(entries.map(entry => [entry.loanId, entry.type, entry.date]), [[crossMonth.id, type, date]]);
  }

  const february = (await (await request(approver, calendarQueue + '?from=2027-02-01&to=2027-02-28')).json()).data;
  const march = (await (await request(approver, calendarQueue + '?from=2027-03-01&to=2027-03-31')).json()).data;
  assert.deepEqual(february.filter(entry => entry.loanId === crossMonth.id).map(({ date, type }) => [date, type]), [['2027-02-28', 'pickup']]);
  assert.deepEqual(march.map(({ loanId, date, type }) => [loanId, date, type]), [[crossMonth.id, '2027-03-01', 'return']]);

  // Registra uma baixa real e confere o desaparecimento no mesmo período.
  const returnedAppointment = await prisma.loan.create({ data: {
    ...baseLoan, status: 'active', items: { create: loanItem }, confirmedReturnAt: new Date('2027-02-15T18:00:00Z'),
  } });
  const returnedRange = '?from=2027-02-15&to=2027-02-15';
  const { data: beforeReturn } = await (await request(student, calendarMine + returnedRange)).json();
  assert.equal(beforeReturn[0]?.loanId, returnedAppointment.id);
  const { data: beforeQueueReturn } = await (await request(approver, calendarQueue + returnedRange)).json();
  assert.equal(beforeQueueReturn[0]?.loanId, returnedAppointment.id);
  assert.equal((await request(approver, '/loans/' + returnedAppointment.id + '/status', 'PUT', {
    status: 'returned', returnCondition: 'normal',
  })).status, 200);
  const { data: afterReturn } = await (await request(student, calendarMine + returnedRange)).json();
  assert.deepEqual(afterReturn, []);
  const { data: afterQueueReturn } = await (await request(approver, calendarQueue + returnedRange)).json();
  assert.deepEqual(afterQueueReturn, []);

  const allClosed = Array.from({ length: 7 }, () => []);
  assert.equal((await request(operator, path, 'PUT', { revision: 2, weeklyWindows: allClosed })).status, 200);
  await assert.rejects(ensureLoanRequestsOpen(prisma, new Date('2027-01-04T16:30:00Z')), /dia da semana/);

});
