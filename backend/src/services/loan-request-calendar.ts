import { z } from 'zod';
import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { isWeekdayDueDate, LOAN_CAMPUS_TIME_ZONE, loanCalendarDay } from '../schemas/loan.schema';

const calendarId = 1;
const calendarLockNamespace = 5065731;

function writeCalendar<T>(write: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${calendarLockNamespace}::int, ${calendarId}::int)::text`;
    return write(tx);
  });
}
const legacyDefaults = { revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440 };
const select = { revision: true, weekdays: true, opening: true, closing: true, weeklyWindows: true } as const;
const fullDayTypes = ['holiday', 'closure'] as const;
const dayMs = 86_400_000;
const dateSchema = z.iso.date();
const openingSchema = z.number().int().min(0).max(1439);
const closingSchema = z.number().int().min(1).max(1440);
const revisionSchema = z.number().int().positive();

const legacyWeeklySchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  opening: openingSchema,
  closing: closingSchema,
  blockedDates: z.array(dateSchema).optional(),
}).refine(value => value.opening < value.closing);

const windowSchema = z.strictObject({ opening: openingSchema, closing: closingSchema })
  .refine(({ opening, closing }) => opening < closing);
const dailyWindowsSchema = z.array(windowSchema).max(1440)
  .transform(windows => [...windows].sort((a, b) => a.opening - b.opening))
  .refine(windows => windows.every((window, index) => index === 0 || windows[index - 1].closing <= window.opening));
const weeklyWindowsSchema = z.array(dailyWindowsSchema).length(7);
const weeklySchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  weeklyWindows: weeklyWindowsSchema,
});

type WeeklyWindows = z.infer<typeof weeklyWindowsSchema>;
type WeeklyRule = typeof legacyDefaults & { weeklyWindows: WeeklyWindows };

function fromLegacy({ weekdays, opening, closing }: typeof legacyDefaults): WeeklyWindows {
  return Array.from({ length: 7 }, (_, index) => weekdays.includes(index + 1) ? [{ opening, closing }] : []);
}

function legacyProjection(weeklyWindows: WeeklyWindows) {
  const first = weeklyWindows.find(day => day.length > 0)?.[0] ?? { opening: 0, closing: 1440 };
  const weekdays = weeklyWindows.flatMap((day, index) =>
    day[0]?.opening === first.opening && day[0]?.closing === first.closing ? [index + 1] : [],
  );
  return { weekdays, ...first };
}

function canEditWithLegacy({ weeklyWindows, weekdays, opening, closing }: WeeklyRule) {
  return weekdays.length > 0 && weeklyWindows.every((day, index) =>
    day.length === 0 || (day.length === 1 && weekdays.includes(index + 1) &&
      day[0].opening === opening && day[0].closing === closing),
  );
}

const specialWindowsSchema = dailyWindowsSchema.refine(windows => windows.length > 0);
const eventSchema = z.strictObject({
  date: dateSchema,
  type: z.enum(['holiday', 'closure', 'special_hours', 'notice']),
  title: z.string().trim().min(1).max(100),
  observation: z.string().trim().max(1000).nullable().optional(),
  publicTitle: z.string().trim().max(100).nullable().optional(),
  opening: openingSchema.nullable().optional(),
  closing: closingSchema.nullable().optional(),
  windows: specialWindowsSchema.nullable().optional(),
});

const rangeSchema = z.strictObject({ from: dateSchema, to: dateSchema }).refine(({ from, to }) =>
  to >= from && Date.parse(to) - Date.parse(from) < 366 * dayMs,
);

const campusClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: LOAN_CAMPUS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function hourLabel(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

async function getWeeklyRule(db: Prisma.TransactionClient): Promise<WeeklyRule> {
  const stored = await db.loanRequestCalendar.findUnique({ where: { id: calendarId }, select });
  if (!stored) return { ...legacyDefaults, weeklyWindows: fromLegacy(legacyDefaults) };
  const { weeklyWindows, ...legacy } = stored;
  return { ...legacy, weeklyWindows: weeklyWindows === null ? fromLegacy(legacy) : weeklyWindowsSchema.parse(weeklyWindows) };
}

function resolveDay(date: string, weekly: WeeklyRule, event?: {
  type: z.infer<typeof eventSchema>['type']; opening: number | null; closing: number | null; windows: Prisma.JsonValue;
}) {
  const weekday = new Date(date).getUTCDay() || 7;
  const standardWindows = weekly.weeklyWindows[weekday - 1];

  let effectiveWindows = standardWindows;
  let source: 'weekly' | 'holiday' | 'closure' | 'special_hours' = 'weekly';
  if (event?.type === 'holiday' || event?.type === 'closure') {
    effectiveWindows = [];
    source = event.type;
  }
  if (event?.type === 'special_hours' && event.opening !== null && event.closing !== null) {
    effectiveWindows = event.windows === null
      ? [{ opening: event.opening, closing: event.closing }]
      : specialWindowsSchema.parse(event.windows);
    source = event.type;
  }
  return { date, standard: standardWindows[0] ?? null, effective: effectiveWindows[0] ?? null,
    standardWindows, effectiveWindows, source };
}

export async function getLoanRequestCalendar() {
  const [weekly, closedDays] = await Promise.all([
    getWeeklyRule(prisma),
    prisma.loanRequestCalendarEvent.findMany({
      where: { type: { in: [...fullDayTypes] } }, select: { date: true }, orderBy: { date: 'asc' },
    }),
  ]);
  return { ...weekly, blockedDates: closedDays.map(day => day.date) };
}

export async function updateLoanRequestCalendar(input: unknown) {
  const parsed = z.union([weeklySchema, legacyWeeklySchema]).safeParse(input);
  if (!parsed.success) throw new AppError('Informe sete dias com intervalos válidos e sem sobreposição.', 400);

  const { revision } = parsed.data;
  let weeklyWindows: WeeklyWindows;
  if ('weeklyWindows' in parsed.data) {
    weeklyWindows = parsed.data.weeklyWindows;
  } else {
    const current = await getLoanRequestCalendar();
    if (current.revision !== revision) {
      throw new AppError('O calendário foi alterado em outra sessão. Recarregue antes de salvar.', 409);
    }
    if (!canEditWithLegacy(current)) {
      throw new AppError('Atualize a página para editar os horários por dia sem perder intervalos.', 409);
    }
    const { blockedDates } = parsed.data;
    if (blockedDates) {
      const submitted = [...new Set(blockedDates)].sort();
      if (submitted.length !== current.blockedDates.length || submitted.some((day, i) => current.blockedDates[i] !== day)) {
        throw new AppError('Recarregue a aplicação e edite os bloqueios pela nova agenda.', 409);
      }
    }
    weeklyWindows = fromLegacy(parsed.data);
  }

  const data = { revision: revision + 1, ...legacyProjection(weeklyWindows), weeklyWindows };
  const result = await writeCalendar(tx => revision === 0
    ? tx.loanRequestCalendar.createMany({ data: { id: calendarId, blockedDates: [], ...data }, skipDuplicates: true })
    : tx.loanRequestCalendar.updateMany({ where: { id: calendarId, revision }, data }));

  if (result.count === 0) {
    throw new AppError('O calendário foi alterado em outra sessão. Recarregue antes de salvar.', 409);
  }
  return await getLoanRequestCalendar();
}

function calendarRange(query: unknown) {
  const range = rangeSchema.safeParse(query);
  if (!range.success) throw new AppError('Informe um intervalo de até 366 dias com datas válidas.', 400);

  return range.data;
}

export async function listLoanRequestCalendarEvents(query: unknown, showPickupDetails: boolean) {
  const { from, to } = calendarRange(query);
  const dayStart = Date.parse(from);
  const dayEnd = Date.parse(to);
  const range = { gte: new Date(dayStart - dayMs), lt: new Date(dayEnd + 2 * dayMs) };
  return prisma.$transaction(async tx => {
    const [weekly, events, scheduled] = await Promise.all([
      getWeeklyRule(tx),
      tx.loanRequestCalendarEvent.findMany({
        where: { date: { gte: from, lte: to } },
        orderBy: [{ date: 'asc' }, { type: 'asc' }, { title: 'asc' }, { id: 'asc' }],
      }),
      tx.loan.findMany({
        where: { status: { in: ['active', 'overdue'] },
          OR: [{ confirmedPickupAt: range }, { confirmedReturnAt: range }] },
        select: { id: true, confirmedPickupAt: true, confirmedReturnAt: true, ...(showPickupDetails && { borrower: { select: { name: true } } }) },
        orderBy: [{ confirmedPickupAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const days = resolvePeriod(from, to, weekly, events);
    const hours = new Map(days.map(day => [day.date, day.effectiveWindows]));
    const pickupConflicts = new Set<string>();
    const returnConflicts = new Set<string>();
    const now = new Date();
    const pickups = scheduled.flatMap(loan => {
      if (loan.confirmedReturnAt && loan.confirmedReturnAt >= now) {
        const { date, minutes } = campusSlot(loan.confirmedReturnAt);
        const windows = hours.get(date);
        if (windows && !withinWindows(windows, minutes)) returnConflicts.add(date);
      }
      const at = loan.confirmedPickupAt;
      if (!at) return [];
      const { date, minutes } = campusSlot(at);
      const windows = hours.get(date);
      if (!windows) return [];
      const conflict = at >= now && !withinWindows(windows, minutes);
      if (conflict) pickupConflicts.add(date);
      return showPickupDetails ? [{ id: loan.id, at: at.toISOString(), borrowerName: loan.borrower?.name, conflict }] : [];
    });
    return { weekly, events, days, pickups, pickupConflicts: [...pickupConflicts], returnConflicts: [...returnConflicts].sort() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

function resolvePeriod(
  from: string, to: string, weekly: WeeklyRule,
  events: (NonNullable<Parameters<typeof resolveDay>[2]> & { date: string })[],
) {
  const operational = new Map(events.filter(event => event.type !== 'notice').map(event => [event.date, event]));
  const days = [];
  for (let instant = Date.parse(from); instant <= Date.parse(to); instant += dayMs) {
    const date = new Date(instant).toISOString().slice(0, 10);
    days.push(resolveDay(date, weekly, operational.get(date)));
  }
  return days;
}

export async function listLoanAppointments(query: unknown, scope: { borrowerId: string } | 'all') {
  const { from, to } = calendarRange(query);
  // O recorte SQL inclui as bordas UTC. O filtro final usa o dia civil do campus.
  const range = { gte: new Date(Date.parse(from) - dayMs), lt: new Date(Date.parse(to) + 2 * dayMs) };
  const loans = await prisma.loan.findMany({
    where: {
      ...(scope !== 'all' && scope),
      status: { in: ['active', 'overdue'] },
      returnedDate: null,
      OR: [
        { confirmedPickupAt: range },
        { confirmedReturnAt: range },
        { confirmedReturnAt: null, dueDate: range },
      ],
    },
    select: {
      id: true,
      dueDate: true,
      confirmedPickupAt: true,
      confirmedReturnAt: true,
      ...(scope === 'all' && { borrower: { select: { name: true } } }),
      items: { select: { inventoryItemName: true, quantity: true }, orderBy: { id: 'asc' }, take: 2 },
      _count: { select: { items: true } },
    },
  });

  return loans.flatMap(loan => {
    const detail = {
      loanId: loan.id,
      items: loan.items,
      extraItems: loan._count.items - loan.items.length,
      ...(scope === 'all' && { borrowerName: loan.borrower?.name }),
    };
    const returnAt = loan.confirmedReturnAt;
    const appointments = [{
      ...detail, type: 'return' as const,
      date: returnAt ? campusSlot(returnAt).date : loanCalendarDay(loan.dueDate),
      at: returnAt?.toISOString() ?? null,
    }];
    const pickupAt = loan.confirmedPickupAt;
    return [
      ...appointments,
      ...(pickupAt ? [{ ...detail, type: 'pickup' as const, date: campusSlot(pickupAt).date, at: pickupAt.toISOString() }] : []),
    ].filter(appointment => appointment.date >= from && appointment.date <= to);
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.at ?? '').localeCompare(b.at ?? '') ||
    a.type.localeCompare(b.type) || a.loanId.localeCompare(b.loanId));
}

const publicEventNames = {
  holiday: 'Feriado',
  closure: 'Fechamento',
  special_hours: 'Horário especial',
};

export async function listPublishedLoanCalendar(query: unknown) {
  const { from, to } = calendarRange(query);
  const [weekly, events] = await Promise.all([
    getWeeklyRule(prisma),
    prisma.loanRequestCalendarEvent.findMany({
      where: { date: { gte: from, lte: to }, OR: [{ type: { not: 'notice' } }, { publicTitle: { not: null } }] },
      select: { id: true, date: true, type: true, publicTitle: true, opening: true, closing: true, windows: true },
      orderBy: [{ date: 'asc' }, { type: 'asc' }, { publicTitle: 'asc' }, { id: 'asc' }],
    }),
  ]);
  return {
    days: resolvePeriod(from, to, weekly, events).map(({ date, effective, effectiveWindows, source }) =>
      source === 'weekly' && weekly.revision === 0
        ? { date, effective: null, effectiveWindows: [], source: 'unpublished' as const }
        : { date, effective, effectiveWindows, source },
    ),
    events: events.flatMap(({ id, date, type, publicTitle }) => {
      const title = publicTitle || (type === 'notice' ? null : publicEventNames[type]);
      return title ? [{ id, date, type, title }] : [];
    }),
  };
}

function eventData(input: Omit<z.infer<typeof eventSchema>, 'date'>) {
  const { opening, closing, windows, observation, publicTitle, ...fields } = input;
  let intervals = windows ?? [];
  if (fields.type === 'special_hours') {
    if (windows === undefined && opening != null && closing != null && opening < closing) {
      intervals = [{ opening, closing }];
    } else if (!windows || opening != null || closing != null) {
      throw new AppError('Informe os intervalos do horário especial sem misturar formatos.', 400);
    }
  } else if (windows || opening != null || closing != null) {
    throw new AppError('Somente o horário especial aceita intervalos. Use Fechamento ou Feriado para bloquear o dia.', 400);
  }

  const first = intervals[0];
  return { ...fields, opening: first?.opening ?? null, closing: first?.closing ?? null,
    windows: first ? intervals : Prisma.DbNull, observation: observation || null,
    ...(publicTitle !== undefined && { publicTitle: publicTitle || null }),
  };
}

function handleEventWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') throw new AppError('Já existe uma exceção de funcionamento nessa data. Edite o registro existente.', 409);
    if (error.code === 'P2025') throw new AppError('O evento mudou em outra sessão. Carregue os dados atualizados.', 409);
  }
  throw error;
}

export async function createLoanRequestCalendarEvent(input: unknown) {
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) throw new AppError('Confira a data, o tipo e o título do evento e informe intervalos válidos e sem sobreposição.', 400);
  const { date, ...fields } = parsed.data;
  try {
    return await writeCalendar(tx => tx.loanRequestCalendarEvent.create({ data: { date, ...eventData(fields) } }));
  } catch (error) {
    handleEventWriteError(error);
  }
}

const bulkEventSchema = eventSchema.omit({ date: true, type: true }).extend({
  dates: z.array(dateSchema).min(1).max(366),
  type: z.enum(['closure', 'special_hours']),
});

async function checkBulkCalendarConflicts(dates: string[]) {
  const conflicts = await prisma.loanRequestCalendarEvent.findMany({
    where: { date: { in: dates }, type: { not: 'notice' } },
    select: { date: true },
    orderBy: { date: 'asc' },
  });
  if (conflicts.length) {
    const conflictDates = conflicts.map(({ date }) => date);
    const labels = conflictDates.slice(0, 5).map(date => date.split('-').reverse().join('/'));
    const extra = conflictDates.length - labels.length;
    throw new AppError(
      `Já existe uma exceção em ${labels.join(', ')}${extra ? ` e mais ${extra} dia(s)` : ''}. Retire essas datas do lote ou edite as exceções existentes.`,
      409,
      { dates: conflictDates },
    );
  }
}

export async function createLoanRequestCalendarEvents(input: unknown) {
  const parsed = bulkEventSchema.safeParse(input);
  if (!parsed.success) throw new AppError('Informe até 366 datas válidas e, para horários especiais, intervalos sem sobreposição.', 400);

  const { dates, ...fields } = parsed.data;
  const selected = [...new Set(dates)].sort();
  const data = eventData(fields);
  await checkBulkCalendarConflicts(selected);

  try {
    return await writeCalendar(tx => tx.loanRequestCalendarEvent.createMany({ data: selected.map(date => ({ date, ...data })) }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      await checkBulkCalendarConflicts(selected);
      throw new AppError('Uma das datas recebeu uma exceção em outra sessão. Confira o calendário e tente novamente.', 409);
    }
    throw error;
  }
}

export async function updateLoanRequestCalendarEvent(id: string, input: unknown) {
  const parsed = eventSchema.extend({ revision: revisionSchema }).safeParse(input);
  if (!parsed.success) throw new AppError('Confira a data, o tipo e o título do evento e informe intervalos válidos e sem sobreposição.', 400);
  const { revision, date, ...fields } = parsed.data;
  const data = { date, ...eventData(fields) };
  if (fields.windows === undefined) {
    const current = await prisma.loanRequestCalendarEvent.findUnique({
      where: { id, revision }, select: { windows: true },
    });
    if (Array.isArray(current?.windows) && current.windows.length > 1) {
      throw new AppError('Atualize a página para editar o horário especial sem perder intervalos.', 409);
    }
  }
  try {
    return await writeCalendar(tx => tx.loanRequestCalendarEvent.update({
      where: { id, revision },
      data: { ...data, revision: { increment: 1 } },
    }));
  } catch (error) {
    handleEventWriteError(error);
  }
}

export async function deleteLoanRequestCalendarEvent(id: string, input: unknown) {
  const parsed = z.strictObject({ revision: revisionSchema }).safeParse(input);
  if (!parsed.success) throw new AppError('Informe a versão do evento a excluir.', 400);
  try {
    await writeCalendar(tx => tx.loanRequestCalendarEvent.delete({ where: { id, revision: parsed.data.revision } }));
  } catch (error) {
    handleEventWriteError(error);
  }
}

function campusSlot(instant: Date) {
  const parts = new Map(campusClock.formatToParts(instant).map(part => [part.type, part.value]));
  const date = `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  const minutes = Number(parts.get('hour')) * 60 + Number(parts.get('minute'));
  return { date, minutes };
}

