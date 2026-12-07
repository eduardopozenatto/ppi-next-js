"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import { api, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";
import { LoanActivityChart } from "./LoanActivityChart";
import { InventoryDemandPanels, LowStockPanel, type LowStock } from "./InventoryDemandPanels";
import {
  readReportPeriod, reportRangeLabel, ReportPeriodFilter, reportSelectClass,
  type DateRange, type ReportPeriod,
} from "./ReportPeriodFilter";

const views = { estoque: "Estoque", emprestimos: "Empréstimos", demanda: "Demanda" } as const;
type View = keyof typeof views;
const campusDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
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

function returnDateLabel(loan: Loan) {
  if (loan.returnedDate) return campusDate.format(new Date(loan.returnedDate));
  if (loan.status === "pending" || loan.status === "in_review" || loan.status === "cancelled") return "Não atribuído";
  return displayReturnDay(requestedReturnDay(loan.dueDate));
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
  const tableRegion = useRef<HTMLElement>(null);
  const { addToast } = useToast();
  const [exporting, setExporting] = useState(false);

  const [inventoryRevision, setInventoryRevision] = useState(0);
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [tableRevision, setTableRevision] = useState(0);
  const [inventory, setInventory] = useState<{ key: string; data: InventoryReport | "error" }>();
  const [summary, setSummary] = useState<{ key: string; data: LoansReport | "error" }>();
  const [table, setTable] = useState<{ key: string; data: PaginatedResponse<Loan> | "error" }>();

  const inventoryEndpoint = view === "emprestimos" ? null
    : `/reports/inventory?includeDemand=false${view === "estoque" ? "&includeLowStock=true" : ""}`;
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
  const listEndpoint = loansReport ? `/reports/loans/list?${resolvedQuery}&page=${page}` : null;
  const tableKey = `${summaryKey}#${listEndpoint}#${tableRevision}`;
  const tableResult = table?.key === tableKey ? table.data : null;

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

  useEffect(() => {
    if (!listEndpoint) return;
    let current = true;
    api.get<PaginatedResponse<Loan>>(listEndpoint, { cache: "no-store" })
      .then(data => {
        if (!current) return;
        const lastPage = Math.max(1, data.totalPages);
        if (page > lastPage) updateFilters({ page: lastPage === 1 ? null : String(lastPage) });
        else setTable({ key: tableKey, data });
      })
      .catch(() => { if (current) setTable({ key: tableKey, data: "error" }); });
    return () => { current = false; };
  }, [listEndpoint, page, tableKey]);

  function applyPeriod(value: ReportPeriod) {
    updateFilters({
      period: value.period,
      startDate: value.period === "custom" ? value.startDate : null,
      endDate: value.period === "custom" ? value.endDate : null,
      page: null,
    });
  }

  function goToPage(nextPage: number) {
    updateFilters({ page: nextPage === 1 ? null : String(nextPage) });
    tableRegion.current?.focus();
  }

  async function handleExport() {
    if (exporting || view === "demanda" || (view === "emprestimos" && !loansReport)) return;
    setExporting(true);
    try {
      const endpoint = view === "estoque" ? "/reports/export/inventory" : `/reports/export/loans?${resolvedQuery}`;
      const response = await fetch(`${BASE_URL}${endpoint}`, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error("Falha ao exportar.");

      const url = window.URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = view === "estoque"
        ? `estoque-${new Date().toISOString().slice(0, 10)}.xlsx`
        : range ? `emprestimos-${range.startDate}-a-${range.endDate}.xlsx` : "emprestimos-historico.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      addToast({ title: "Exportado", message: "Relatório baixado com sucesso.", variant: "success" });
    } catch {
      addToast({ title: "Erro", message: "Falha ao exportar o relatório.", variant: "error" });
    } finally {
      setExporting(false);
    }
  }

  const categoryOptions = [...(invReport?.itemsByCategory ?? [])]
    .sort((a, b) => a.categoryName.localeCompare(b.categoryName, "pt-BR"));
  const demandParams = new URLSearchParams(query);
  if (categoryId) demandParams.set("categoryId", categoryId);

  return (
    <div>
      <PageHeader title="Relatórios" />
      <div role="group" aria-label="Tipo de relatório" className="mb-5 flex flex-wrap border-b border-[var(--color-border)]">
        {(Object.keys(views) as View[]).map(value => (
          <button key={value} type="button" aria-pressed={view === value}
            onClick={() => updateFilters({ view: value, page: null })}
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
                <div role="region" aria-labelledby="report-categories" tabIndex={0}
                  className="min-w-0 overflow-x-auto rounded-lg border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                  <table aria-labelledby="report-categories" className="w-full text-left text-sm">
                    <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
                      <tr>
                        <th scope="col" className="px-3 py-2.5 sm:px-4">Categoria</th>
                        <th scope="col" className="px-3 py-2.5 sm:px-4 text-right">Total (unidades)</th>
                        <th scope="col" className="px-3 py-2.5 sm:px-4 text-right">Disponível</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {invReport.itemsByCategory.map((row) => (
                        <tr key={row.categoryId} className="hover:bg-[var(--color-bg-subtle)]/50">
                          <th scope="row" className="break-words px-3 py-2.5 font-medium sm:px-4">{row.categoryName}</th>
                          <td className="px-3 py-2.5 sm:px-4 text-right tabular-nums text-[var(--color-text-subtle)]">{row.totalQuantity}</td>
                          <td className="px-3 py-2.5 sm:px-4 text-right tabular-nums text-[var(--color-text-subtle)]">{row.availableQuantity}</td>
                        </tr>
                      ))}
                      {invReport.itemsByCategory.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Sem dados de estoque.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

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
          {invReport?.lowStock && <LowStockPanel stock={invReport.lowStock} />}
          <section aria-label="Exportação do estoque" className="space-y-2 border-t border-[var(--color-border)] pt-4">
            <p className="text-sm text-[var(--color-text-subtle)]">O Excel registra a posição do estoque completo no momento do download.</p>
            <Button variant="secondary" onClick={handleExport} disabled={exporting}>
              {exporting ? "Exportando…" : "Exportar posição do estoque (.xlsx)"}
            </Button>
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
          {loansReport && <LoanActivityChart query={resolvedQuery} />}
          <section ref={tableRegion} tabIndex={-1} aria-label="Resultados de empréstimos" className="min-w-0 space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            {tableResult === "error" ? (
              <div className="space-y-2">
                <p role="alert">Falha ao carregar a listagem de empréstimos.</p>
                <Button variant="secondary" onClick={() => setTableRevision(value => value + 1)}>Tentar novamente</Button>
              </div>
            ) : tableResult ? (
              <>
                <div role="region" aria-label="Tabela de pedidos" tabIndex={0}
                  className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                  <table className="w-full min-w-[40rem] text-left text-sm">
                    <caption className="border-b border-[var(--color-border)] px-4 py-3 text-left font-semibold">
                      Pedidos pela data de criação · {rangeLabel}
                    </caption>
                    <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
                      <tr>
                        <th scope="col" className="px-3 py-2.5 sm:px-4">Item</th>
                        <th scope="col" className="px-3 py-2.5 sm:px-4">Usuário</th>
                        <th scope="col" className="px-3 py-2.5 text-right sm:px-4">Data do pedido</th>
                        <th scope="col" className="px-3 py-2.5 text-right sm:px-4">Devolução</th>
                        <th scope="col" className="px-3 py-2.5 text-right sm:px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {tableResult.data.map(loan => (
                        <tr key={loan.id} className="hover:bg-[var(--color-bg-subtle)]/50">
                          <td className="px-3 py-2.5 sm:px-4 font-medium">{loan.items.map(item => item.inventoryItemName).join(", ")}</td>
                          <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">{loan.borrowerName}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums sm:px-4 text-[var(--color-text-subtle)]">{campusDate.format(new Date(loan.createdAt))}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums sm:px-4 text-[var(--color-text-subtle)]">
                            {returnDateLabel(loan)}
                          </td>
                          <td className="px-3 py-2.5 text-right sm:px-4"><LoanStatusBadge status={loan.status} /></td>
                        </tr>
                      ))}
                      {tableResult.data.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Nenhum pedido no período selecionado.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p role="status" className="text-sm text-[var(--color-text-subtle)]">
                  {tableResult.total} {tableResult.total === 1 ? "pedido" : "pedidos"} no período
                </p>
                {tableResult.totalPages > 1 && (
                  <nav aria-label="Páginas de empréstimos" className="flex flex-wrap items-center justify-center gap-2">
                    <Button variant="secondary" className="w-auto sm:min-w-0" disabled={page === 1} onClick={() => goToPage(page - 1)}>Anterior</Button>
                    <span className="text-sm tabular-nums">Página {page} de {tableResult.totalPages}</span>
                    <Button variant="secondary" className="w-auto sm:min-w-0" disabled={page >= tableResult.totalPages} onClick={() => goToPage(page + 1)}>Próxima</Button>
                  </nav>
                )}
              </>
            ) : loansReport && <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando empréstimos…</p>}
          </section>
          {loansReport && (
            <section aria-label="Exportação de pedidos" className="mt-5 space-y-2 border-t border-[var(--color-border)] pt-4">
              <p className="text-sm text-[var(--color-text-subtle)]">
                O Excel inclui todos os pedidos criados no período aplicado, inclusive os de outras páginas.
              </p>
              <Button variant="secondary" onClick={handleExport} disabled={exporting}>
                {exporting ? "Exportando…" : "Exportar pedidos do período (.xlsx)"}
              </Button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
