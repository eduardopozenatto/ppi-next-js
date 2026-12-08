"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button/Button";
import { EmptyState } from "@/components/shared/EmptyState";
import { api, ApiRequestError } from "@/lib/api/client";
import { displayReturnDay, isWeekday, loanDateAfter, requestedReturnDay } from "@/lib/validations/loan";
import type { PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

const groups = [
  { id: "overdue", label: "Vencidos", empty: "Nenhuma devolução vencida." },
  { id: "today", label: "Hoje", empty: "Nenhuma devolução prevista para hoje." },
  { id: "upcoming", label: "Próximos 7 dias úteis", empty: "Nenhuma devolução prevista nos próximos 7 dias úteis." },
] as const;

export interface ReturnSchedulePosition {
  group: typeof groups[number]["id"];
  page: number;
}

type SchedulePage = PaginatedResponse<Loan>;
type LoadError = "unavailable" | "forbidden";

export function ReturnSchedule({ position, onNavigate, queueUpdate, revision, onOpen, onAccessDenied }: {
  position: ReturnSchedulePosition;
  onNavigate: (position: ReturnSchedulePosition) => void;
  queueUpdate: number;
  revision: number;
  onOpen: (loan: Loan, trigger: HTMLButtonElement) => void;
  onAccessDenied: () => void;
}) {
  const { group, page } = position;
  const endpoint = `/loans/queue/returns?group=${group}&page=${page}`;
  const selectedGroup = groups.find(item => item.id === group);
  const weekend = !isWeekday(loanDateAfter(0));
  const region = useRef<HTMLElement>(null);
  const [attempt, setAttempt] = useState(0);

  const [snapshot, setSnapshot] = useState<{
    endpoint: string;
    data: SchedulePage | null;
    error?: LoadError;
  } | null>(null);
  const currentSnapshot = snapshot?.endpoint === endpoint ? snapshot : null;
  const result = currentSnapshot?.data;

  useEffect(() => {
    let current = true;
    api.get<SchedulePage>(endpoint, { cache: "no-store" })
      .then(data => {
        if (!current) return;
        const lastPage = Math.max(1, data.totalPages);
        if (page > lastPage) {
          onNavigate({ group, page: lastPage });
          return;
        }
        setSnapshot({ endpoint, data });
      })
      .catch(error => {
        if (!current) return;
        if (error instanceof ApiRequestError && (error.statusCode === 401 || error.statusCode === 403)) {
          setSnapshot({ endpoint, data: null, error: "forbidden" });
          onAccessDenied();
        } else {
          setSnapshot(previous => ({
            endpoint,
            data: previous?.endpoint === endpoint ? previous.data : null,
            error: "unavailable",
          }));
        }
      });
    return () => { current = false; };
  }, [attempt, endpoint, group, onAccessDenied, onNavigate, page, queueUpdate, revision]);

  function changePage(nextPage: number) {
    region.current?.focus();
    onNavigate({ group, page: nextPage });
  }

  return (
    <section ref={region} tabIndex={-1} aria-label="Agenda de devoluções"
      className="min-w-0 space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
      <div role="group" aria-label="Prazo de devolução" className="flex flex-wrap gap-2">
        {groups.map(option => (
          <Button key={option.id}
            variant={group === option.id ? "secondary" : "ghost"}
            aria-pressed={group === option.id}
            className="min-h-11 w-auto px-3 py-2 text-sm sm:min-w-0"
            onClick={() => { if (group !== option.id) onNavigate({ group: option.id, page: 1 }); }}>
            {option.id === "today" && weekend ? "Até hoje" : option.label}
          </Button>
        ))}
      </div>

      {currentSnapshot?.error === "forbidden" && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">Seu acesso à agenda de devoluções mudou.</p>
      )}
      {currentSnapshot?.error === "unavailable" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao atualizar a agenda.</p>
          <Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>Tentar novamente</Button>
        </div>
      )}
      {!currentSnapshot && <p role="status">Carregando devoluções…</p>}
      {result && (
        <>
          <p role="status" className="text-sm text-[var(--color-text-subtle)]">
            {result.total} {result.total === 1 ? "empréstimo" : "empréstimos"}
          </p>
          {result.data.length === 0 ? (
            <EmptyState title={group === "today" && weekend ? "Nenhuma devolução prevista até hoje." : selectedGroup?.empty ?? "Nenhuma devolução prevista."} />
          ) : (
            <ul aria-label="Empréstimos da agenda" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
              {result.data.map(loan => (
                <li key={loan.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto_auto] md:px-4">
                  <strong className="break-words font-semibold">{loan.borrowerName}</strong>
                  <span className="col-start-1 row-start-2 break-words text-[var(--color-text-subtle)] md:col-auto md:row-auto">
                    {loan.items.map(item => `${item.quantity} × ${item.inventoryItemName}`).join(", ")}
                  </span>
                  <span className="col-start-1 row-start-3 text-xs tabular-nums text-[var(--color-text-subtle)] md:col-auto md:row-auto md:text-right">
                    Até {displayReturnDay(requestedReturnDay(loan.dueDate))}
                  </span>
                  <Button variant="ghost" aria-haspopup="dialog" aria-label={`Devolver — ${loan.borrowerName}`}
                    onClick={event => onOpen(loan, event.currentTarget)}
                    className="col-start-2 row-span-3 row-start-1 min-h-10 w-auto justify-self-end px-2 py-1.5 text-sm sm:min-w-0 md:col-auto md:row-span-1 md:row-auto">
                    Devolver
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {result.totalPages > 1 && (
            <nav aria-label="Páginas da agenda" className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" className="min-h-11 w-auto py-2 text-sm sm:min-w-0" disabled={page <= 1}
                onClick={() => changePage(page - 1)}>Anterior</Button>
              <span className="whitespace-nowrap text-sm tabular-nums">Página {page} de {result.totalPages}</span>
              <Button variant="secondary" className="min-h-11 w-auto py-2 text-sm sm:min-w-0" disabled={page >= result.totalPages}
                onClick={() => changePage(page + 1)}>Próxima</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
