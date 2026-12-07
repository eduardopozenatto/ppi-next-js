"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import { reportRangeLabel, type DateRange } from "./ReportPeriodFilter";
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
  const [revision, setRevision] = useState(0);
  const endpoint = `/reports/inventory/demand?${query}&includeLowStock=false`;
  const key = `${endpoint}#${revision}`;
  const [snapshot, setSnapshot] = useState<{ key: string; data: InventoryDemand | "error" } | null>(null);
  const result = snapshot?.key === key ? snapshot.data : null;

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
          Cinco equipamentos por unidades emprestadas, considerando a data dos pedidos ativos, atrasados e devolvidos. A coluna de saldo mostra a posição atual.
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
        <div role="region" tabIndex={0} aria-label="Ranking de demanda"
          className="overflow-x-auto rounded-lg border border-[var(--color-border)] focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
          <table aria-labelledby="inventory-demand-title" className="w-full min-w-[36rem] text-left text-sm tabular-nums">
            <thead className="bg-[var(--color-bg-subtle)] text-xs text-[var(--color-text-subtle)]">
              <tr>
                <th scope="col" className="px-4 py-2.5">Equipamento</th>
                <th scope="col" className="px-4 py-2.5 text-right">Unidades emprestadas</th>
                <th scope="col" className="px-4 py-2.5 text-right">Pedidos distintos</th>
                <th scope="col" className="px-4 py-2.5 text-right">Saldo disponível hoje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {result.ranking.map(item => (
                <tr key={item.itemId}>
                  <th scope="row" className="px-4 py-2.5 font-medium">
                    {item.itemName}
                    <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-subtle)]">
                      {item.categoryName}{!item.isActive && " · Inativo"}
                    </span>
                  </th>
                  <td className="px-4 py-2.5 text-right">{numberLabel.format(item.borrowedQuantity)}</td>
                  <td className="px-4 py-2.5 text-right">{numberLabel.format(item.requestCount)}</td>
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
