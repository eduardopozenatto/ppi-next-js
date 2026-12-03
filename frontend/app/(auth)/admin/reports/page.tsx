"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { ReturnDateInput } from "@/components/loans/ReturnDateInput";
import { displayReturnDay, parseReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import { api, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";
import { LoanActivityChart } from "./LoanActivityChart";

type Tab = "estoque" | "emprestimos";
type Period = "7" | "30" | "90" | "all" | "custom";
const campusDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

interface InventoryReport {
  summary: { totalItems: number; availableQuantity: number; totalUsers: number; activeUsers: number };
  itemsByCategory: Array<{ categoryName: string; totalItems: number; totalQuantity: number; availableQuantity: number }>;
  mostBorrowed: Array<{ itemName: string; borrowedQuantity: number }>;
}

interface LoansReport {
  range: { startDate: string; endDate: string } | null;
  summary: { totalLoans: number; activeLoans: number; overdueLoans: number; returnedLoans: number; pendingLoans: number };
}

function returnDateLabel(loan: Loan) {
  if (loan.returnedDate) return campusDate.format(new Date(loan.returnedDate));
  if (loan.status === "pending" || loan.status === "in_review" || loan.status === "cancelled") return "Não atribuído";
  return displayReturnDay(requestedReturnDay(loan.dueDate));
}

export default function AdminReportsPage() {
  const [tab, setTab] = useState<Tab>("estoque");
  const [period, setPeriod] = useState<Period>("30");
  const [appliedQuery, setAppliedQuery] = useState("period=30");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [filterError, setFilterError] = useState<{ field: "start" | "end"; message: string } | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const tableRegion = useRef<HTMLElement>(null);

  const [invReport, setInvReport] = useState<InventoryReport | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [summary, setSummary] = useState<{ key: string; data: LoansReport | "error" } | null>(null);
  const [table, setTable] = useState<{ key: string; data: PaginatedResponse<Loan> | "error" } | null>(null);
  const [exporting, setExporting] = useState(false);
  const { addToast } = useToast();

  const summaryKey = `${appliedQuery}#${revision}`;
  const summaryResult = summary?.key === summaryKey ? summary.data : null;
  const loansReport = summaryResult === "error" ? null : summaryResult;
  const range = loansReport?.range;
  const rangeLabel = range
    ? `${displayReturnDay(range.startDate)} a ${displayReturnDay(range.endDate)}`
    : loansReport ? "Histórico completo" : "";
  // O resumo resolve os atalhos em datas absolutas para a tabela e o XLSX usarem o mesmo recorte.
  const resolvedQuery = range
    ? new URLSearchParams({ period: "custom", ...range }).toString()
    : "period=all";
  const listEndpoint = loansReport && tab === "emprestimos"
    ? `/reports/loans/list?${resolvedQuery}&page=${page}`
    : null;
  const tableKey = `${summaryKey}#${listEndpoint}`;
  const tableResult = table?.key === tableKey ? table.data : null;

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<InventoryReport>>("/reports/inventory")
      .then(response => { if (current) setInvReport(response.data); })
      .catch(() => {
        if (current) addToast({ title: "Erro", message: "Falha ao carregar relatório de estoque", variant: "error" });
      })
      .finally(() => { if (current) setInventoryLoading(false); });
    return () => { current = false; };
  }, [addToast]);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<LoansReport>>(`/reports/loans?${appliedQuery}`, { cache: "no-store" })
      .then(response => { if (current) setSummary({ key: summaryKey, data: response.data }); })
      .catch(() => { if (current) setSummary({ key: summaryKey, data: "error" }); });
    return () => { current = false; };
  }, [appliedQuery, summaryKey]);

  useEffect(() => {
    if (!listEndpoint) return;
    let current = true;
    api.get<PaginatedResponse<Loan>>(listEndpoint, { cache: "no-store" })
      .then(data => {
        if (!current) return;
        const lastPage = Math.max(1, data.totalPages);
        if (page > lastPage) setPage(lastPage);
        else setTable({ key: tableKey, data });
      })
      .catch(() => { if (current) setTable({ key: tableKey, data: "error" }); });
    return () => { current = false; };
  }, [listEndpoint, page, tableKey]);

  function selectPeriod(value: Period) {
    setPeriod(value);
    setFilterError(null);
    if (value === "custom") return;
    setAppliedQuery(`period=${value}`);
    setPage(1);
  }

  function applyCustomPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const startDate = parseReturnDay(start);
    const endDate = parseReturnDay(end);

    if (!startDate || !endDate) {
      setFilterError({ field: startDate ? "end" : "start", message: "Informe uma data válida no formato DD/MM/AAAA." });
    } else if (startDate > endDate) {
      setFilterError({ field: "end", message: "A data final deve ser igual ou posterior à data inicial." });
    } else if (Date.parse(endDate) - Date.parse(startDate) >= 366 * 86_400_000) {
      setFilterError({ field: "end", message: "O intervalo personalizado pode ter até 366 dias." });
    } else {
      setFilterError(null);
      setAppliedQuery(new URLSearchParams({ period: "custom", startDate, endDate }).toString());
      setPage(1);
    }
  }

  function goToPage(nextPage: number) {
    setPage(nextPage);
    tableRegion.current?.focus();
  }

  async function handleExport() {
    if (exporting || (tab === "emprestimos" && !loansReport)) return;
    setExporting(true);
    try {
      const endpoint = tab === "estoque"
        ? "/reports/export/inventory"
        : `/reports/export/loans?${resolvedQuery}`;

      const response = await fetch(`${BASE_URL}${endpoint}`, {
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Falha ao exportar");
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = tab === "estoque"
        ? `estoque-${new Date().toISOString().split("T")[0]}.xlsx`
        : range ? `emprestimos-${range.startDate}-a-${range.endDate}.xlsx` : "emprestimos-historico.xlsx";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      addToast({ title: "Exportado", message: "Relatório baixado com sucesso!", variant: "success" });
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao exportar", variant: "error" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <PageHeader title="Relatórios" />

      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="report-period" className="text-sm font-medium">Período dos pedidos</label>
          <select
            id="report-period"
            value={period}
            onChange={event => selectPeriod(event.target.value as Period)}
            className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
          >
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="all">Histórico completo</option>
            <option value="custom">Personalizado</option>
          </select>
          {loansReport && <p role="status" className="text-sm text-[var(--color-text-subtle)]">Período aplicado · {rangeLabel}</p>}
        </div>
        {period === "custom" && (
          <form onSubmit={applyCustomPeriod} className="space-y-2">
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <ReturnDateInput id="report-date-start" label="Data inicial" value={start}
                onChange={value => { setStart(value); setFilterError(null); }}
                error={filterError?.field === "start" ? filterError.message : undefined} />
              <ReturnDateInput id="report-date-end" label="Data final" value={end}
                onChange={value => { setEnd(value); setFilterError(null); }}
                error={filterError?.field === "end" ? filterError.message : undefined} />
              <Button type="submit" className="min-h-11 py-2">Aplicar período</Button>
            </div>
          </form>
        )}
        {summaryResult === "error" && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar os indicadores de empréstimos.</p>
            <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] lg:grid-cols-4">
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Total de itens</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {inventoryLoading ? "..." : invReport?.summary.totalItems ?? 0}
          </p>
          <p className="mt-1.5 text-xs font-semibold text-[var(--color-primary)]">
            {inventoryLoading ? "..." : invReport?.summary.availableQuantity ?? 0} unidades disponíveis
          </p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Empréstimos</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {summaryResult === null ? "..." : loansReport?.summary.totalLoans ?? "—"}
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">
            {summaryResult === null ? "..." : loansReport?.summary.activeLoans ?? "—"} ativos
          </p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Atrasados</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {summaryResult === null ? "..." : loansReport?.summary.overdueLoans ?? "—"}
          </p>
          <p className="mt-1.5 text-xs font-semibold text-[var(--color-danger)]">Com devolução em atraso</p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Usuários</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {inventoryLoading ? "..." : invReport?.summary.totalUsers ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">
            {inventoryLoading ? "..." : invReport?.summary.activeUsers ?? 0} ativos
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-4 flex border-b border-[var(--color-border)]">
        <button type="button" aria-pressed={tab === "estoque"} onClick={() => setTab("estoque")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${tab === "estoque" ? "border-[var(--color-primary)] text-[var(--color-text)]" : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"}`}
        >
          Estoque
        </button>
        <button type="button" aria-pressed={tab === "emprestimos"} onClick={() => setTab("emprestimos")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${tab === "emprestimos" ? "border-[var(--color-primary)] text-[var(--color-text)]" : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"}`}
        >
          Empréstimos
        </button>
      </div>

      <div className="mb-3 flex sm:justify-end">
        <Button type="button" variant="secondary" onClick={handleExport} disabled={exporting || (tab === "emprestimos" && !loansReport)}>
          {exporting ? "Exportando..." : tab === "estoque" ? "Exportar estoque (.xlsx)" : "Exportar empréstimos (.xlsx)"}
        </Button>
      </div>

      {/* Estoque Tab */}
      {tab === "estoque" && (
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
          {/* Items by category */}
          <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
            <h2 id="report-categories" className="border-b border-[var(--color-border)] px-3 py-2.5 sm:px-4 font-semibold text-[var(--color-text)]">Itens por categoria</h2>
            <table aria-labelledby="report-categories" className="w-full text-left text-sm">
              <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
                <tr>
                  <th className="px-3 py-2.5 sm:px-4">Categoria</th>
                  <th className="px-3 py-2.5 sm:px-4 text-right">Total (unidades)</th>
                  <th className="px-3 py-2.5 sm:px-4 text-right">Disponível</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {invReport?.itemsByCategory.map((row) => (
                  <tr key={row.categoryName} className="hover:bg-[var(--color-bg-subtle)]/50">
                    <td className="px-3 py-2.5 sm:px-4 font-medium text-[var(--color-text)]">{row.categoryName}</td>
                    <td className="px-3 py-2.5 sm:px-4 text-right tabular-nums text-[var(--color-text-subtle)]">{row.totalQuantity}</td>
                    <td className="px-3 py-2.5 sm:px-4 text-right tabular-nums text-[var(--color-text-subtle)]">{row.availableQuantity}</td>
                  </tr>
                ))}
                {!invReport?.itemsByCategory.length && !inventoryLoading && (
                  <tr>
                    <td colSpan={3} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Sem dados de estoque.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Most borrowed */}
          <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
            <h2 id="report-borrowed" className="border-b border-[var(--color-border)] px-3 py-2.5 sm:px-4 font-semibold text-[var(--color-text)]">Itens mais emprestados · histórico</h2>
            <table aria-labelledby="report-borrowed" className="w-full text-left text-sm">
              <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
                <tr>
                  <th className="px-3 py-2.5 sm:px-4">Item</th>
                  <th className="px-3 py-2.5 sm:px-4 text-right">Quantidade total emprestada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {invReport?.mostBorrowed.map((row) => (
                  <tr key={row.itemName} className="hover:bg-[var(--color-bg-subtle)]/50">
                    <td className="px-3 py-2.5 sm:px-4 font-medium text-[var(--color-text)]">{row.itemName}</td>
                    <td className="px-3 py-2.5 sm:px-4 text-right tabular-nums text-[var(--color-text-subtle)]">{row.borrowedQuantity}</td>
                  </tr>
                ))}
                {!invReport?.mostBorrowed.length && !inventoryLoading && (
                  <tr>
                    <td colSpan={2} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Sem dados de empréstimos.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "emprestimos" && loansReport && <LoanActivityChart query={resolvedQuery} />}
      {tab === "emprestimos" && (
        <section ref={tableRegion} tabIndex={-1} aria-label="Resultados de empréstimos" className="min-w-0 space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
          {tableResult === "error" ? (
            <div className="space-y-2">
              <p role="alert">Falha ao carregar a listagem de empréstimos.</p>
              <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>
            </div>
          ) : tableResult ? (
            <>
              <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <caption className="border-b border-[var(--color-border)] px-4 py-3 text-left font-semibold">
                    Pedidos por data de criação · {rangeLabel}
                  </caption>
                  <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 sm:px-4">Item</th>
                      <th scope="col" className="px-3 py-2.5 sm:px-4">Usuário</th>
                      <th scope="col" className="px-3 py-2.5 sm:px-4">Data do pedido</th>
                      <th scope="col" className="px-3 py-2.5 sm:px-4">Devolução</th>
                      <th scope="col" className="px-3 py-2.5 sm:px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {tableResult.data.map(loan => (
                      <tr key={loan.id} className="hover:bg-[var(--color-bg-subtle)]/50">
                        <td className="px-3 py-2.5 sm:px-4 font-medium">{loan.items.map(item => item.inventoryItemName).join(", ")}</td>
                        <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">{loan.borrowerName}</td>
                        <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">{campusDate.format(new Date(loan.createdAt))}</td>
                        <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">
                          {returnDateLabel(loan)}
                        </td>
                        <td className="px-3 py-2.5 sm:px-4"><LoanStatusBadge status={loan.status} /></td>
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
          ) : summaryResult !== "error" && (
            <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando empréstimos…</p>
          )}
        </section>
      )}
    </div>
  );
}
