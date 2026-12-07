"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { displayReturnDay } from "@/lib/validations/loan";
import type { ApiResponse } from "@/types/api";

interface ActivityBucket {
  startDate: string;
  endDate: string;
  label: string;
  requests: number;
  returns: number;
}

interface LoanActivity {
  granularity: "day" | "week" | "month";
  buckets: ActivityBucket[];
  totals: { requests: number; returns: number };
  undatedReturns: number;
}

const groupingLabels = { day: "diário", week: "semanal", month: "mensal" };
const numberLabel = new Intl.NumberFormat("pt-BR");
const requestsColor = "bg-[var(--color-primary)]";
const returnsColor = "border border-[var(--color-text-subtle)] bg-[var(--color-bg-subtle)]";

export function LoanActivityChart({ query }: { query: string }) {
  const [revision, setRevision] = useState(0);
  const key = `${query}#${revision}`;
  const [snapshot, setSnapshot] = useState<{ key: string; data: LoanActivity | "error" } | null>(null);
  const activity = snapshot?.key === key ? snapshot.data : null;

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<LoanActivity>>(`/reports/loans/activity?${query}`, { cache: "no-store" })
      .then(response => { if (current) setSnapshot({ key, data: response.data }); })
      .catch(() => { if (current) setSnapshot({ key, data: "error" }); });
    return () => { current = false; };
  }, [key, query]);

  return (
    <section aria-labelledby="loan-activity-title" className="mb-5 min-w-0 space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
      <div>
        <h2 id="loan-activity-title" className="font-semibold">Solicitações e devoluções</h2>
        <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
          As solicitações entram na data de criação do pedido. As devoluções entram na data da baixa, inclusive quando o pedido foi criado antes do período.
        </p>
      </div>
      {activity === null ? (
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando gráfico…</p>
      ) : activity === "error" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar o gráfico.</p>
          <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>
        </div>
      ) : (
        <ActivitySeries activity={activity} />
      )}
    </section>
  );
}

function ActivitySeries({ activity }: { activity: LoanActivity }) {
  const { buckets, totals, granularity, undatedReturns } = activity;
  const hasEvents = totals.requests > 0 || totals.returns > 0;
  const peak = buckets.reduce((max, bucket) => Math.max(max, bucket.requests, bucket.returns), 0);
  const step = Math.max(1, Math.ceil(peak / 4));
  const ticks = [4 * step, 3 * step, 2 * step, step, 0];
  const mobileInterval = Math.ceil(buckets.length / 7);
  const desktopInterval = Math.ceil(buckets.length / 16);

  return (
    <>
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className={cn("size-3 rounded-sm", requestsColor)} />
          Solicitações <strong>{numberLabel.format(totals.requests)}</strong>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className={cn("size-3 rounded-sm", returnsColor)} />
          Devoluções <strong>{numberLabel.format(totals.returns)}</strong>
        </li>
      </ul>
      {hasEvents ? (
        <figure>
          <figcaption className="mb-1 text-xs text-[var(--color-text-subtle)]">
            Agrupamento {groupingLabels[granularity]} · escala em pedidos
          </figcaption>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <div aria-hidden="true" className="flex h-44 flex-col justify-between text-right text-xs tabular-nums text-[var(--color-text-subtle)]">
              {ticks.map(tick => <span key={tick}>{numberLabel.format(tick)}</span>)}
            </div>
            <div role="region" tabIndex={0} aria-label="Gráfico de barras por período"
              className="min-w-0 overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
              <div aria-hidden="true" className="relative" style={{ minWidth: buckets.length * 28 }}>
                <div className="pointer-events-none absolute inset-x-0 top-0 flex h-44 flex-col justify-between">
                  {ticks.map(tick => <span key={tick} className="border-t border-[var(--color-border)]" />)}
                </div>
                <div className="relative grid auto-cols-fr grid-flow-col">
                  {buckets.map((bucket, index) => {
                    const showMobile = index % mobileInterval === 0;
                    const showDesktop = index % desktopInterval === 0;
                    return (
                      <div key={bucket.startDate}>
                        <div className="flex h-44 items-end justify-center gap-0.5 px-1">
                          <span className={cn("w-2 max-w-[36%] rounded-t-sm sm:w-3", requestsColor)}
                            style={{ height: `${bucket.requests / ticks[0] * 100}%` }} />
                          <span className={cn("w-2 max-w-[36%] rounded-t-sm sm:w-3", bucket.returns > 0 && returnsColor)}
                            style={{ height: `${bucket.returns / ticks[0] * 100}%` }} />
                        </div>
                        <div className="mt-2 h-5 text-center text-[10px] tabular-nums text-[var(--color-text-subtle)] sm:text-xs">
                          <span className={cn(showMobile ? "inline" : "hidden", showDesktop ? "lg:inline" : "lg:hidden")}>
                            {bucket.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </figure>
      ) : (
        <p className="text-sm text-[var(--color-text-subtle)]">Sem solicitações ou devoluções registradas no período.</p>
      )}
      {undatedReturns > 0 && (
        <p className="text-sm text-[var(--color-text-subtle)]">
          {numberLabel.format(undatedReturns)} {undatedReturns === 1
            ? "devolução sem data registrada no histórico fica fora do gráfico."
            : "devoluções sem data registrada no histórico ficam fora do gráfico."}
        </p>
      )}
      {buckets.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer rounded text-sm font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            Ver valores por período
          </summary>
          <div role="region" aria-label="Valores por período" tabIndex={0}
            className="mt-2 max-h-72 overflow-auto rounded border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">Contagem de solicitações e devoluções por período</caption>
              <thead className="sticky top-0 bg-[var(--color-bg-subtle)]">
                <tr>
                  <th scope="col" className="px-2 py-2 text-left">Período</th>
                  <th scope="col" className="px-2 py-2 text-right">Solicitações</th>
                  <th scope="col" className="px-2 py-2 text-right">Devoluções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {buckets.map(bucket => (
                  <tr key={bucket.startDate}>
                    <th scope="row" className="px-2 py-2 text-left font-normal">
                      {displayReturnDay(bucket.startDate)}
                      {bucket.endDate !== bucket.startDate && ` a ${displayReturnDay(bucket.endDate)}`}
                    </th>
                    <td className="px-2 py-2 text-right">{numberLabel.format(bucket.requests)}</td>
                    <td className="px-2 py-2 text-right">{numberLabel.format(bucket.returns)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
