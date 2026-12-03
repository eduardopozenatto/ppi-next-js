import { z } from "zod";

const campusDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

export function loanDateAfter(days: number, from = new Date()) {
  const date = new Date(campusDate.format(from) + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isWeekday(date: string): boolean {
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  return day >= 1 && day <= 5;
}

export function requestedReturnDay(iso: string) {
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : campusDate.format(new Date(iso));
}

export function displayReturnDay(day: string) {
  return day.split("-").reverse().join("/");
}

export function parseReturnDay(value: string) {
  const parts = /^(\d{2})(\/?)(\d{2})\2(\d{4})$/.exec(value);
  if (!parts) return "";
  const day = parts[4] + "-" + parts[3] + "-" + parts[1];
  return z.iso.date().safeParse(day).success ? day : "";
}

export function approvalDateError(day: string, loanDate: string) {
  if (!day) return "Informe a data de devolução.";
  if (day <= loanDateAfter(0)) return "A data deve ser posterior a hoje. Escolha outra data.";
  if (day < loanDateAfter(7, new Date(loanDate))) return "A devolução deve ser pelo menos 7 dias após o pedido.";
  if (!isWeekday(day)) return "Escolha uma data de segunda a sexta-feira.";
  return "";
}

export function cartDueDate(): Date {
  const date = new Date(loanDateAfter(7) + "T12:00:00Z");
  const day = date.getUTCDay();
  if (day === 6) date.setUTCDate(date.getUTCDate() + 2);
  if (day === 0) date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

export const loanReturnDateSchema = z.string({ error: "Informe a data de devolução" }).min(1, "Informe a data de devolução")
  .transform(parseReturnDay)
  .pipe(z.iso.date({ error: "Informe uma data válida no formato DD/MM/AAAA." }))
  .refine((val) => val >= loanDateAfter(0), { message: "A devolução não pode ser anterior à data do pedido", abort: true })
  .refine((val) => val >= loanDateAfter(7), "A devolução deve ser pelo menos 7 dias após o pedido")
  .refine((val) => val <= loanDateAfter(30), "O período de empréstimo não pode exceder 30 dias")
  .refine(isWeekday, "Escolha uma data de devolução de segunda a sexta-feira");

export const newLoanSchema = z.object({
  borrowerName: z.string().min(2, "Nome obrigatório"),
  borrowerEmail: z.string().email("E-mail inválido"),
  itemId: z.string().min(1, "Selecione um item"),
  quantity: z.number().int().min(1).max(99),
  dueDate: loanReturnDateSchema,
  notes: z.string().optional(),
});

export type NewLoanFormValues = z.infer<typeof newLoanSchema>;
