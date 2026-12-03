import type { Loan } from "@/types/loan";

export function LoanReturnDetails({ loan }: { loan: Loan }) {
  if (loan.status !== "returned") return null;

  return (
    <div className="mt-3 space-y-1 break-words text-sm">
      <p className="font-medium">Condição na devolução</p>
      <p>
        {loan.returnCondition === "damaged" ? "Material danificado"
          : loan.returnCondition === "normal" ? "Sem danos registrados"
            : "Condição não registrada"}
        {loan.returnedLate && " · Devolvido com atraso"}
      </p>
      {loan.returnObservation && <p className="whitespace-pre-wrap">{loan.returnObservation}</p>}
    </div>
  );
}
