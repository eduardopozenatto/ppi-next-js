import { z } from 'zod';
import { LoanStatus } from '../generated/prisma/enums';

const campusDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });

export const createLoanSchema = z.object({
  items: z
    .array(
      z.object({
        inventoryItemId: z.string(),
        quantity: z.number().int().min(1, 'Quantidade deve ser no mínimo 1'),
      })
    )
    .min(1, 'Você deve solicitar ao menos um item'),
  dueDate: z.string({ error: 'Informe a data de devolução' }).min(1, 'Informe a data de devolução')
    .pipe(z.iso.datetime({ error: 'Data de devolução inválida' }))
    .superRefine((val, ctx) => {
      const selected = new Date(val);
      if (Number.isNaN(selected.getTime())) return;
      // Compara dias civis do campus, independentemente do horário do pedido.
      const days = (Date.parse(campusDate.format(selected)) - Date.parse(campusDate.format(new Date()))) / 86_400_000;
      if (days < 0) ctx.addIssue({ code: 'custom', message: 'A devolução não pode ser anterior à data do pedido' });
      else if (days < 7) ctx.addIssue({ code: 'custom', message: 'A devolução deve ser pelo menos 7 dias após o pedido' });
      if (days > 30) ctx.addIssue({ code: 'custom', message: 'O período de empréstimo não pode exceder 30 dias' });
    }),
  notes: z.string().optional(),
  borrowerEmail: z.string().email('E-mail do solicitante inválido').optional(),
});

export const updateLoanStatusSchema = z.object({
  status: z.nativeEnum(LoanStatus, { message: 'Status inválido' }),
  labObservation: z.string().optional(),
  dueDate: z.string().datetime({ message: 'Data de devolução inválida' }).optional(),
});

export const updateOwnLoanSchema = z.strictObject({
  notes: z.string(),
});

export const loanQuerySchema = z.object({
  status: z.nativeEnum(LoanStatus).optional(),
  page: z.union([z.string(), z.number()]).transform(Number).default(1),
  limit: z.union([z.string(), z.number()]).transform(Number).default(10),
});

export type CreateLoanInput = z.infer<typeof createLoanSchema>;
export type UpdateLoanStatusInput = z.infer<typeof updateLoanStatusSchema>;
export type LoanQueryInput = z.infer<typeof loanQuerySchema>;
