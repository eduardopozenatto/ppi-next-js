import { z } from 'zod';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE } from './loan.schema';

const dayMs = 86_400_000;
const campusDay = new Intl.DateTimeFormat('en-US', {
  timeZone: LOAN_CAMPUS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit', era: 'short',
});
const date = z.iso.date({ error: 'Informe uma data válida no formato AAAA-MM-DD.' });
const periodSchema = z.discriminatedUnion('period', [
  z.object({ period: z.enum(['7', '30', '90', 'all']) }),
  z.object({ period: z.literal('custom'), startDate: date, endDate: date }),
]);

function campusCalendarDate(instant: number): Date {
  const parts = campusDay.formatToParts(instant);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);
  const date = new Date(0);
  date.setUTCFullYear(parts.find(part => part.type === 'era')?.value === 'BC' ? 1 - year : year, month - 1, day);
  return date;
}

function campusDayStart(utc: number): Date {
  let first = utc - dayMs;
  let last = utc + dayMs;

  // Localiza a primeira ocorrência do dia civil, inclusive quando o horário de verão antecipou a meia-noite.
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (campusCalendarDate(middle).getTime() < utc) first = middle + 1;
    else last = middle;
  }

  return new Date(first);
}

export function reportLoanPeriod(query: Record<string, unknown>, now = new Date()) {
  const parsed = periodSchema.safeParse({ ...query, period: query.period ?? 'all' });
  if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);

  const selected = parsed.data;
  if (selected.period === 'all') {
    return { range: null, where: {} };
  }

  const end = selected.period === 'custom' ? Date.parse(selected.endDate) : campusCalendarDate(now.getTime()).getTime();
  const start = selected.period === 'custom' ? Date.parse(selected.startDate) : end + (1 - Number(selected.period)) * dayMs;

  if (start > end) throw new AppError('A data inicial deve ser anterior ou igual à data final.', 400);
  if (end - start >= 366 * dayMs) {
    throw new AppError('O intervalo personalizado pode ter até 366 dias.', 400);
  }

  return {
    range: { startDate: new Date(start).toISOString().slice(0, 10), endDate: new Date(end).toISOString().slice(0, 10) },
    where: { createdAt: { gte: campusDayStart(start), lt: campusDayStart(end + dayMs) } },
  };
}
