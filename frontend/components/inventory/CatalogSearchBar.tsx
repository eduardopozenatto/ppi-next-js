"use client";

import type { FormEvent, RefObject } from "react";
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
  input: RefObject<HTMLInputElement | null>;
  onSearch: (filters: CatalogFilters) => void;
  onClear: () => void;
}

export function CatalogSearchBar({ filters, input, onSearch, onClear }: CatalogSearchBarProps) {
  const hasFilters = Boolean(filters.search || filters.category || filters.availableOnly);

  function applyFilters(changes: Partial<CatalogFilters> = {}) {
    onSearch({ ...filters, search: input.current?.value.trim() ?? "", ...changes });
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters();
  }

  return (
    <form role="search" aria-label="Buscar equipamentos" onSubmit={search} className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] pb-4">
      <div className="min-w-0 basis-full xl:flex-[1_1_16rem]">
        <Input
          ref={input}
          type="search"
          label="Buscar por nome ou descrição"
          placeholder="Ex.: teclado ou cabo USB"
          name="q"
          maxLength={200}
          defaultValue={filters.search}
        />
      </div>
      <div className="min-w-0 flex-[1_1_11rem] xl:flex-[0_1_13rem]">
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
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="min-h-11 w-auto py-2 text-sm sm:min-w-0 [.dark_&]:text-slate-950">Buscar</Button>
        {hasFilters && (
          <Button
            variant="ghost"
            className="min-h-11 w-auto py-2 text-sm sm:min-w-0"
            onClick={onClear}
          >
            Limpar filtros
          </Button>
        )}
      </div>
    </form>
  );
}
