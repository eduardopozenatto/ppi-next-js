"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { AdminGate } from "@/components/layout/AdminGate";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { api } from "@/lib/api/client";
import { formatCurrency } from "@/lib/utils";
import { displayReturnDay } from "@/lib/validations/loan";
import type { PaginatedResponse } from "@/types/api";

interface LateLoanEstimate {
  id: string;
  borrowerName: string;
  borrowerEmail: string;
  dueDay: string;
  returnedDay: string | null;
  lateDays: number;
  estimatedCents: number;
  borrowerTotalCents: number;
}

type LateLoanPage = PaginatedResponse<LateLoanEstimate> & { totalEstimatedCents: number };

export default function LateFeesPage() {
  return <AdminGate><LateLoanList /></AdminGate>;
}

function LateLoanList() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState({ search: "", state: "", page: 1 });
  const [result, setResult] = useState<LateLoanPage | "error" | null>(null);

  useEffect(() => {
    let current = true;
    api.post<LateLoanPage>("/loans/late-fees/search", { ...query, state: query.state || undefined })
      .then(value => { if (current) setResult(value); })
      .catch(() => { if (current) setResult("error"); });
    return () => { current = false; };
  }, [query]);

  function load(next: typeof query) {
    setResult(null);
    setQuery(next);
  }

  return (
    <div>
      <PageHeader title="Atrasos" description="Estimativa de R$ 1,00 por dia útil de atraso, por empréstimo." />
      <form role="search" aria-label="Buscar empréstimos em atraso" className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={event => { event.preventDefault(); load({ ...query, search: term.trim(), page: 1 }); }}>
        <div className="w-full">
          <Input type="search" label="Solicitante" placeholder="Nome ou e-mail" value={term}
            maxLength={254} onChange={event => setTerm(event.target.value)} />
        </div>
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-auto">
          Situação
          <select value={query.state} onChange={event => load({ ...query, state: event.target.value, page: 1 })}
            className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3">
            <option value="">Todas</option>
            <option value="open">Em atraso</option>
            <option value="returned">Devolvido com atraso</option>
          </select>
        </label>
        <Button type="submit">Buscar</Button>
        {(term || query.search || query.state) && (
          <Button variant="secondary" onClick={() => { setTerm(""); load({ search: "", state: "", page: 1 }); }}>
            Limpar filtros
          </Button>
        )}
      </form>
      {!result ? <p role="status">Carregando atrasos...</p> : result === "error" ? (
        <div className="space-y-2">
          <p role="alert">Falha ao carregar os atrasos.</p>
          <Button variant="secondary" onClick={() => load({ ...query })}>Tentar novamente</Button>
        </div>
      ) : result.total === 0 ? (
        <EmptyState title="Nenhum atraso encontrado" description="Revise os filtros para ampliar a consulta." />
      ) : (
        <>
          <p role="status" className="mb-2 text-sm">
            {result.total} {result.total === 1 ? "empréstimo" : "empréstimos"} · Total estimado nos filtros: {formatCurrency(result.totalEstimatedCents / 100)}
          </p>
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <caption className="sr-only">Empréstimos atrasados e valores estimados</caption>
              <thead className="bg-[var(--color-bg-subtle)]">
                <tr>
                  {["Solicitante", "Empréstimo", "Vencimento", "Devolução", "Dias úteis", "Estimativa", "Total por solicitante"].map(label => (
                    <th key={label} scope="col" className="px-3 py-2">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {result.data.map(loan => (
                  <tr key={loan.id}>
                    <th scope="row" className="px-3 py-2 text-left">
                      {loan.borrowerName}
                      <span className="block break-all font-normal">{loan.borrowerEmail}</span>
                    </th>
                    <td className="px-3 py-2 font-mono" title={loan.id}>{loan.id.slice(0, 8)}</td>
                    <td className="px-3 py-2">{displayReturnDay(loan.dueDay)}</td>
                    <td className="px-3 py-2">{loan.returnedDay ? displayReturnDay(loan.returnedDay) : "Em aberto"}</td>
                    <td className="px-3 py-2 tabular-nums">{loan.lateDays}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatCurrency(loan.estimatedCents / 100)}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatCurrency(loan.borrowerTotalCents / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.totalPages > 1 && (
            <nav aria-label="Páginas dos atrasos" className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={query.page <= 1}
                onClick={() => load({ ...query, page: query.page - 1 })}>Anterior</Button>
              <span>{query.page} / {result.totalPages}</span>
              <Button variant="secondary" disabled={query.page >= result.totalPages}
                onClick={() => load({ ...query, page: query.page + 1 })}>Próxima</Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