function withinWindows(windows: { opening: number; closing: number }[], minutes: number) {
  return windows.some(({ opening, closing }) => minutes >= opening && minutes < closing);
}

async function effectiveCalendarDay(db: Prisma.TransactionClient, date: string) {
  const [weekly, exception] = await Promise.all([
    getWeeklyRule(db),
    db.loanRequestCalendarEvent.findFirst({
      where: { date, type: { not: 'notice' } }, select: { type: true, opening: true, closing: true, windows: true },
    }),
  ]);
  return resolveDay(date, weekly, exception ?? undefined);
}

export async function hasReturnScheduleConflict(db: Prisma.TransactionClient, instant: Date) {
  if (instant < new Date()) return false;
  const { date, minutes } = campusSlot(instant);
  const { effectiveWindows } = await effectiveCalendarDay(db, date);
  return !withinWindows(effectiveWindows, minutes);
}

export async function ensureLoanAppointmentsAvailable(
  db: Prisma.TransactionClient, pickup: Date | null | undefined, dueDate: Date, returnAt?: Date | null,
) {
  // A confirmação e as alterações do Cronograma observam uma ordem comum.
  await db.$queryRaw`SELECT pg_advisory_xact_lock_shared(${calendarLockNamespace}::int, ${calendarId}::int)::text`;
  if (!pickup) throw new AppError('Informe a retirada antes de agendar a devolução.', 400);
  if (pickup <= new Date()) throw new AppError('Escolha uma data e hora futuras para a retirada.', 400);
  const pickupSlot = campusSlot(pickup);
  if (returnAt) {
    if (returnAt <= pickup) throw new AppError('A devolução deve ocorrer depois da retirada.', 400);
    if (!isWeekdayDueDate(dueDate)) throw new AppError('Escolha uma data de devolução de segunda a sexta-feira.', 400);
  } else if (pickupSlot.date >= loanCalendarDay(dueDate)) {
    throw new AppError('A retirada deve ocorrer antes do dia previsto para a devolução.', 400);
  }
  const pickupDay = await effectiveCalendarDay(db, pickupSlot.date);
  if (!withinWindows(pickupDay.effectiveWindows, pickupSlot.minutes)) {
    throw new AppError('O horário de retirada está fora do funcionamento do Cronograma. Escolha outro horário.', 409);
  }
  if (returnAt) {
    const slot = campusSlot(returnAt);
    const day = slot.date === pickupSlot.date ? pickupDay : await effectiveCalendarDay(db, slot.date);
    if (!withinWindows(day.effectiveWindows, slot.minutes)) {
      throw new AppError('O horário de devolução está fora do funcionamento do Cronograma. Escolha outro horário.', 409);
    }
  }
}

export async function ensureLoanRequestsOpen(db: Prisma.TransactionClient, now = new Date()) {
  const { date, minutes } = campusSlot(now);
  const { effectiveWindows, source } = await effectiveCalendarDay(db, date);

  if (!effectiveWindows.length) {
    const message = source === 'weekly'
      ? 'O laboratório não recebe novas solicitações neste dia da semana.'
      : 'O laboratório suspendeu novas solicitações nesta data.';
    throw new AppError(message, 409);
  }
  if (!withinWindows(effectiveWindows, minutes)) {
    const labels = effectiveWindows.map(({ opening, closing }) => `${hourLabel(opening)} às ${hourLabel(closing)}`);
    throw new AppError(`Novas solicitações são recebidas das ${labels.join(' e das ')} (horário de Brasília).`, 409);
  }
}
