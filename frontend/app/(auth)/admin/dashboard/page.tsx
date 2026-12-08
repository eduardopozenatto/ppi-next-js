"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { useAuth } from "@/hooks/useAuth";
import { api, ApiRequestError } from "@/lib/api/client";
import { displayReturnDay } from "@/lib/validations/loan";
import type { ApiResponse } from "@/types/api";

type Equipment = { items: string[]; extraItems: number };
type ReturnGroup = "overdue" | "today" | "upcoming";
type Summary = {
  updatedAt: string;
  referenceDay: string;
  awaitingDecisionCount: number;
  queue: {
    pending: number;
    inReview: number;
    oldest: (Equipment & { id: string; status: "pending" | "in_review"; createdAt: string })[];
  };
  returns: Record<ReturnGroup, number> & {
    upcomingEnd: string;
    sample: (Equipment & { id: string; group: ReturnGroup; dueDay: string })[];
  };
  stock: {
    empty: number;
    oneLeft: number;
    quarantined: number;
    sample: { id: string; name: string; availableQuantity: number; quarantinedQuantity: number }[];
  };
  demand: {
    range: { startDate: string; endDate: string };
    ranking: { itemId: string; itemName: string; requestCount: number }[];
  };
};

const campusTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
});
const returnLabel = { overdue: "Em atraso", today: "Faixa de hoje", upcoming: "Próximo prazo" };
const muted = "text-sm text-[var(--color-text-subtle)]";
const dividedList = "mt-3 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]";
const alertColor = "text-[var(--color-danger)]";

