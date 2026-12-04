"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { useUnreadNotifications } from "@/contexts/NotificationsContext";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api/client";
import { formatDate } from "@/lib/utils";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import type { PaginatedResponse } from "@/types/api";
import type { Loan, LoanStatus } from "@/types/loan";

const linkStyle = "text-sm font-semibold text-[var(--color-primary)] hover:underline";
const statusPriority: Record<LoanStatus, number> = {
  overdue: 0, pending: 1, in_review: 1, active: 2, returned: 3, cancelled: 3,
};

function displayedStatus(loan: Loan) {
  return loan.pastDue ? "overdue" : loan.status;
}

function NotificationsShortcut() {
  const { data, error, retry } = useUnreadNotifications();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href="/notifications" className={linkStyle}>
        Notificações{data ? ` (${data} não lidas)` : ""}
      </Link>
      {error && (
        <Button variant="ghost" className="w-auto px-2 py-1 text-sm sm:min-w-0" onClick={retry}>
          Atualizar contador
        </Button>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const loanUpdate = useLoanUpdate("loans");
  const [loans, setLoans] = useState<{ recent: Loan[]; pending: number }>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const [recent, pending] = await Promise.all([
          api.get<PaginatedResponse<Loan>>("/loans?limit=4", { cache: "no-store" }),
          api.get<PaginatedResponse<Loan>>("/loans?status=awaiting_decision&limit=1", { cache: "no-store" }),
        ]);
        if (!current) return;
        setLoans({
          recent: recent.data.sort((a, b) => statusPriority[displayedStatus(a)] - statusPriority[displayedStatus(b)]),
          pending: pending.total,
        });
        setError(false);
      } catch {
        if (current) setError(true);
      }
    }

    void load();
    return () => { current = false; };
  }, [attempt, loanUpdate, user?.id]);

  const canReadItems = user?.userPermissions?.ver_itens === true;
  const canReadNotifications = user?.userPermissions?.ver_notificacoes === true;

  return (
    <div>
      <PageHeader title="Painel" />
      <section aria-labelledby="recent-loans">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 pb-3">
          <div>
            <h2 id="recent-loans" className="text-lg font-semibold">Meus empréstimos recentes</h2>
            {!!loans?.pending && (
              <p className="mt-0.5 text-sm text-[var(--color-text-subtle)]">
                {loans.pending === 1 ? "1 pedido aguarda decisão" : `${loans.pending} pedidos aguardam decisão`}
              </p>
            )}
          </div>
          <Link href="/loans" className={linkStyle}>Ver meus empréstimos</Link>
        </div>
        {error && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p role="status">Falha ao atualizar os empréstimos.</p>
            <Button variant="secondary" className="w-auto px-3 py-2 text-sm sm:min-w-0" onClick={() => setAttempt(value => value + 1)}>
              Tentar novamente
            </Button>
          </div>
        )}
        {!loans && !error && <p role="status" className="py-4 text-sm">Carregando empréstimos…</p>}
        {loans && (
          loans.recent.length === 0 ? (
            <p className="border-t border-[var(--color-border)] py-4 text-sm text-[var(--color-text-subtle)]">
              Você ainda não tem empréstimos.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
              {loans.recent.map(loan => (
                <li key={loan.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <Link href={`/loans/${encodeURIComponent(loan.id)}`} className={`${linkStyle} min-w-0 break-words`}>
                    {loan.items.map(item => item.inventoryItemName).join(", ") || "Abrir empréstimo"}
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <span className="text-sm tabular-nums text-[var(--color-text-subtle)]">
                      {loan.returnedDate
                        ? `Devolvido em ${formatDate(loan.returnedDate)}`
                        : `${loan.status === "cancelled" ? "Prazo solicitado" : "Devolução prevista"} · ${displayReturnDay(requestedReturnDay(loan.dueDate))}`}
                    </span>
                    <LoanStatusBadge status={displayedStatus(loan)} />
                  </div>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      {(canReadItems || canReadNotifications) && (
        <nav aria-label="Atalhos do painel" className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[var(--color-border)] pt-4">
          {canReadItems && <Link href="/items" className={linkStyle}>Buscar itens</Link>}
          {canReadNotifications && <NotificationsShortcut />}
        </nav>
      )}
    </div>
  );
}
