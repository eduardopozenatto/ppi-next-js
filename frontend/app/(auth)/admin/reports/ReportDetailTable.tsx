"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button/Button";
import { Pagination } from "@/components/shared/Pagination";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { api, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import type { PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

const campusDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const cell = "px-3 py-2.5 align-top";
const numericCell = cell + " text-right tabular-nums";

export function ReportExport({ endpoint, name, label }: { endpoint: string; name: string; label: string }) {
  const [exporting, setExporting] = useState(false);
  const { addToast } = useToast();

  async function download() {
    if (exporting) return;
    setExporting(true);
    try {
      const response = await fetch(`${BASE_URL}${endpoint}`, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error("Falha ao exportar");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      addToast({ title: "Exportado", message: "Relatório baixado com sucesso.", variant: "success" });
    } catch {
      addToast({ title: "Erro", message: "Falha ao exportar o relatório.", variant: "error" });
    } finally {
      setExporting(false);
    }
  }

  return <Button variant="secondary" onClick={download} disabled={exporting}>{exporting ? "Exportando…" : label}</Button>;
}

function ReportDetailTable<Row extends { id: string }>({ endpoint, title, columns, renderRow, page: controlledPage, onPageChange }: {
  endpoint: string;
  title: string;
  columns: string[];
  renderRow: (row: Row) => ReactNode;
  page?: number;
  onPageChange?: (page: number) => void;
}) {
  const [localPage, setLocalPage] = useState(1);
  const page = controlledPage ?? localPage;
  const changePage = onPageChange ?? setLocalPage;
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{ key: string; data: PaginatedResponse<Row> | "error" }>();
  const section = useRef<HTMLElement>(null);
  const url = `${endpoint}&page=${page}`;
  const key = `${url}#${revision}`;
  const result = response?.key === key ? response.data : null;
  const lastPage = result && result !== "error" ? Math.max(1, result.totalPages) : null;

  useEffect(() => {
    let current = true;
    api.get<PaginatedResponse<Row>>(url, { cache: "no-store" })
      .then(data => { if (current) setResponse({ key, data }); })
      .catch(() => { if (current) setResponse({ key, data: "error" }); });
    return () => { current = false; };
  }, [key, url]);

  useEffect(() => {
    if (lastPage !== null && page > lastPage) changePage(lastPage);
  }, [changePage, lastPage, page]);

  return (
    <section ref={section} tabIndex={-1} aria-label={title} className="min-w-0 space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
      {result === "error" ? (
        <div className="space-y-2">
          <p role="alert">Falha ao carregar a listagem.</p>
          <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>
        </div>
      ) : !result || (lastPage !== null && page > lastPage) ? (
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando registros…</p>
      ) : (
        <>
          <div role="region" aria-label={title} tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            <table className="w-full min-w-[31rem] text-left text-sm">
              <caption className="border-b border-[var(--color-border)] px-3 py-2.5 text-left font-semibold">{title}</caption>
              <thead className="bg-[var(--color-bg-subtle)] text-xs text-[var(--color-text-subtle)]">
                <tr>{columns.map((column, index) => <th key={column} scope="col" className={index < 2 ? cell : numericCell}>{column}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {result.data.map(row => <tr key={row.id}>{renderRow(row)}</tr>)}
                {result.data.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-4 text-center">Nenhum registro neste recorte.</td></tr>}
              </tbody>
            </table>
          </div>
          <p role="status" className="text-sm text-[var(--color-text-subtle)]">{result.total} {result.total === 1 ? "registro" : "registros"}</p>
          <Pagination label="Páginas do relatório" page={page} totalPages={result.totalPages}
            onPageChange={value => { changePage(value); section.current?.focus(); }} />
        </>
      )}
    </section>
  );
}

export function ReportLoanTable({ query, title, page, onPageChange, showUnits = false }: {
  query: string;
  title: string;
  page?: number;
  onPageChange?: (page: number) => void;
  showUnits?: boolean;
}) {
  return <ReportDetailTable<Loan> endpoint={`/reports/loans/list?${query}`} title={title} page={page} onPageChange={onPageChange}
    columns={["Equipamento", "Solicitante", ...(showUnits ? ["Unidades"] : []), "Data do pedido", "Devolução", "Situação"]}
    renderRow={loan => (
      <>
        <th scope="row" className={cell + " wrap-anywhere font-medium"}>{[...new Set(loan.items.map(item => item.inventoryItemName))].join(", ")}</th>
        <td className={cell + " wrap-anywhere"}>{loan.borrowerName}</td>
        {showUnits && <td className={numericCell}>{loan.items.reduce((total, item) => total + item.quantity, 0)}</td>}
        <td className={numericCell}>{campusDate.format(new Date(loan.createdAt))}</td>
        <td className={numericCell}>{loan.returnedDate ? campusDate.format(new Date(loan.returnedDate))
          : ["pending", "in_review", "cancelled"].includes(loan.status) ? "Não atribuído" : displayReturnDay(requestedReturnDay(loan.dueDate))}</td>
        <td className={numericCell}><LoanStatusBadge status={loan.status} /></td>
      </>
    )} />;
}

type ReportStockItem = { id: string; name: string; isActive: boolean; quantity: number; availableQuantity: number; category: { name: string }; categories?: { name: string }[] };

export function ReportStockTable({ query, title }: { query: string; title: string }) {
  return <ReportDetailTable<ReportStockItem> endpoint={`/reports/inventory/items?${query}`} title={title}
    columns={["Equipamento", "Situação", "Total", "Disponível"]}
    renderRow={item => (
      <>
        <th scope="row" className={cell + " wrap-anywhere font-medium"}>{item.name}<span className="block text-xs font-normal text-[var(--color-text-subtle)]">{item.categories?.map(category => category.name).join(" · ") || item.category.name}</span></th>
        <td className={cell}>{item.isActive ? "Ativo" : "Inativo"}</td>
        <td className={numericCell}>{item.quantity}</td>
        <td className={numericCell}>{item.availableQuantity}</td>
      </>
    )} />;
}
