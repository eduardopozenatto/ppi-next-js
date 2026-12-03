"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { formatDate } from "@/lib/utils";
import { api, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

type Tab = "estoque" | "emprestimos";
type Period = "7" | "30" | "90" | "all";

interface InventoryReport {
  summary: { totalItems: number; availableQuantity: number; totalUsers: number; activeUsers: number };
  itemsByCategory: Array<{ categoryName: string; totalItems: number; totalQuantity: number; availableQuantity: number }>;
  mostBorrowed: Array<{ itemName: string; borrowedQuantity: number }>;
}

interface LoansReport {
  summary: { totalLoans: number; activeLoans: number; overdueLoans: number; returnedLoans: number; pendingLoans: number };
}

export default function AdminReportsPage() {
  const [tab, setTab] = useState<Tab>("estoque");
  const [period, setPeriod] = useState<Period>("30");

  const [invReport, setInvReport] = useState<InventoryReport | null>(null);
  const [loansReport, setLoansReport] = useState<LoansReport | null>(null);
  const [loansTable, setLoansTable] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const { addToast } = useToast();

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [invRes, loansRepRes, loansRes] = await Promise.all([
          api.get<ApiResponse<InventoryReport>>("/reports/inventory"),
          api.get<ApiResponse<LoansReport>>(`/reports/loans?period=${period}`),
          api.get<ApiResponse<Loan[]>>("/reports/loans/list"),
        ]);
        setInvReport(invRes.data);
        setLoansReport(loansRepRes.data);
        setLoansTable(loansRes.data ?? []);
      } catch {
        addToast({ title: "Erro", message: "Falha ao carregar relatórios", variant: "error" });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [period, addToast]);

  async function handleExport() {
    setExporting(true);
    try {
      const endpoint = tab === "estoque"
        ? "/reports/export/inventory"
        : `/reports/export/loans?period=${period}`;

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
        : `emprestimos-${new Date().toISOString().split("T")[0]}.xlsx`;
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

      {/* Period Filter */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label htmlFor="report-period" className="text-sm font-medium">Período dos indicadores de empréstimo</label>
        <select
          id="report-period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as Period)}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus-visible:outline-2"
        >
          <option value="7">Últimos 7 dias</option>
          <option value="30">Últimos 30 dias</option>
          <option value="90">Últimos 90 dias</option>
          <option value="all">Todo o período</option>
        </select>
      </div>

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] lg:grid-cols-4">
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Total de itens</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {loading ? "..." : invReport?.summary.totalItems ?? 0}
          </p>
          <p className="mt-1.5 text-xs font-semibold text-[var(--color-primary)]">
            {loading ? "..." : invReport?.summary.availableQuantity ?? 0} unidades disponíveis
          </p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Empréstimos</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {loading ? "..." : loansReport?.summary.totalLoans ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">
            {loading ? "..." : loansReport?.summary.activeLoans ?? 0} ativos
          </p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Atrasados</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {loading ? "..." : loansReport?.summary.overdueLoans ?? 0}
          </p>
          <p className="mt-1.5 text-xs font-semibold text-[var(--color-danger)]">Com devolução em atraso</p>
        </div>
        <div className="bg-[var(--color-bg)] px-4 py-3">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Usuários</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--color-text)]">
            {loading ? "..." : invReport?.summary.totalUsers ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">
            {loading ? "..." : invReport?.summary.activeUsers ?? 0} ativos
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
        <Button type="button" variant="secondary" onClick={handleExport} disabled={exporting}>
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
                {!invReport?.itemsByCategory.length && !loading && (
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
                {!invReport?.mostBorrowed.length && !loading && (
                  <tr>
                    <td colSpan={2} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Sem dados de empréstimos.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Empréstimos Tab */}
      {tab === "emprestimos" && (
        <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="border-b border-[var(--color-border)] px-4 py-3 text-left font-semibold">Listagem de empréstimos · sem filtro de período</caption>
            <thead className="bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
              <tr>
                <th className="px-3 py-2.5 sm:px-4">Item</th>
                <th className="px-3 py-2.5 sm:px-4">Usuário</th>
                <th className="px-3 py-2.5 sm:px-4">Data</th>
                <th className="px-3 py-2.5 sm:px-4">Devolução</th>
                <th className="px-3 py-2.5 sm:px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {loansTable.map((loan) => (
                <tr key={loan.id} className="hover:bg-[var(--color-bg-subtle)]/50">
                  <td className="px-3 py-2.5 sm:px-4 font-medium text-[var(--color-text)]">{loan.items.map((i) => i.inventoryItemName).join(", ")}</td>
                  <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">{loan.borrowerName}</td>
                  <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">{formatDate(loan.loanDate)}</td>
                  <td className="px-3 py-2.5 sm:px-4 text-[var(--color-text-subtle)]">
                    {loan.returnedDate ? formatDate(loan.returnedDate) : loan.status === "pending" || loan.status === "in_review" || loan.status === "cancelled" ? "Não atribuído" : formatDate(loan.dueDate)}
                  </td>
                  <td className="px-3 py-2.5 sm:px-4"><LoanStatusBadge status={loan.status} /></td>
                </tr>
              ))}
              {!loansTable.length && !loading && (
                <tr>
                  <td colSpan={5} className="px-5 py-4 text-center text-[var(--color-text-subtle)]">Sem dados de empréstimos.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
