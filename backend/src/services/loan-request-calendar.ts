import { z } from 'zod';
import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';

const calendarId = 1;
const defaults = { revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440 };
const select = { revision: true, weekdays: true, opening: true, closing: true } as const;
const fullDayTypes = ['holiday', 'closure'] as const;
const dayMs = 86_400_000;
const dateSchema = z.iso.date();
const openingSchema = z.number().int().min(0).max(1439);
const closingSchema = z.number().int().min(1).max(1440);
const revisionSchema = z.number().int().positive();

const weeklySchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  opening: openingSchema,
  closing: closingSchema,
  blockedDates: z.array(dateSchema).optional(),
}).refine(value => value.opening < value.closing);

const eventSchema = z.strictObject({
  date: dateSchema,
  type: z.enum(['holiday', 'closure', 'special_hours', 'notice']),
  title: z.string().trim().min(1).max(100),
  observation: z.string().trim().max(1000).nullable().optional(),
  publicTitle: z.string().trim().max(100).nullable().optional(),
  opening: openingSchema.nullable().optional(),
  closing: closingSchema.nullable().optional(),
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

async function getWeeklyRule(db: Prisma.TransactionClient) {
  return await db.loanRequestCalendar.findUnique({ where: { id: calendarId }, select }) ?? defaults;
}

function resolveDay(date: string, weekly: typeof defaults, event?: {
  type: z.infer<typeof eventSchema>['type']; opening: number | null; closing: number | null;
}) {
  const weekday = new Date(date).getUTCDay() || 7;
  const standard = weekly.weekdays.includes(weekday)
    ? { opening: weekly.opening, closing: weekly.closing }
    : null;

  if (event?.type === 'holiday' || event?.type === 'closure') {
    return { date, standard, effective: null, source: event.type } as const;
  }
  if (event?.type === 'special_hours' && event.opening !== null && event.closing !== null) {
    return { date, standard, effective: { opening: event.opening, closing: event.closing }, source: event.type } as const;
  }
  return { date, standard, effective: standard, source: 'weekly' } as const;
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
  const parsed = weeklySchema.safeParse(input);
  if (!parsed.success) throw new AppError('Selecione dias válidos e informe um horário de término posterior ao início.', 400);

  const { revision, opening, closing, weekdays, blockedDates } = parsed.data;
  if (blockedDates) {
    const current = await getLoanRequestCalendar();
    const submitted = [...new Set(blockedDates)].sort();
    if (submitted.length !== current.blockedDates.length || submitted.some((day, i) => current.blockedDates[i] !== day)) {
      throw new AppError('Recarregue a aplicação e edite os bloqueios pela nova agenda.', 409);
    }
  }

  const data = { revision: revision + 1, opening, closing, weekdays: [...new Set(weekdays)].sort((a, b) => a - b) };
  const result = revision === 0
    ? await prisma.loanRequestCalendar.createMany({ data: { id: calendarId, blockedDates: [], ...data }, skipDuplicates: true })
    : await prisma.loanRequestCalendar.updateMany({ where: { id: calendarId, revision }, data });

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

export async function listLoanRequestCalendarEvents(query: unknown) {
  const { from, to } = calendarRange(query);
  const [weekly, events] = await Promise.all([
    getWeeklyRule(prisma),
    prisma.loanRequestCalendarEvent.findMany({
      where: { date: { gte: from, lte: to } },
      orderBy: [{ date: 'asc' }, { type: 'asc' }, { title: 'asc' }, { id: 'asc' }],
    }),
  ]);
  return { weekly, events, days: resolvePeriod(from, to, weekly, events) };
}

function resolvePeriod(
  from: string, to: string, weekly: typeof defaults,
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
      select: { id: true, date: true, type: true, publicTitle: true, opening: true, closing: true },
      orderBy: [{ date: 'asc' }, { type: 'asc' }, { publicTitle: 'asc' }, { id: 'asc' }],
    }),
  ]);
  return {
    days: resolvePeriod(from, to, weekly, events).map(({ date, effective, source }) =>
      source === 'weekly' && weekly.revision === 0
        ? { date, effective: null, source: 'unpublished' as const }
        : { date, effective, source },
    ),
    events: events.flatMap(({ id, date, type, publicTitle }) => {
      const title = publicTitle || (type === 'notice' ? null : publicEventNames[type]);
      return title ? [{ id, date, type, title }] : [];
    }),
  };
}

