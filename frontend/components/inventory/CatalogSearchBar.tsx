"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { Button } from "@/components/Button/Button";
import { CategoryList } from "@/components/inventory/CategoryList";
import { Input } from "@/components/Input/Input";

interface CatalogFilters {
  search: string;
  category: string;
  availableOnly: boolean;
}

interface CatalogSearchBarProps {
  filters: CatalogFilters;
  onSearch: (filters: CatalogFilters) => void;
  onClear: () => void;
}

export function CatalogSearchBar({ filters, onSearch, onClear }: CatalogSearchBarProps) {
  const input = useRef<HTMLInputElement>(null);
  const hasFilters = Boolean(filters.search || filters.category || filters.availableOnly);

  useEffect(() => {
    if (input.current) input.current.value = filters.search;
  }, [filters.search]);

  function applyFilters(changes: Partial<CatalogFilters> = {}) {
    onSearch({ ...filters, search: input.current?.value.trim() ?? "", ...changes });
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters();
  }

  return (
    <form role="search" aria-label="Buscar equipamentos" onSubmit={search} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Input
          ref={input}
          type="search"
          label="Buscar por nome ou descrição"
          placeholder="Ex.: teclado ou cabo USB"
          name="q"
          maxLength={200}
          defaultValue={filters.search}
        />
        <Button type="submit" className="min-h-11 py-2">Buscar</Button>
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-0 basis-full sm:basis-56">
          <CategoryList value={filters.category} onChange={category => applyFilters({ category })} />
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={filters.availableOnly}
            onChange={event => applyFilters({ availableOnly: event.target.checked })}
            className="size-4 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
          />
          Só disponíveis
        </label>
        <Button
          variant="ghost"
          className="min-h-11 py-2 text-sm sm:min-w-0"
          onClick={() => {
            if (input.current) input.current.value = "";
            onClear();
          }}
          disabled={!hasFilters}
        >
          Limpar filtros
        </Button>
      </div>
    </form>
  );
}
