"use client";

import { useRef, type FormEvent, type RefObject } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";

export interface CatalogFilters {
  search: string;
  category: string;
  availableOnly: boolean;
  sort: "name-asc" | "name-desc";
}

export function CatalogSearchBar({ filters, input, onSearch, showImages, onToggleImages, categories }: {
  filters: CatalogFilters;
  input: RefObject<HTMLInputElement | null>;
  onSearch: (filters: CatalogFilters) => void;
  showImages: boolean;
  onToggleImages: () => void;
  categories: { id: string; name: string }[];
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  function closeFilters() {
    if (!disclosure.current?.open) return;
    disclosure.current.open = false;
    trigger.current?.focus();
  }

  function applyFilters(changes: Partial<CatalogFilters> = {}) {
    onSearch({ ...filters, search: input.current?.value.trim() ?? "", ...changes });
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters();
  }

  return (
    <div className="flex flex-wrap items-start gap-1.5 sm:gap-2">
      <form role="search" aria-label="Buscar equipamentos" onSubmit={search} className="flex min-w-0 basis-full gap-1.5 sm:flex-[1_1_20rem] sm:gap-2">
        <div className="min-w-0 flex-1">
          <Input ref={input} type="search" aria-label="Buscar por nome ou descrição"
            placeholder="Buscar por nome ou descrição" name="q" maxLength={200} defaultValue={filters.search}
            className="shadow-none" />
        </div>
        <Button type="submit" className="min-h-11 w-auto shrink-0 px-3 py-2 text-sm sm:min-w-0 sm:px-4">
          Buscar
        </Button>
      </form>
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm font-medium sm:px-3">
        <input type="checkbox" checked={filters.availableOnly}
          onChange={event => applyFilters({ availableOnly: event.target.checked })}
          className="size-4 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]" />
        Só disponíveis
      </label>
      <select aria-label="Ordenar equipamentos" value={filters.sort}
        onChange={event => onSearch({ ...filters, sort: event.target.value === "name-desc" ? "name-desc" : "name-asc" })}
        className="min-h-11 min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <option value="name-asc">Nome A–Z</option>
        <option value="name-desc">Nome Z–A</option>
      </select>
      <details ref={disclosure} className="relative"
        onKeyDown={event => {
          if (event.key === "Escape") { event.stopPropagation(); closeFilters(); }
        }}>
        <summary ref={trigger} className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-xl border border-[var(--color-border)] px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] [&::-webkit-details-marker]:hidden">
          Filtros <span aria-hidden="true" className="text-xs">▾</span>
        </summary>
        <div className="absolute right-0 z-20 mt-1 grid w-48 gap-2 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-bg)] p-2 shadow-lg">
          <label className="space-y-1 text-sm font-medium @min-[58rem]/catalog:hidden">
            <span className="px-1">Categoria</span>
            <select value={filters.category} onChange={event => { applyFilters({ category: event.target.value }); closeFilters(); }}
              className="min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-2">
              <option value="">Ver todas as categorias</option>
              {filters.category && !categories.some(category => category.id === filters.category) &&
                <option value={filters.category}>Categoria selecionada</option>}
              {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <Button type="button" variant="ghost" aria-pressed={showImages}
            className="min-h-11 px-2 py-2 text-sm sm:min-w-0"
            onClick={() => { onToggleImages(); closeFilters(); }}>
            {showImages ? "Ocultar fotos" : "Mostrar fotos"}
          </Button>
        </div>
      </details>
    </div>
  );
}
