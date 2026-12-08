"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { displayReturnDay } from "@/lib/validations/loan";
import type { ApiResponse } from "@/types/api";

export type ActivitySelection = { event: "requests" | "returns"; startDate: string; endDate: string };
type ActivityControls = {
  selection: ActivitySelection | null;
  onSelect: (value: ActivitySelection) => void;
};
const seriesLabels = { requests: "Solicitações", returns: "Devoluções" } as const;
const events = ["requests", "returns"] as const;
const activeButton = "rounded border border-[var(--color-border)] px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] aria-pressed:border-[var(--color-primary)] aria-pressed:bg-[var(--color-bg-subtle)]";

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

export function LoanActivityChart({ query, ...controls }: { query: string } & ActivityControls) {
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
        <h2 id="loan-activity-title" tabIndex={-1} className="rounded font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">Solicitações e devoluções</h2>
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
        <ActivitySeries activity={activity} {...controls} />
      )}
    </section>
  );
}

function ActivitySeries({ activity, selection, onSelect }: { activity: LoanActivity } & ActivityControls) {
  const [visible, setVisible] = useState({ requests: true, returns: true });
  const visibleEvents = events.filter(event => visible[event]);
  function point(bucket: ActivityBucket, event: ActivitySelection["event"]) {
    const start = displayReturnDay(bucket.startDate);
    const end = displayReturnDay(bucket.endDate);
    return {
      label: `${seriesLabels[event]} · ${start === end ? start : `${start} a ${end}`} · ${numberLabel.format(bucket[event])}`,
      selected: selection?.event === event && selection.startDate === bucket.startDate && selection.endDate === bucket.endDate,
      select: () => onSelect({ event, startDate: bucket.startDate, endDate: bucket.endDate }),
    };
  }
  const { buckets, totals, granularity, undatedReturns } = activity;
  const hasEvents = totals.requests > 0 || totals.returns > 0;
  const peak = buckets.reduce((max, bucket) => Math.max(max, bucket.requests, bucket.returns), 0);
  const step = Math.max(1, Math.ceil(peak / 4));
  const ticks = [4 * step, 3 * step, 2 * step, step, 0];
  const mobileInterval = Math.ceil(buckets.length / 7);
  const desktopInterval = Math.ceil(buckets.length / 16);

  return (
    <>
      <div role="group" aria-label="Séries da atividade" className="flex flex-wrap gap-2">
        {events.map(event => (
          <button key={event} type="button" className={activeButton} aria-pressed={visible[event]}
            onClick={() => setVisible(value => ({ ...value, [event]: !value[event] }))}>
            <span aria-hidden="true" className={cn("mr-2 inline-block size-3 rounded-sm", event === "requests" ? requestsColor : returnsColor)} />
            {seriesLabels[event]} <strong className="tabular-nums">{numberLabel.format(totals[event])}</strong>
          </button>
        ))}
      </div>
      {hasEvents && visibleEvents.length > 0 ? (
        <figure>
          <figcaption className="mb-1 text-xs text-[var(--color-text-subtle)]">
            Agrupamento {groupingLabels[granularity]} · selecione uma barra para abrir os registros
          </figcaption>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <div aria-hidden="true" className="flex h-44 flex-col justify-between text-right text-xs tabular-nums text-[var(--color-text-subtle)]">
              {ticks.map(tick => <span key={tick}>{numberLabel.format(tick)}</span>)}
            </div>
            <div role="region" tabIndex={0} aria-label="Gráfico de barras por período"
              className="min-w-0 overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
              <div className="relative" style={{ minWidth: buckets.length * (visibleEvents.length * 44) }}>
                <div className="pointer-events-none absolute inset-x-0 top-0 flex h-44 flex-col justify-between">
                  {ticks.map(tick => <span key={tick} className="border-t border-[var(--color-border)]" />)}
                </div>
                <div className="relative grid auto-cols-fr grid-flow-col">
                  {buckets.map((bucket, index) => {
                    const showMobile = index % mobileInterval === 0;
                    const showDesktop = index % desktopInterval === 0;
                    return (
                      <div key={bucket.startDate}>
                        <div className="flex h-44 items-end justify-center gap-0.5">
                          {visibleEvents.map(event => {
                            const control = point(bucket, event);
                            return (
                              <button key={event} type="button" aria-label={control.label} title={control.label}
                                aria-pressed={control.selected} tabIndex={bucket[event] > 0 ? 0 : -1}
                                onClick={control.select}
                                className="flex h-full min-w-0 flex-1 items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-pressed:bg-[var(--color-primary)]/10">
                                <span aria-hidden="true" className={cn("w-3 rounded-t-sm", event === "requests" ? requestsColor : returnsColor)}
                                  style={{ height: bucket[event] === 0 ? 0 : `${bucket[event] / ticks[0] * 100}%` }} />
                              </button>
                            );
                          })}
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
        <p className="text-sm text-[var(--color-text-subtle)]">{hasEvents ? "Selecione uma série para exibir o gráfico." : "Sem solicitações ou devoluções registradas no período."}</p>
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
                    {events.map(event => {
                      const control = point(bucket, event);
                      return (
                        <td key={event} className="px-2 py-2 text-right">
                          <button className={activeButton} type="button" aria-label={control.label} aria-pressed={control.selected} onClick={control.select}>
                            {numberLabel.format(bucket[event])}
                          </button>
                        </td>
                      );
                    })}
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
