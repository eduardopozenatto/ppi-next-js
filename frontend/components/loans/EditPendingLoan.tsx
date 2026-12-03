"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { api } from "@/lib/api/client";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";
import type { Loan, LoanItem } from "@/types/loan";

function editableItems(items: LoanItem[]) {
  const merged = new Map<string, LoanItem>();
  for (const item of items) {
    const previous = merged.get(item.inventoryItemId);
    merged.set(item.inventoryItemId, { ...item, quantity: (previous?.quantity ?? 0) + item.quantity });
  }
  return [...merged.values()];
}

export function EditPendingLoan({ loan, locked, onClose, onSaved, onLocked }: {
  loan: Loan;
  locked: boolean;
  onClose: () => void;
  onSaved: () => void;
  onLocked: () => void;
}) {
  const [items, setItems] = useState(() => editableItems(loan.items));
  const [notes, setNotes] = useState(loan.notes ?? "");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const [catalog, setCatalog] = useState<PaginatedResponse<LabInventoryListItem> | "error" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    const params = new URLSearchParams({ search: query.search, page: String(query.page) });
    api.get<PaginatedResponse<LabInventoryListItem>>(`/inventory?${params}`)
      .then(result => { if (current) setCatalog(result); })
      .catch(() => { if (current) setCatalog("error"); });
    return () => { current = false; };
  }, [query]);

  function loadCatalog(next: typeof query) {
    setCatalog(null);
    setQuery(next);
  }

  async function save() {
    if (saving || locked) return;
    if (!items.length || items.some(item => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 2_147_483_647)) {
      setError("Inclua ao menos um item e informe quantidades inteiras válidas.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.patch(`/loans/${loan.id}`, {
        notes,
        items: items.map(({ inventoryItemId, quantity }) => ({ inventoryItemId, quantity })),
      });
      onSaved();
    } catch (err) {
      const latest = await api.get<ApiResponse<Loan>>(`/loans/${loan.id}`).catch(() => null);
      if (latest && latest.data.status !== "pending") onLocked();
      else setError(err instanceof Error ? err.message : "Falha ao salvar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => { if (!saving) onClose(); }}>
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl"
        onClick={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="edit-loan-title">
        <h2 id="edit-loan-title" className="text-lg font-semibold">Editar empréstimo</h2>
        <fieldset disabled={saving} className="mt-4 min-w-0 space-y-4">
          <ul aria-label="Itens do pedido" className="space-y-3">
            {items.map(item => (
              <li key={item.inventoryItemId} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Input label={`Quantidade de ${item.inventoryItemName}`} type="number" min={1} step={1}
                  value={Number.isNaN(item.quantity) ? "" : item.quantity}
                  onChange={event => {
                    const quantity = event.target.valueAsNumber;
                    setItems(current => current.map(entry => entry.inventoryItemId === item.inventoryItemId
                      ? { ...entry, quantity } : entry));
                  }} />
                <Button variant="secondary" aria-label={`Remover ${item.inventoryItemName}`}
                  onClick={() => setItems(current => current.filter(entry => entry.inventoryItemId !== item.inventoryItemId))}>
                  Remover
                </Button>
              </li>
            ))}
          </ul>

          <form role="search" aria-label="Buscar material para o pedido" className="flex flex-wrap items-end gap-2"
            onSubmit={event => { event.preventDefault(); loadCatalog({ search: search.trim(), page: 1 }); }}>
            <div className="min-w-0 flex-1">
              <Input label="Buscar material" type="search" value={search} onChange={event => setSearch(event.target.value)} />
            </div>
            <Button type="submit" variant="secondary">Buscar</Button>
          </form>
          {!catalog ? <p role="status">Carregando materiais...</p> : catalog === "error" ? (
            <Button variant="secondary" onClick={() => loadCatalog({ ...query })}>Tentar carregar materiais novamente</Button>
          ) : (
            <div className="space-y-2">
              {catalog.data.length === 0 && <p role="status">Nenhum material encontrado.</p>}
              <ul className="space-y-2">
                {catalog.data.map(item => {
                  const selected = items.some(entry => entry.inventoryItemId === item.id);
                  return (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="break-words text-sm">{item.name} · {item.availableQuantity} disponíveis</span>
                      <Button variant="secondary" disabled={selected || item.availableQuantity < 1}
                        aria-label={`Adicionar ${item.name}`} onClick={() => setItems(current => [
                          ...current, { inventoryItemId: item.id, inventoryItemName: item.name, quantity: 1 },
                        ])}>
                        {selected ? "No pedido" : "Adicionar"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {catalog.totalPages > 1 && (
                <nav aria-label="Páginas do catálogo" className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" disabled={query.page <= 1}
                    onClick={() => loadCatalog({ ...query, page: query.page - 1 })}>Anterior</Button>
                  <span>{query.page} / {catalog.totalPages}</span>
                  <Button variant="secondary" disabled={query.page >= catalog.totalPages}
                    onClick={() => loadCatalog({ ...query, page: query.page + 1 })}>Próxima</Button>
                </nav>
              )}
            </div>
          )}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Mensagem para o laboratorista
            <textarea rows={3} value={notes} onChange={event => setNotes(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2.5" />
          </label>
        </fieldset>
        {locked && <p role="status" className="mt-3 text-sm">O pedido mudou de situação e sua edição foi bloqueada.</p>}
        {error && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button disabled={saving || locked} onClick={save}>{saving ? "Salvando..." : "Salvar"}</Button>
        </div>
      </div>
    </div>
  );
}
