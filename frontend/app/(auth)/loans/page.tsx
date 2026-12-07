"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { formatDate } from "@/lib/utils";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import { api } from "@/lib/api/client";
import { Pagination } from "@/components/shared/Pagination";
import { personalLoansHref, personalLoansPage, personalLoansQuery } from "@/lib/personal-loans";
import type { PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

function LoansLoading() {
  return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando empréstimos…</p>;
}

export default function LoansListPage() {
  return (
    <div>
      <PageHeader title="Meus Empréstimos" />
      <Suspense fallback={<LoansLoading />}><LoansList /></Suspense>
    </div>
  );
}

function LoansList() {
  const params = useSearchParams();
  const router = useRouter();
  const history = params.get("aba") === "historico";
  const page = personalLoansPage(params.get("pagina"));
  const key = personalLoansHref(history, page);
  const [snapshot, setSnapshot] = useState<{ key: string; loans: PaginatedResponse<Loan>; otherTotal: number }>();
  const [failedKey, setFailedKey] = useState<string>();
  const [retry, setRetry] = useState(0);
  const loanUpdate = useLoanUpdate("loans");
  const results = useRef<HTMLElement>(null);
  const data = snapshot?.key === key ? snapshot : undefined;
  const error = failedKey === key;

  useEffect(() => {
    let current = true;
    const status = history ? "history" : "open";
    const otherStatus = history ? "open" : "history";
    Promise.all([
      api.get<PaginatedResponse<Loan>>(`/loans?status=${status}&page=${page}`, { cache: "no-store" }),
      api.get<PaginatedResponse<Loan>>(`/loans?status=${otherStatus}&limit=1`, { cache: "no-store" }),
    ]).then(([loans, other]) => {
      if (!current) return;
      const lastPage = Math.max(1, loans.totalPages);
      if (page > lastPage) {
        router.replace(personalLoansHref(history, lastPage), { scroll: false });
        return;
      }
      setSnapshot({ key, loans, otherTotal: other.total });
      setFailedKey(undefined);
    }).catch(() => { if (current) setFailedKey(key); });
    return () => { current = false; };
  }, [history, key, loanUpdate, page, retry, router]);

  const entries = data?.loans.data ?? [];
  const openTotal = history ? data?.otherTotal : data?.loans.total;
  const historyTotal = history ? data?.loans.total : data?.otherTotal;
  const linkStyle = "inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline";

  return (
    <>
      <nav aria-label="Situação dos empréstimos" className="mb-4 flex flex-wrap border-b border-[var(--color-border)]">
        {[{ isHistory: false, href: "/loans", label: "Em aberto", count: openTotal },
          { isHistory: true, href: "/loans?aba=historico", label: "Histórico", count: historyTotal }
        ].map(tab => (
          <Link key={tab.href} href={tab.href} aria-current={history === tab.isHistory ? "page" : undefined}
            className={`inline-flex min-h-11 items-center border-b-2 px-4 py-2 text-sm font-semibold ${history === tab.isHistory
              ? "border-[var(--color-primary)]"
              : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"}`}>
            {tab.label}{tab.count !== undefined && ` (${tab.count})`}
          </Link>
        ))}
      </nav>

      <section ref={results} tabIndex={-1} aria-label="Resultados dos meus empréstimos"
        className="rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        {error && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar os empréstimos.</p>
            <Button variant="secondary" className="w-auto py-2 text-sm sm:min-w-0" onClick={() => setRetry(value => value + 1)}>
              Tentar novamente
            </Button>
          </div>
        )}
        {!data ? (error ? null : <LoansLoading />) : entries.length === 0 ? (
          <EmptyState title={history ? "Nenhum empréstimo no histórico" : "Nenhum empréstimo em aberto"} />
        ) : (
          <ul aria-label={history ? "Histórico de empréstimos" : "Empréstimos em aberto"}
            className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
            {entries.map(loan => {
              const pathname = `/loans/${encodeURIComponent(loan.id)}`;
              function detailHref(action?: string) {
                const query = personalLoansQuery(history, page);
                if (action) query.set("acao", action);
                return query.size ? `${pathname}?${query}` : pathname;
              }
              return (
                <li key={loan.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm md:grid-cols-[minmax(0,1fr)_10rem_7rem_15rem] md:px-4">
                  <h2 className="min-w-0 break-words font-semibold">
                    {loan.items.map(item => `${item.inventoryItemName} × ${item.quantity}`).join(", ")}
                  </h2>
                  <div className="col-start-1 row-start-2 text-xs tabular-nums text-[var(--color-text-subtle)] md:col-auto md:row-auto md:text-right">
                    {loan.returnedDate ? <>Devolvido em {formatDate(loan.returnedDate)}{loan.returnedLate && " · com atraso"}</>
                      : <>{loan.status === "cancelled" ? "Prazo solicitado: " : "Até "}{displayReturnDay(requestedReturnDay(loan.dueDate))}</>}
                  </div>
                  <div className="col-start-2 row-start-1 justify-self-end md:col-auto md:row-auto">
                    <LoanStatusBadge status={loan.pastDue ? "overdue" : loan.status} />
                  </div>
                  <div className="col-span-2 flex flex-wrap justify-end gap-1 md:col-span-1">
                    <Link href={detailHref()} className={linkStyle}>Ver pedido</Link>
                    {loan.status === "pending" && (
                      <Link href={detailHref("editar")} className={linkStyle}>Editar</Link>
                    )}
                    {loan.status === "in_review" && (
                      <Link href={detailHref("cancelar")} className={linkStyle}>Cancelar pedido</Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {data && (
          <Pagination label="Páginas dos meus empréstimos" page={page} totalPages={data.loans.totalPages}
            onPageChange={next => {
              results.current?.focus();
              router.push(personalLoansHref(history, next), { scroll: false });
            }} />
        )}
      </section>
    </>
  );
}
