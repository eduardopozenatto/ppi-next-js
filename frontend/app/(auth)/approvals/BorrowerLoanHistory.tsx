"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button/Button";
import { LoanReturnDetails } from "@/components/loans/LoanReturnDetails";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { api } from "@/lib/api/client";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import type { PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

type HistoryResult =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; page: PaginatedResponse<Loan> };

const campusDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

export function BorrowerLoanHistory({ loan, onBack }: { loan: Loan; onBack: () => void }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<HistoryResult>({ status: "loading" });
  const heading = useRef<HTMLHeadingElement>(null);
  const { borrowerId, id } = loan;

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    let current = true;
    api.post<PaginatedResponse<Loan>>("/loans/search", { borrowerId, excludeLoanId: id, page })
      .then(response => {
        if (!current) return;
        const lastPage = Math.max(response.totalPages, 1);
        if (page > lastPage) setPage(lastPage);
        else setResult({ status: "ready", page: response });
      })
      .catch(() => { if (current) setResult({ status: "error" }); });
    return () => { current = false; };
  }, [borrowerId, id, page, retry]);

  function navigate(target: number) {
    heading.current?.focus();
    setResult({ status: "loading" });
    setPage(target);
  }

  return (
    <div>
      <Button variant="ghost" onClick={onBack}>Voltar ao pedido</Button>
      <h2 id="review-title" ref={heading} tabIndex={-1} className="mt-2 text-lg font-semibold">Histórico do solicitante</h2>
      <p className="mt-1 break-words text-sm">{loan.borrowerName} · {loan.borrowerEmail}</p>

      {result.status === "loading" && <p role="status" className="mt-4">Carregando histórico...</p>}
      {result.status === "error" && (
        <div className="mt-4 space-y-2">
          <p role="alert">Falha ao carregar o histórico.</p>
          <Button variant="secondary" onClick={() => {
            heading.current?.focus();
            setResult({ status: "loading" });
            setRetry(value => value + 1);
          }}>Tentar novamente</Button>
        </div>
      )}
      {result.status === "ready" && (
        <>
          {result.page.total === 0 ? (
            <p role="status" className="mt-4">Nenhum outro empréstimo encontrado para este solicitante.</p>
          ) : (
            <>
              <p role="status" className="mt-3 text-sm">
                {result.page.total} {result.page.total === 1 ? "outro empréstimo" : "outros empréstimos"}
                {result.page.totalPages > 1 && ` · Página ${page} de ${result.page.totalPages}`}
              </p>
              <ul aria-label="Histórico de empréstimos" className="mt-2 space-y-2">
                {result.page.data.map(entry => (
                  <li key={entry.id} className="break-words rounded-lg border border-[var(--color-border)] p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <strong>Pedido de {campusDate.format(new Date(entry.loanDate))}</strong>
                      <LoanStatusBadge status={entry.pastDue ? "overdue" : entry.status} />
                    </div>
                    <p className="mt-1">{entry.items.map(item => `${item.quantity} × ${item.inventoryItemName}`).join(", ")}</p>
                    <p>Devolução prevista em {displayReturnDay(requestedReturnDay(entry.dueDate))}</p>
                    {entry.returnedDate && <p>Devolvido em {campusDate.format(new Date(entry.returnedDate))}</p>}
                    <LoanReturnDetails loan={entry} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.page.totalPages > 1 && (
            <nav aria-label="Páginas do histórico" className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => navigate(page - 1)}>Anterior</Button>
              <Button variant="secondary" disabled={page >= result.page.totalPages} onClick={() => navigate(page + 1)}>Próxima</Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
