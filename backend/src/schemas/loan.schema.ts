import { z } from 'zod';
import { LoanReturnCondition, LoanStatus } from '../generated/prisma/enums';
import { businessDaysBetween } from '../utils/business-days';

export const LOAN_CAMPUS_TIME_ZONE = 'America/Sao_Paulo';
const campusDate = new Intl.DateTimeFormat('en-CA', { timeZone: LOAN_CAMPUS_TIME_ZONE });

export function loanCalendarDay(date: Date): string {
  const iso = date.toISOString();
  // Aprovações antigas representam datas civis à meia-noite UTC.
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : campusDate.format(date);
}

export function scheduledLoanDueDate(input: string): Date {
  const instant = new Date(input);
  // Grave novas datas à meia-noite UTC fora do formato reservado aos prazos legados.
  if (instant.getTime() % 86_400_000 === 0) {
    return new Date(campusDate.format(instant) + 'T12:00:00Z');
  }
  return instant;
}

export function isWeekdayDueDate(date: Date): boolean {
  const day = new Date(loanCalendarDay(date)).getUTCDay();
  return day >= 1 && day <= 5;
}

const loanItemsSchema = z.array(z.object({
  inventoryItemId: z.string().min(1),
  quantity: z.number().int().min(1, 'Quantidade deve ser no mínimo 1').max(2_147_483_647),
})).min(1, 'Você deve solicitar ao menos um item');

export const createLoanSchema = z.object({
  items: loanItemsSchema,
  dueDate: z.string({ error: 'Informe a data de devolução' }).min(1, 'Informe a data de devolução')
    .pipe(z.iso.datetime({ error: 'Data de devolução inválida' }))
    .superRefine((val, ctx) => {
      const selected = scheduledLoanDueDate(val);
      if (Number.isNaN(selected.getTime())) return;
      if (!isWeekdayDueDate(selected)) ctx.addIssue({ code: 'custom', message: 'Escolha uma data de devolução de segunda a sexta-feira' });
      const dueDay = loanCalendarDay(selected);
      const today = campusDate.format(new Date());
      const days = businessDaysBetween(today, dueDay);
      if (dueDay < today) ctx.addIssue({ code: 'custom', message: 'A devolução não pode ser anterior à data do pedido' });
      else if (days < 7) ctx.addIssue({ code: 'custom', message: 'A devolução deve ser pelo menos 7 dias úteis após o pedido' });
      if (days > 30) ctx.addIssue({ code: 'custom', message: 'O período de empréstimo não pode exceder 30 dias úteis' });
    }),
  notes: z.string().optional(),
  proposedReturnAt: z.iso.datetime({ error: 'Informe a data e hora propostas para devolução.' }).optional(),
  proposedPickupAt: z.iso.datetime({ error: 'Informe a data e hora propostas para retirada.' }).optional(),
  borrowerEmail: z.string().email('E-mail do solicitante inválido').optional(),
});

export const updateLoanStatusSchema = z.object({
  status: z.nativeEnum(LoanStatus, { message: 'Status inválido' }),
  labObservation: z.string().optional(),
  expectedUpdatedAt: z.iso.datetime().optional(),
  dueDate: z.string().datetime({ message: 'Data de devolução inválida' }).optional(),
  confirmedReturnAt: z.iso.datetime({ error: 'Informe a data e hora confirmadas para devolução.' }).optional(),
  confirmedPickupAt: z.iso.datetime({ error: 'Informe a data e hora confirmadas para retirada.' }).optional(),
  returnCondition: z.enum(LoanReturnCondition).optional(),
  returnObservation: z.string().trim().max(500, 'A observação deve ter até 500 caracteres.').optional(),
  damagedItems: z.array(z.object({
    loanItemId: z.string().min(1).max(128),
    quantity: z.number().int().min(1).max(2_147_483_647),
  })).min(1).optional(),
}).superRefine((data, context) => {
  if (data.confirmedReturnAt && data.status !== LoanStatus.active) {
    context.addIssue({ code: 'custom', path: ['confirmedReturnAt'], message: 'Agende a devolução ao aprovar o pedido.' });
  }
  if (data.confirmedPickupAt && data.status !== LoanStatus.active) {
    context.addIssue({ code: 'custom', path: ['confirmedPickupAt'], message: 'Confirme a retirada ao aprovar o pedido.' });
  }
  if (data.status !== LoanStatus.returned && (data.returnCondition || data.returnObservation !== undefined || data.damagedItems)) {
    context.addIssue({ code: 'custom', path: ['returnCondition'], message: 'Registre a condição, a observação e os danos somente na devolução.' });
  }
  if (data.returnCondition === 'damaged' && !data.damagedItems) {
    context.addIssue({ code: 'custom', path: ['damagedItems'], message: 'Informe a quantidade danificada por item.' });
  }
  if (data.damagedItems && (data.returnCondition !== 'damaged' ||
      new Set(data.damagedItems.map(item => item.loanItemId)).size !== data.damagedItems.length)) {
    context.addIssue({ code: 'custom', path: ['damagedItems'], message: 'Informe cada item danificado uma única vez na devolução.' });
  }
});

export const updateOwnLoanSchema = z.strictObject({
  notes: z.string().optional(),
  items: loanItemsSchema.refine(
    items => new Set(items.map(item => item.inventoryItemId)).size === items.length,
    'Inclua cada item apenas uma vez.',
  ).optional(),
}).refine(data => data.notes !== undefined || data.items !== undefined, {
  message: 'Informe a mensagem ou os itens que deseja editar.',
});

export const loanQuerySchema = z.object({
  status: z.union([z.nativeEnum(LoanStatus), z.literal('awaiting_decision')]).optional(),
  page: z.union([z.string(), z.number()]).transform(Number).default(1),
  limit: z.union([z.string(), z.number()]).transform(Number).default(10),
});

export const ownLoanQuerySchema = loanQuerySchema.extend({
  status: z.union([loanQuerySchema.shape.status.unwrap(), z.enum(['open', 'history'])]).optional(),
  page: loanQuerySchema.shape.page.refine(value => Number.isInteger(value) && value >= 1 && value <= 1_000_000),
  limit: loanQuerySchema.shape.limit.refine(value => Number.isInteger(value) && value >= 1 && value <= 100),
});

export const loanSearchSchema = z.object({
  search: z.string().trim().min(1).max(254).optional(),
  borrowerId: z.string().trim().min(1).max(128).optional(),
  excludeLoanId: z.string().trim().min(1).max(128).optional(),
  status: z.union([loanQuerySchema.shape.status.unwrap(), z.literal('in_progress')]).optional(),
  page: z.number().int().min(1).max(1_000_000).default(1),
}).refine(data => data.search || data.borrowerId || data.status, {
  message: 'Informe um solicitante ou uma situação para filtrar.',
}).refine(data => !data.excludeLoanId || Boolean(data.borrowerId), {
  path: ['borrowerId'],
  message: 'Informe o solicitante ao consultar o histórico.',
});

export type CreateLoanInput = z.infer<typeof createLoanSchema>;
export type UpdateLoanStatusInput = z.infer<typeof updateLoanStatusSchema>;
export type LoanQueryInput = z.infer<typeof loanQuerySchema>;
