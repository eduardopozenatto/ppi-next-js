"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";
import { LoanActivityChart, type ActivitySelection } from "./LoanActivityChart";
import { ReportExport, ReportLoanTable, ReportStockTable } from "./ReportDetailTable";
import { InventoryDemandPanels, LowStockPanel, type LowStock } from "./InventoryDemandPanels";
import {
  readReportPeriod, reportRangeLabel, ReportPeriodFilter, reportSelectClass,
  type DateRange, type ReportPeriod,
} from "./ReportPeriodFilter";

const views = { estoque: "Estoque", emprestimos: "Empréstimos", demanda: "Demanda" } as const;
type View = keyof typeof views;
const campusTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});

interface InventoryReport {
  snapshotAt: string;
  summary: { totalItems: number; availableQuantity: number; totalUsers: number; activeUsers: number };
  itemsByCategory: Array<{ categoryId: string; categoryName: string; totalQuantity: number; availableQuantity: number }>;
  lowStock?: LowStock;
}

interface LoansReport {
  range: DateRange | null;
  summary: { totalLoans: number; activeLoans: number; overdueLoans: number };
}

function updateFilters(values: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export default function AdminReportsPage() {
  return <Suspense fallback={<PageHeader title="Relatórios" />}><ReportViews /></Suspense>;
}

function ReportViews() {
  const params = useSearchParams();
  const selected = params.get("view");
  const view: View = selected === "emprestimos" || selected === "demanda" ? selected : "estoque";
  const period = readReportPeriod(params);
  const query = new URLSearchParams(period).toString();
  const category = (params.get("categoryId") ?? "").trim();
  const categoryId = category.length <= 128 ? category : "";
  const pageParam = Number(params.get("page"));
  const page = Number.isInteger(pageParam) && pageParam > 0 && pageParam <= 1_000_000 ? pageParam : 1;
  const stockTrigger = useRef<HTMLButtonElement>(null);
  const [activityPoint, setActivityPoint] = useState<{ query: string; value: ActivitySelection }>();
  const [stockCategory, setStockCategory] = useState("");
  const [stockOrder, setStockOrder] = useState<"balance" | "name">("balance");
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [inventory, setInventory] = useState<{ key: string; data: InventoryReport | "error" }>();
  const [summary, setSummary] = useState<{ key: string; data: LoansReport | "error" }>();

  const inventoryEndpoint = view === "emprestimos" ? null
    : `/reports/inventory?includeDemand=false${view === "estoque" ? "&includeLowStock=counts" : ""}`;
  const inventoryKey = `${inventoryEndpoint}#${inventoryRevision}`;
  const inventoryResult = inventory?.key === inventoryKey ? inventory.data : null;
  const invReport = inventoryResult === "error" ? null : inventoryResult;
  const summaryKey = `${query}#${summaryRevision}`;
  const summaryResult = view === "emprestimos" && summary?.key === summaryKey ? summary.data : null;
  const loansReport = summaryResult === "error" ? null : summaryResult;
  const range = loansReport?.range;
  const rangeLabel = reportRangeLabel(range ?? null);
  // Usar as datas resolvidas pela API para evitar recortes distintos na virada do dia.
  const resolvedQuery = range ? new URLSearchParams({ period: "custom", ...range }).toString() : "period=all";
  const selection = activityPoint?.query === resolvedQuery ? activityPoint.value : null;
  const loanDetailQuery = selection ? new URLSearchParams({ period: "custom", ...selection }).toString() : resolvedQuery;
  const detailLabel = selection
    ? `${selection.event === "returns" ? "Devoluções pela data da baixa" : "Solicitações pela data de criação"} · ${reportRangeLabel(selection)}`
    : `Pedidos pela data de criação · ${rangeLabel}`;
  const selectedStock = invReport?.itemsByCategory.find(row => row.categoryId === stockCategory);
  const stockParams = selectedStock ? new URLSearchParams({ categoryId: selectedStock.categoryId }).toString() : "";

  useEffect(() => {
    if (!inventoryEndpoint) return;
    let current = true;
    api.get<ApiResponse<InventoryReport>>(inventoryEndpoint, { cache: "no-store" })
      .then(({ data }) => { if (current) setInventory({ key: inventoryKey, data }); })
      .catch(() => { if (current) setInventory({ key: inventoryKey, data: "error" }); });
    return () => { current = false; };
  }, [inventoryEndpoint, inventoryKey]);

  useEffect(() => {
    if (view !== "emprestimos") return;
    let current = true;
    api.get<ApiResponse<LoansReport>>(`/reports/loans?${query}`, { cache: "no-store" })
      .then(({ data }) => { if (current) setSummary({ key: summaryKey, data }); })
      .catch(() => { if (current) setSummary({ key: summaryKey, data: "error" }); });
    return () => { current = false; };
  }, [query, summaryKey, view]);

  function applyPeriod(value: ReportPeriod) {
    setActivityPoint(undefined);
    updateFilters({
      period: value.period,
      startDate: value.period === "custom" ? value.startDate : null,
      endDate: value.period === "custom" ? value.endDate : null,
      page: null,
    });
  }

  function goToPage(nextPage: number) {
    updateFilters({ page: nextPage === 1 ? null : String(nextPage) });
  }

  function selectActivity(value: ActivitySelection) {
    setActivityPoint({ query: resolvedQuery, value });
    goToPage(1);
  }

  const categoryOptions = [...(invReport?.itemsByCategory ?? [])]
    .sort((a, b) => a.categoryName.localeCompare(b.categoryName, "pt-BR"));
  const orderedStock = stockOrder === "name" ? categoryOptions : [...categoryOptions].sort((a, b) => a.availableQuantity - b.availableQuantity);
  const maxStock = Math.max(1, ...orderedStock.map(row => row.totalQuantity));
  const demandParams = new URLSearchParams(query);
  if (categoryId) demandParams.set("categoryId", categoryId);

  return (
    <div>
      <PageHeader title="Relatórios" />
      <div role="group" aria-label="Tipo de relatório" className="mb-5 flex flex-wrap border-b border-[var(--color-border)]">
        {(Object.keys(views) as View[]).map(value => (
          <button key={value} type="button" aria-pressed={view === value}
            onClick={() => {
              if (value === view) return;
              setActivityPoint(undefined);
              setStockCategory("");
              updateFilters({ view: value, page: null });
            }}
            className={`min-h-11 border-b-2 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] sm:px-4 ${view === value
              ? "border-[var(--color-primary)]" : "border-transparent text-[var(--color-text-subtle)]"}`}>
            {views[value]}
          </button>
        ))}
      </div>

      {view === "demanda" && (
        <InventoryDemandPanels query={demandParams.toString()} filters={
          <>
            <ReportPeriodFilter applied={period} onApply={applyPeriod}>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                Categoria da demanda
                <select id="report-category" value={categoryId} onChange={event => updateFilters({ categoryId: event.target.value, page: null })}
                  className={reportSelectClass}>
                  <option value="">Todas as categorias</option>
                  {categoryId && !categoryOptions.some(option => option.categoryId === categoryId) && (
                    <option value={categoryId}>Categoria do link</option>
                  )}
                  {categoryOptions.map(option => (
                    <option key={option.categoryId} value={option.categoryId}>{option.categoryName}</option>
                  ))}
                </select>
              </label>
            </ReportPeriodFilter>
            {inventoryResult === "error" && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar as categorias.</p>
                <Button variant="secondary" onClick={() => setInventoryRevision(value => value + 1)}>Recarregar categorias</Button>
              </div>
            )}
          </>
        } />
      )}

      {view === "estoque" && (
        <div className="min-w-0 space-y-5">
          <section aria-labelledby="report-categories" className="space-y-3">
            <h2 id="report-categories" className="font-semibold">Posição atual do estoque</h2>
            {invReport && (
              <>
                <p className="text-sm text-[var(--color-text-subtle)]">
                  Consultado em <time dateTime={invReport.snapshotAt}>{campusTime.format(new Date(invReport.snapshotAt))}</time> (horário de Brasília). Inclui itens ativos e inativos.
                </p>
                <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm tabular-nums">
                  <div className="flex gap-1.5"><dt>Total de itens</dt><dd className="font-semibold">{invReport.summary.totalItems}</dd></div>
                  <div className="flex gap-1.5"><dt>Unidades disponíveis</dt><dd className="font-semibold">{invReport.summary.availableQuantity}</dd></div>
                  <div className="flex gap-1.5"><dt>Usuários</dt><dd className="font-semibold">{invReport.summary.totalUsers} ({invReport.summary.activeUsers} ativos)</dd></div>
                </dl>
                <p className="text-xs text-[var(--color-text-subtle)]">Um item pode aparecer em mais de uma categoria. Os totais gerais contam cada item uma vez.</p>
                <label className="block max-w-xs text-sm font-medium">
                  Ordenar categorias
                  <select className={reportSelectClass} value={stockOrder} onChange={event => setStockOrder(event.target.value === "name" ? "name" : "balance")}>
                    <option value="balance">Menor saldo primeiro</option>
                    <option value="name">Nome da categoria</option>
                  </select>
                </label>
                {orderedStock.length === 0 ? <p className="text-sm">Sem dados de estoque.</p> : (
                  <ul aria-label="Saldo por categoria" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
                    {orderedStock.map(row => (
                      <li key={row.categoryId}>
                        <button type="button" aria-pressed={row.categoryId === stockCategory}
                          onClick={event => { stockTrigger.current = event.currentTarget; setStockCategory(row.categoryId); }}
                          className="block w-full px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-pressed:bg-[var(--color-bg-subtle)]">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                            <span className="min-w-0 wrap-anywhere font-medium">{row.categoryName}</span>
                            <span className="tabular-nums text-[var(--color-text-subtle)]">{row.availableQuantity} disponíveis de {row.totalQuantity} unidades</span>
                          </span>
                          <span aria-hidden="true" className="relative mt-1.5 block h-2">
                            <span className="absolute inset-y-0 left-0 rounded border border-[var(--color-text-subtle)]"
                              style={{ width: `${row.totalQuantity / maxStock * 100}%` }} />
                            <span className="absolute inset-y-0 left-0 rounded bg-[var(--color-primary)]"
                              style={{ width: `${row.availableQuantity / maxStock * 100}%` }} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {inventoryResult === "error" && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar a posição do estoque.</p>
                <Button variant="secondary" onClick={() => setInventoryRevision(value => value + 1)}>Tentar novamente</Button>
              </div>
            )}
            {inventoryResult === null && <p role="status" className="text-sm">Carregando estoque…</p>}
          </section>
          {selectedStock && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="min-w-0 wrap-anywhere text-sm">Categoria selecionada · {selectedStock.categoryName}</p>
                <Button variant="secondary" onClick={() => { stockTrigger.current?.focus(); setStockCategory(""); }}>Limpar seleção</Button>
              </div>
              <ReportStockTable key={stockParams} query={stockParams} title={`Estoque · ${selectedStock.categoryName}`} />
            </div>
          )}
          {invReport?.lowStock && !selectedStock && <LowStockPanel stock={invReport.lowStock} />}
          <section aria-label="Exportação do estoque" className="space-y-2 border-t border-[var(--color-border)] pt-4">
            <p className="text-sm text-[var(--color-text-subtle)]">{selectedStock
              ? "O Excel inclui todos os equipamentos da categoria selecionada na posição atual."
              : "O Excel registra a posição do estoque completo no momento do download."}</p>
            <ReportExport endpoint={`/reports/export/inventory${stockParams ? `?${stockParams}` : ""}`}
              name={selectedStock ? "estoque-categoria.xlsx" : "estoque-completo.xlsx"}
              label={selectedStock ? "Exportar categoria (.xlsx)" : "Exportar posição do estoque (.xlsx)"} />
          </section>
        </div>
      )}

      {view === "emprestimos" && (
        <>
          <section aria-label="Recorte de empréstimos" className="mb-5 space-y-3 border-b border-[var(--color-border)] pb-4">
            <ReportPeriodFilter applied={period} onApply={applyPeriod} />
            {loansReport && (
              <>
                <p role="status" className="text-sm text-[var(--color-text-subtle)]">Período aplicado · {rangeLabel}</p>
                <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm tabular-nums">
                  <div className="flex gap-1.5"><dt>Pedidos no período</dt><dd className="font-semibold">{loansReport.summary.totalLoans}</dd></div>
                  <div className="flex gap-1.5"><dt>Ativos entre esses pedidos</dt><dd className="font-semibold">{loansReport.summary.activeLoans}</dd></div>
                  <div className="flex gap-1.5"><dt>Atrasados entre esses pedidos</dt><dd className="font-semibold">{loansReport.summary.overdueLoans}</dd></div>
                </dl>
              </>
            )}
            {summaryResult === null && <p role="status" className="text-sm">Carregando o recorte…</p>}
            {summaryResult === "error" && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar os indicadores de empréstimos.</p>
                <Button variant="secondary" onClick={() => setSummaryRevision(value => value + 1)}>Tentar novamente</Button>
              </div>
            )}
          </section>
          {loansReport && (
            <>
              <LoanActivityChart query={resolvedQuery} selection={selection} onSelect={selectActivity} />
              {selection && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-sm">Seleção · {detailLabel}</p>
                  <Button variant="secondary" onClick={() => { document.getElementById("loan-activity-title")?.focus(); setActivityPoint(undefined); goToPage(1); }}>Limpar seleção</Button>
                </div>
              )}
              <ReportLoanTable key={loanDetailQuery} query={loanDetailQuery} title={detailLabel}
                page={selection ? undefined : page} onPageChange={selection ? undefined : goToPage} />
              <section aria-label="Exportação de empréstimos" className="mt-5 space-y-2 border-t border-[var(--color-border)] pt-4">
                <p className="text-sm text-[var(--color-text-subtle)]">
                  {selection ? "O Excel inclui toda a seleção, inclusive registros de outras páginas."
                    : "O Excel inclui todos os pedidos criados no período aplicado, inclusive os de outras páginas."}
                </p>
                <ReportExport endpoint={`/reports/export/loans?${loanDetailQuery}`}
                  name={selection ? `${selection.event === "returns" ? "devolucoes" : "solicitacoes"}-${selection.startDate}-${selection.endDate}.xlsx`
                    : range ? `emprestimos-${range.startDate}-a-${range.endDate}.xlsx` : "emprestimos-historico.xlsx"}
                  label={selection ? "Exportar seleção (.xlsx)" : "Exportar pedidos do período (.xlsx)"} />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
