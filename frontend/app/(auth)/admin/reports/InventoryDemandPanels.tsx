"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import { reportRangeLabel, type DateRange } from "./ReportPeriodFilter";
import { ReportExport, ReportLoanTable } from "./ReportDetailTable";
import type { ApiResponse } from "@/types/api";

interface InventoryDemand {
  range: DateRange | null;
  ranking: {
    itemId: string;
    itemName: string;
    categoryName: string;
    isActive: boolean;
    borrowedQuantity: number;
    requestCount: number;
    availableQuantity: number;
  }[];
}

export interface LowStock {
  emptyCount: number;
  oneLeftCount: number;
  items: {
    id: string;
    name: string;
    availableQuantity: number;
    category: { name: string };
  }[];
}

const numberLabel = new Intl.NumberFormat("pt-BR");

export function InventoryDemandPanels({ query, filters }: { query: string; filters: ReactNode }) {
  const itemTrigger = useRef<HTMLButtonElement>(null);
  const [revision, setRevision] = useState(0);
  const endpoint = `/reports/inventory/demand?${query}&includeLowStock=false&order=requests`;
  const [selectedItem, setSelectedItem] = useState<{ query: string; id: string }>();
  if (selectedItem && selectedItem.query !== query) setSelectedItem(undefined);
  const key = `${endpoint}#${revision}`;
  const [snapshot, setSnapshot] = useState<{ key: string; data: InventoryDemand | "error" } | null>(null);
  const result = snapshot?.key === key ? snapshot.data : null;

  const ranking = result && result !== "error" ? result.ranking : [];
  const selected = ranking.find(item => item.itemId === selectedItem?.id);
  const range = result && result !== "error" ? result.range : null;
  const detailQuery = selected
    ? new URLSearchParams({ period: range ? "custom" : "all", ...range, itemId: selected.itemId }).toString()
    : "";
  const maxRequests = Math.max(1, ...ranking.map(item => item.requestCount));

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<InventoryDemand>>(endpoint, { cache: "no-store" })
      .then(response => { if (current) setSnapshot({ key, data: response.data }); })
      .catch(() => { if (current) setSnapshot({ key, data: "error" }); });
    return () => { current = false; };
  }, [endpoint, key]);

  return (
    <section aria-labelledby="inventory-demand-title" className="min-w-0 space-y-3">
      <div className="space-y-3 border-b border-[var(--color-border)] pb-4">
        <h2 id="inventory-demand-title" className="font-semibold">Equipamentos mais emprestados</h2>
        {filters}
        {result && result !== "error" && (
          <p role="status" className="text-sm text-[var(--color-text-subtle)]">Período aplicado · {reportRangeLabel(result.range)}</p>
        )}
        <p className="text-sm text-[var(--color-text-subtle)]">
          Cinco equipamentos por pedidos distintos, considerando a data de criação dos pedidos ativos, atrasados e devolvidos. O saldo informado é o atual.
        </p>
      </div>

      {result === "error" ? (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar a demanda.</p>
          <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>
        </div>
      ) : result === null ? (
        <p role="status" className="px-4 pb-4 text-sm text-[var(--color-text-subtle)]">Carregando demanda…</p>
      ) : result.ranking.length === 0 ? (
        <p role="status" className="px-4 pb-4 text-sm text-[var(--color-text-subtle)]">Nenhum equipamento emprestado no recorte selecionado.</p>
      ) : (
        <ol aria-label="Ranking de demanda" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {ranking.map(item => (
            <li key={item.itemId}>
              <button type="button" aria-pressed={selected?.itemId === item.itemId}
                onClick={event => { itemTrigger.current = event.currentTarget; setSelectedItem({ query, id: item.itemId }); }}
                className="block w-full space-y-1.5 px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-pressed:bg-[var(--color-bg-subtle)]">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="min-w-0 wrap-anywhere font-medium">{item.itemName}</span>
                  <span className="tabular-nums">{numberLabel.format(item.requestCount)} {item.requestCount === 1 ? "pedido" : "pedidos"}</span>
                </span>
                <span className="block wrap-anywhere text-xs tabular-nums text-[var(--color-text-subtle)]">
                  {item.categoryName}{!item.isActive && " · Inativo"} · {numberLabel.format(item.borrowedQuantity)} un. emprestadas · Saldo {numberLabel.format(item.availableQuantity)}
                </span>
                <span aria-hidden="true" className="block h-1.5 rounded bg-[var(--color-primary)]"
                  style={{ width: `${item.requestCount / maxRequests * 100}%` }} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {selected && (
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="min-w-0 wrap-anywhere text-sm">Equipamento selecionado · {selected.itemName}</p>
            <Button variant="secondary" onClick={() => { itemTrigger.current?.focus(); setSelectedItem(undefined); }}>Limpar seleção</Button>
          </div>
          <ReportLoanTable key={detailQuery} query={detailQuery} title={`Pedidos · ${selected.itemName}`} showUnits />
          <ReportExport endpoint={`/reports/export/loans?${detailQuery}`} name="demanda-equipamento.xlsx"
            label="Exportar pedidos do equipamento (.xlsx)" />
        </div>
      )}
    </section>
  );
}

export function LowStockPanel({ stock }: { stock: LowStock }) {
  return (
    <section aria-labelledby="inventory-low-stock-title" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]">
      <div className="px-4 py-3">
        <h2 id="inventory-low-stock-title" className="font-semibold">Estoque baixo</h2>
        <p className="mt-1 text-sm text-[var(--color-text-subtle)]">Saldo atual de itens ativos com até uma unidade disponível, em todas as categorias.</p>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
          <div className="flex items-baseline gap-2"><dt>Sem saldo</dt><dd className="font-semibold">{numberLabel.format(stock.emptyCount)}</dd></div>
          <div className="flex items-baseline gap-2"><dt>Com uma unidade</dt><dd className="font-semibold">{numberLabel.format(stock.oneLeftCount)}</dd></div>
        </dl>
      </div>
      {stock.items.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-[var(--color-text-subtle)]">Nenhum item ativo com estoque baixo.</p>
      ) : (
        <div role="region" tabIndex={0} aria-label="Itens com estoque baixo"
          className="max-h-80 overflow-auto focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
          <table aria-labelledby="inventory-low-stock-title" className="w-full text-left text-sm tabular-nums">
            <thead className="sticky top-0 bg-[var(--color-bg-subtle)] text-xs text-[var(--color-text-subtle)]">
              <tr>
                <th scope="col" className="px-4 py-2.5">Equipamento</th>
                <th scope="col" className="px-4 py-2.5 text-right">Disponível</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {stock.items.map(item => (
                <tr key={item.id}>
                  <th scope="row" className="break-words px-4 py-2.5 font-medium">
                    {item.name}
                    <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-subtle)]">{item.category.name}</span>
                  </th>
                  <td className="px-4 py-2.5 text-right">{numberLabel.format(item.availableQuantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
