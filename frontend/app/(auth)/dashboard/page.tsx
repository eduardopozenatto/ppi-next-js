"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
import { formatDate } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { useUnreadNotifications } from "@/contexts/NotificationsContext";
import { useAuth } from "@/hooks/useAuth";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

interface DashboardStats {
  activeLoans: number;
  pendingLoans: number;
  totalAvailable: number | null;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const loanUpdate = useLoanUpdate("loans");
  const unreadNotifications = useUnreadNotifications();
  const canReadReports = user?.userPermissions?.gerar_relatorios === true;
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentLoans, setRecentLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const [loansRes, active, pending, inventoryRes] = await Promise.all([
          api.get<PaginatedResponse<Loan>>("/loans?limit=4"),
          api.get<PaginatedResponse<Loan>>("/loans?status=active&limit=1"),
          api.get<PaginatedResponse<Loan>>("/loans?status=awaiting_decision&limit=1"),
          canReadReports
            ? api.get<ApiResponse<{ summary: { availableQuantity: number } }>>("/reports/inventory").catch(() => null)
            : Promise.resolve(null),
        ]);

        if (!current) return;
        setStats({
          activeLoans: active.total,
          pendingLoans: pending.total,
          totalAvailable: inventoryRes?.data.summary.availableQuantity ?? null,
        });
        setRecentLoans(loansRes.data);
      } catch {
        // Silently fail — stats will remain null (show loading/empty)
      } finally {
        if (current) setLoading(false);
      }
    }
    load();
    return () => { current = false; };
  }, [canReadReports, loanUpdate]);

  if (loading) {
    return (
      <div>
        <PageHeader title="Painel" description="Acompanhe seus empréstimos e notificações." />
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)]" />
          ))}
        </div>
      </div>
    );
  }

  const statCards = [
    { label: "Empréstimos ativos", value: String(stats?.activeLoans ?? 0), href: "/loans" },
    { label: "Pedidos pendentes", value: String(stats?.pendingLoans ?? 0), href: "/loans" },
    { label: "Itens disponíveis", value: String(stats?.totalAvailable ?? "—"), href: "/items" },
    { label: "Notificações novas", value: String(unreadNotifications.data ?? "—"), href: "/notifications" },
  ];

  return (
    <div>
      <PageHeader
        title="Painel"
        description="Acompanhe seus empréstimos e notificações."
      />

      {unreadNotifications.error && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Falha ao atualizar o contador de notificações.</span>
          <button type="button" className="text-[var(--color-primary)] underline" onClick={unreadNotifications.retry}>
            Tentar novamente
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] xl:grid-cols-4">
        {statCards.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="group bg-[var(--color-bg)] p-4 hover:bg-[var(--color-bg-subtle)] focus-visible:-outline-offset-2"
          >
            <p className="text-sm font-medium text-[var(--color-text-subtle)] group-hover:underline">{s.label}</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">{s.value}</p>
          </Link>
        ))}
      </div>

      <section className="mt-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 sm:p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold text-[var(--color-text)]">Empréstimos recentes</h2>
          <Link href="/loans" className="text-sm font-semibold text-[var(--color-primary)] hover:underline">
            Ver todos
          </Link>
        </div>
        <ul className="divide-y divide-[var(--color-border)]">
          {recentLoans.map((loan) => (
            <li key={loan.id} className="flex flex-col gap-1 py-4 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-[var(--color-text)]">{loan.borrowerName}</p>
                <p className="text-sm text-[var(--color-text-subtle)]">
                  {loan.items.map((i) => i.inventoryItemName).join(", ")}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[var(--color-text-subtle)]">
                  Devolução prevista · {formatDate(loan.dueDate)}
                </span>
                <Link
                  href={`/loans/${loan.id}`}
                  className="text-sm font-semibold text-[var(--color-primary)] hover:underline"
                >
                  Abrir
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