function Block({ title, id, href, link, children }: {
  title: string; id: string; href?: string; link?: string; children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-lg border border-[var(--color-border)] p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-base font-semibold">{title}</h2>
        {href && (
          <Link href={href} className="rounded-sm text-sm font-semibold text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            {link}
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function EquipmentLabel({ items, extraItems }: Equipment) {
  return (
    <span className="min-w-0 wrap-anywhere text-sm font-medium">
      {items.length ? items.join(", ") : "Sem equipamento informado"}
      {extraItems > 0 && <span className={muted}> e mais {extraItems}</span>}
    </span>
  );
}

function waitingTime(created: string, updated: string) {
  const hours = Math.max(0, Math.floor((Date.parse(updated) - Date.parse(created)) / 3_600_000));
  if (hours === 0) return "Há menos de 1 h";
  if (hours < 24) return `Há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Há 1 dia" : `Há ${days} dias`;
}

export default function OperationalDashboardPage() {
  const { user, refreshUser } = useAuth();
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const loanUpdate = useLoanUpdate("queue");
  const ready = !!user && !user.mustChangePassword && !user.mustCompleteProfile;

  useEffect(() => {
    if (!ready) return;
    let current = true;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await api.get<ApiResponse<Summary>>("/dashboard/summary", { cache: "no-store" });
        if (!current) return;
        setSummary(data);
        setError(false);
      } catch (requestError) {
        if (!current) return;
        setError(true);
        if (requestError instanceof ApiRequestError &&
            (requestError.statusCode === 401 || requestError.statusCode === 403)) {
          setSummary(undefined);
          void refreshUser();
        }
      } finally {
        if (current) setLoading(false);
      }
    }, 250);

    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [ready, user?.id, loanUpdate, attempt, refreshUser]);

  if (!ready) return null;

  const { aprovar_emprestimos, manipular_estoque, gerar_relatorios } = user.userPermissions;
  const metrics = summary ? [
    { label: "Devoluções em atraso", value: summary.returns.overdue, urgent: true },
    { label: "Pedidos a decidir", value: summary.awaitingDecisionCount },
    { label: "Itens sem saldo", value: summary.stock.empty, urgent: true },
    { label: "Devoluções na faixa de hoje", value: summary.returns.today },
  ] : [];

  return (
    <div>
      <PageHeader title="Painel operacional" actions={
        <Button variant="secondary" className="min-h-11 w-auto sm:min-w-0" aria-disabled={loading}
          onClick={() => {
            if (loading) return;
            setLoading(true);
            setAttempt(value => value + 1);
          }}>
          {loading ? "Atualizando…" : error ? "Tentar novamente" : "Atualizar painel"}
        </Button>
      } />

      <div role="status" className={`mb-4 space-y-1 ${muted}`}>
        {summary && <p>Atualizado em <time dateTime={summary.updatedAt}>{campusTime.format(new Date(summary.updatedAt))}</time> (horário de Brasília)</p>}
        {error && <p className={alertColor}>{summary
          ? "Não foi possível atualizar. Os dados exibidos são da última consulta bem-sucedida."
          : "Não foi possível carregar o painel."}</p>}
        {!summary && !error && <p>Carregando indicadores…</p>}
      </div>

      {summary && (
        <>
          <dl aria-label="Indicadores do turno" className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] xl:grid-cols-4">
            {metrics.map(({ label, value, urgent }) => (
              <div key={label} className="flex min-w-0 flex-col justify-between gap-1 bg-[var(--color-bg-subtle)] px-3 py-2.5 sm:px-4">
                <dt className={muted}>{label}</dt>
                <dd className={`text-2xl font-semibold tabular-nums ${urgent && value > 0 ? alertColor : ""}`}>{value}</dd>
              </div>
            ))}
          </dl>

          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Block title="Fila de pedidos" id="operational-queue"
              href={aprovar_emprestimos ? "/approvals?status=awaiting_decision" : undefined} link="Ver pedidos">
              <p className={`mt-1 tabular-nums ${muted}`}>{summary.queue.pending} pendentes · {summary.queue.inReview} em análise</p>
              {summary.queue.oldest.length ? (
                <ul aria-label="Até cinco pedidos mais antigos" className={dividedList}>
                  {summary.queue.oldest.map(loan => (
                    <li key={loan.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                      <EquipmentLabel {...loan} />
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <LoanStatusBadge status={loan.status} />
                        <span className={`tabular-nums ${muted}`}>{waitingTime(loan.createdAt, summary.updatedAt)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className={`mt-3 ${muted}`}>Nenhum pedido aguarda decisão.</p>}
            </Block>

            <Block title="Agenda de devoluções" id="operational-returns"
              href={aprovar_emprestimos ? "/approvals?view=returns" : undefined} link="Abrir agenda">
              <p className={`mt-1 tabular-nums ${muted}`}>
                {summary.returns.upcoming} nos próximos 7 dias úteis, até {displayReturnDay(summary.returns.upcomingEnd)}
              </p>
              {summary.returns.sample.length ? (
                <ul aria-label="Até cinco devoluções por prazo" className={dividedList}>
                  {summary.returns.sample.map(loan => (
                    <li key={loan.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                      <EquipmentLabel {...loan} />
                      <span className={`text-sm tabular-nums ${loan.group === "overdue" ? alertColor : "text-[var(--color-text-subtle)]"}`}>
                        {returnLabel[loan.group]} · <time dateTime={loan.dueDay}>{displayReturnDay(loan.dueDay)}</time>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className={`mt-3 ${muted}`}>Nenhuma devolução na agenda deste período.</p>}
            </Block>

            <Block title="Estoque em atenção" id="operational-stock"
              href={manipular_estoque ? "/inventory" : undefined} link="Abrir estoque">
              <p className={`mt-1 tabular-nums ${muted}`}>{summary.stock.oneLeft} com uma unidade disponível</p>
              {summary.stock.quarantined > 0 && (
                <p className="mt-1 text-sm font-medium tabular-nums text-[var(--color-warning)]">
                  Unidades em quarentena · {summary.stock.quarantined}
                </p>
              )}
              {summary.stock.sample.length ? (
                <ul aria-label="Até cinco itens com saldo zero ou um" className={dividedList}>
                  {summary.stock.sample.map(item => (
                    <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                      <span className="min-w-0 wrap-anywhere text-sm font-medium">{item.name}</span>
                      <span className={`text-sm tabular-nums ${item.availableQuantity === 0 ? alertColor : "text-[var(--color-text-subtle)]"}`}>
                        Saldo {item.availableQuantity}{item.quarantinedQuantity > 0 && ` · Quarentena ${item.quarantinedQuantity}`}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className={`mt-3 ${muted}`}>Nenhum item ativo com saldo zero ou um.</p>}
            </Block>

            <Block title="Itens mais solicitados" id="operational-demand"
              href={gerar_relatorios ? "/admin/reports" : undefined} link="Abrir relatórios">
              <p className={`mt-1 ${muted}`}>
                {displayReturnDay(summary.demand.range.startDate)} a {displayReturnDay(summary.demand.range.endDate)} · Pedidos ativos, em atraso e devolvidos
              </p>
              {summary.demand.ranking.length ? (
                <ol className={dividedList}>
                  {summary.demand.ranking.map(item => (
                    <li key={item.itemId} className="space-y-1.5 py-2">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 wrap-anywhere font-medium">{item.itemName}</span>
                        <span className="shrink-0 tabular-nums">{item.requestCount} {item.requestCount === 1 ? "pedido" : "pedidos"}</span>
                      </div>
                      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[var(--color-bg-subtle)]">
                        <div className="h-full rounded-full bg-[var(--color-primary)]"
                          style={{ width: `${item.requestCount / summary.demand.ranking[0].requestCount * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ol>
              ) : <p className={`mt-3 ${muted}`}>Nenhum pedido elegível no período.</p>}
            </Block>
          </div>
        </>
      )}
    </div>
  );
}
