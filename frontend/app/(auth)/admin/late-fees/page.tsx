"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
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
  equipmentCount: number;
  estimatedCents: number;
  borrowerTotalCents: number;
}

type LateLoanPage = PaginatedResponse<LateLoanEstimate> & { totalEstimatedCents: number };

const stateLabels = { all: "Todas as situações", open: "Em atraso", returned: "Devolvido com atraso" };
type LateLoanState = keyof typeof stateLabels;

export default function LateFeesPage() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState({ search: "", state: "all" as LateLoanState, page: 1 });
  const results = useRef<HTMLElement>(null);
  const [result, setResult] = useState<LateLoanPage | "error" | null>(null);

  useEffect(() => {
    let current = true;
    api.post<LateLoanPage>("/loans/late-fees/search", { ...query, state: query.state === "all" ? undefined : query.state })
      .then(value => {
        if (!current) return;
        const lastPage = Math.max(1, value.totalPages);
        if (query.page > lastPage) setQuery({ ...query, page: lastPage });
        else setResult(value);
      })
      .catch(() => { if (current) setResult("error"); });
    return () => { current = false; };
  }, [query]);

  function load(next: typeof query) {
    setResult(null);
    setQuery(next);
  }

  function goToPage(page: number) {
    results.current?.focus();
    load({ ...query, page });
  }

  return (
    <div>
      <PageHeader title="Atrasos" />
      <form role="search" aria-label="Buscar empréstimos em atraso" className="mb-3 flex flex-wrap items-end gap-3"
        onSubmit={event => { event.preventDefault(); load({ ...query, search: term.trim(), page: 1 }); }}>
        <div className="w-full sm:flex-1 sm:basis-56">
          <Input type="search" label="Solicitante" placeholder="Nome ou e-mail" value={term}
            maxLength={254} onChange={event => setTerm(event.target.value)} />
        </div>
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-auto">
          Situação
          <select value={query.state} onChange={event => load({ ...query, state: event.target.value as LateLoanState, page: 1 })}
            className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            {Object.entries(stateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
          </select>
        </label>
        <Button type="submit">Buscar</Button>
        {(term || query.search || query.state !== "all") && (
          <Button variant="secondary" onClick={() => { setTerm(""); load({ search: "", state: "all", page: 1 }); }}>
            Limpar filtros
          </Button>
        )}
      </form>
      <section ref={results} tabIndex={-1} aria-labelledby="late-results"
        className="min-w-0 border-t border-[var(--color-border)] pt-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <h2 id="late-results" className="font-semibold">Empréstimos em atraso</h2>
        <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
          {stateLabels[query.state]}{query.search && <span className="break-all"> · Busca «{query.search}»</span>}
        </p>
        <p className="mb-3 mt-1 text-sm text-[var(--color-text-subtle)]">Estimativa de R$ 1,00 por equipamento diferente a cada dia útil de atraso. Várias unidades do mesmo equipamento contam uma vez.</p>
        {!result ? <p role="status">Carregando atrasos…</p> : result === "error" ? (
          <div className="space-y-2">
            <p role="alert">Falha ao carregar os atrasos.</p>
            <Button variant="secondary" onClick={() => load({ ...query })}>Tentar novamente</Button>
          </div>
        ) : result.total === 0 ? (
          <EmptyState title="Nenhum atraso encontrado" description="Revise os filtros para ampliar a consulta." />
        ) : (
          <>
            <p role="status" className="mb-2 text-sm tabular-nums">
              {result.total} {result.total === 1 ? "empréstimo" : "empréstimos"} · Total estimado no recorte <strong>{formatCurrency(result.totalEstimatedCents / 100)}</strong>
            </p>
            <div role="region" aria-label="Tabela de atrasos" tabIndex={0}
              className="lab-scroll-x rounded-lg border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
              <table className="w-full min-w-[48rem] text-left text-sm">
                <caption className="sr-only">Empréstimos atrasados e valores estimados</caption>
                <thead className="bg-[var(--color-bg-subtle)]">
                  <tr>
                    <th scope="col" className="px-3 py-2">Solicitante</th>
                    <th scope="col" className="px-3 py-2">Empréstimo</th>
                    {["Vencimento", "Devolução", "Dias úteis", "Equipamentos distintos", "Estimativa", "Total estimado por solicitante"].map(label => (
                      <th key={label} scope="col" className="px-3 py-2 text-right">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {result.data.map(loan => (
                    <tr key={loan.id}>
                      <th scope="row" className="wrap-anywhere px-3 py-2 text-left">
                        {loan.borrowerName}
                        <span className="block wrap-anywhere font-normal text-[var(--color-text-subtle)]">{loan.borrowerEmail}</span>
                      </th>
                      <td className="px-3 py-2 font-mono" title={loan.id}>{loan.id.slice(0, 8)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{displayReturnDay(loan.dueDay)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{loan.returnedDay ? displayReturnDay(loan.returnedDay) : "Em aberto"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{loan.lateDays}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{loan.equipmentCount?.toLocaleString("pt-BR") ?? "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatCurrency(loan.estimatedCents / 100)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatCurrency(loan.borrowerTotalCents / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.totalPages > 1 && (
              <nav aria-label="Páginas dos atrasos" className="mt-4 flex flex-wrap items-center gap-2">
                <Button variant="secondary" className="w-auto sm:min-w-0" disabled={query.page <= 1}
                  onClick={() => goToPage(query.page - 1)}>Anterior</Button>
                <span className="text-sm tabular-nums">Página {query.page} de {result.totalPages}</span>
                <Button variant="secondary" className="w-auto sm:min-w-0" disabled={query.page >= result.totalPages}
                  onClick={() => goToPage(query.page + 1)}>Próxima</Button>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
