import { z } from 'zod';
import { prisma } from '../config/database';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE } from '../schemas/loan.schema';

const calendarId = 1;
const defaults = { revision: 0, weekdays: [1, 2, 3, 4, 5, 6, 7], opening: 0, closing: 1440, blockedDates: [] };
const select = { revision: true, weekdays: true, opening: true, closing: true, blockedDates: true } as const;

const schema = z.strictObject({
  revision: z.number().int().nonnegative(),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  opening: z.number().int().min(0).max(1439),
  closing: z.number().int().min(1).max(1440),
  blockedDates: z.array(z.iso.date()),
}).refine(value => value.opening < value.closing);

const campusClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: LOAN_CAMPUS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function hourLabel(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

export async function getLoanRequestCalendar(db: Prisma.TransactionClient = prisma) {
  return await db.loanRequestCalendar.findUnique({ where: { id: calendarId }, select }) ?? defaults;
}

export async function updateLoanRequestCalendar(input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError('Selecione dias válidos e informe um horário de término posterior ao início.', 400);

  const { revision, opening, closing, weekdays, blockedDates } = parsed.data;
  const data = {
    revision: revision + 1, opening, closing,
    weekdays: [...new Set(weekdays)].sort((a, b) => a - b),
    blockedDates: [...new Set(blockedDates)].sort(),
  };

  const result = revision === 0
    ? await prisma.loanRequestCalendar.createMany({ data: { id: calendarId, ...data }, skipDuplicates: true })
    : await prisma.loanRequestCalendar.updateMany({ where: { id: calendarId, revision }, data });

  if (result.count === 0) {
    throw new AppError('O calendário foi alterado em outra sessão. Recarregue antes de salvar.', 409);
  }
  return data;
}

export async function ensureLoanRequestsOpen(db: Prisma.TransactionClient, now = new Date()) {
  const calendar = await getLoanRequestCalendar(db);
  const parts = new Map(campusClock.formatToParts(now).map(part => [part.type, part.value]));
  const day = `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  const weekday = new Date(day).getUTCDay() || 7;
  const minutes = Number(parts.get('hour')) * 60 + Number(parts.get('minute'));

  if (calendar.blockedDates.includes(day)) {
    throw new AppError('O laboratório suspendeu novas solicitações nesta data.', 409);
  }
  if (!calendar.weekdays.includes(weekday)) {
    throw new AppError('O laboratório não recebe novas solicitações neste dia da semana.', 409);
  }
  if (minutes < calendar.opening || minutes >= calendar.closing) {
    throw new AppError(`Novas solicitações são recebidas das ${hourLabel(calendar.opening)} às ${hourLabel(calendar.closing)} (horário de Brasília).`, 409);
  }
}