function eventData(input: z.infer<typeof eventSchema>) {
  const { opening, closing, observation, publicTitle, ...fields } = input;
  const special = fields.type === 'special_hours';
  if (special ? opening == null || closing == null || opening >= closing : opening != null || closing != null) {
    throw new AppError('Informe um início e um término válidos apenas para o horário especial.', 400);
  }
  return { ...fields, opening: opening ?? null, closing: closing ?? null, observation: observation || null,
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
  if (!parsed.success) throw new AppError('Confira a data, o tipo e o título do evento.', 400);
  try {
    return await prisma.loanRequestCalendarEvent.create({ data: eventData(parsed.data) });
  } catch (error) {
    handleEventWriteError(error);
  }
}

const bulkEventSchema = eventSchema.omit({ date: true, type: true }).extend({
  dates: z.array(dateSchema).min(1).max(366),
  type: z.enum(['closure', 'special_hours']),
});

export async function createLoanRequestCalendarEvents(input: unknown) {
  const parsed = bulkEventSchema.safeParse(input);
  if (!parsed.success) throw new AppError('Informe até 366 datas válidas e os dados da exceção.', 400);

  const { dates, ...fields } = parsed.data;
  const entries = [...new Set(dates)].sort().map(date => eventData({ date, ...fields }));
  const conflicts = await prisma.loanRequestCalendarEvent.findMany({
    where: { date: { in: entries.map(entry => entry.date) }, type: { not: 'notice' } },
    select: { date: true },
    orderBy: { date: 'asc' },
  });
  if (conflicts.length) {
    const labels = conflicts.slice(0, 5).map(({ date }) => date.split('-').reverse().join('/'));
    const extra = conflicts.length - labels.length;
    throw new AppError(`Já existe uma exceção em ${labels.join(', ')}${extra ? ` e mais ${extra} dia(s)` : ''}. Retire essas datas do lote ou edite as exceções existentes.`, 409);
  }

  try {
    // A restrição única também protege contra inclusões concorrentes.
    return await prisma.loanRequestCalendarEvent.createMany({ data: entries });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError('Uma das datas recebeu uma exceção em outra sessão. Confira o calendário e tente novamente.', 409);
    }
    throw error;
  }
}

export async function updateLoanRequestCalendarEvent(id: string, input: unknown) {
  const parsed = eventSchema.extend({ revision: revisionSchema }).safeParse(input);
  if (!parsed.success) throw new AppError('Confira a data, o tipo e o título do evento.', 400);
  const { revision, ...fields } = parsed.data;
  try {
    return await prisma.loanRequestCalendarEvent.update({
      where: { id, revision },
      data: { ...eventData(fields), revision: { increment: 1 } },
    });
  } catch (error) {
    handleEventWriteError(error);
  }
}

export async function deleteLoanRequestCalendarEvent(id: string, input: unknown) {
  const parsed = z.strictObject({ revision: revisionSchema }).safeParse(input);
  if (!parsed.success) throw new AppError('Informe a versão do evento a excluir.', 400);
  try {
    await prisma.loanRequestCalendarEvent.delete({ where: { id, revision: parsed.data.revision } });
  } catch (error) {
    handleEventWriteError(error);
  }
}

export async function ensureLoanRequestsOpen(db: Prisma.TransactionClient, now = new Date()) {
  const parts = new Map(campusClock.formatToParts(now).map(part => [part.type, part.value]));
  const date = `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  const minutes = Number(parts.get('hour')) * 60 + Number(parts.get('minute'));
  const [weekly, exception] = await Promise.all([
    getWeeklyRule(db),
    db.loanRequestCalendarEvent.findFirst({
      where: { date, type: { not: 'notice' } }, select: { type: true, opening: true, closing: true },
    }),
  ]);
  const { effective, source } = resolveDay(date, weekly, exception ?? undefined);

  if (!effective) {
    const message = source === 'weekly'
      ? 'O laboratório não recebe novas solicitações neste dia da semana.'
      : 'O laboratório suspendeu novas solicitações nesta data.';
    throw new AppError(message, 409);
  }
  if (minutes < effective.opening || minutes >= effective.closing) {
    throw new AppError(`Novas solicitações são recebidas das ${hourLabel(effective.opening)} às ${hourLabel(effective.closing)} (horário de Brasília).`, 409);
  }
}
