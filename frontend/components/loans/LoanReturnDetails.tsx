import type { Loan } from "@/types/loan";

export function LoanReturnDetails({ loan }: { loan: Loan }) {
  if (loan.status !== "returned") return null;
  const damagedItems = loan.items.filter(item => (item.damagedQuantity ?? 0) > 0);

  return (
    <div className="mt-3 space-y-1 break-words text-sm">
      <p className="font-medium">Condição na devolução</p>
      <p>
        {loan.returnCondition === "damaged" ? "Material danificado"
          : loan.returnCondition === "normal" ? "Sem danos registrados"
            : "Condição não registrada"}
        {loan.returnedLate && " · Devolvido com atraso"}
      </p>
      {damagedItems.length > 0 && (
        <ul aria-label="Unidades danificadas na devolução" className="list-inside list-disc">
          {damagedItems.map(item => (
            <li key={item.id ?? item.inventoryItemId ?? item.inventoryItemName}>{item.inventoryItemName} · {item.damagedQuantity} com dano</li>
          ))}
        </ul>
      )}
      {loan.returnObservation && <p className="whitespace-pre-wrap">{loan.returnObservation}</p>}
    </div>
  );
}
