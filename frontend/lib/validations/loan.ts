import { z } from "zod";

const campusDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

export function loanDateAfter(days: number) {
  const date = new Date(campusDate.format(new Date()) + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const newLoanSchema = z.object({
  borrowerName: z.string().min(2, "Nome obrigatório"),
  borrowerEmail: z.string().email("E-mail inválido"),
  itemId: z.string().min(1, "Selecione um item"),
  quantity: z.number().int().min(1).max(99),
  dueDate: z.string({ error: "Informe a data de devolução" }).min(1, "Informe a data de devolução")
    .pipe(z.iso.date({ error: "Informe uma data de devolução válida" }))
    .refine((val) => val >= loanDateAfter(0), { message: "A devolução não pode ser anterior à data do pedido", abort: true })
    .refine((val) => val >= loanDateAfter(7), "A devolução deve ser pelo menos 7 dias após o pedido")
    .refine((val) => val <= loanDateAfter(30), "O período de empréstimo não pode exceder 30 dias"),
  notes: z.string().optional(),
});

export type NewLoanFormValues = z.infer<typeof newLoanSchema>;
