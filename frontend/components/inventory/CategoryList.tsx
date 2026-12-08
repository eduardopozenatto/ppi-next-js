"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

export interface CatalogCategory {
  id: string;
  name: string;
}

export function useCatalogCategories() {
  const [categories, setCategories] = useState<CatalogCategory[] | "error" | null>(null);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<CatalogCategory[]>>("/categories")
      .then(response => { if (current) setCategories(response.data); })
      .catch(() => { if (current) setCategories("error"); });
    return () => { current = false; };
  }, []);

  return categories;
}

type CategoryChoicesProps = {
  categories: CatalogCategory[] | "error" | null;
  selected: string[];
  onChange: (selection: string[]) => void;
};

export function CatalogCategoryChoices({ categories, selected, onChange }: CategoryChoicesProps) {
  function toggle(id: string, checked: boolean) {
    if (!Array.isArray(categories)) return;
    const next = checked ? [...selected, id] : selected.filter(value => value !== id);
    const all = checked && categories.length > 0 && categories.every(category => next.includes(category.id));
    onChange(all ? [] : next);
  }

  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className="px-2 pb-1 pt-2 text-sm font-semibold">Categorias</legend>
      <button type="button" aria-pressed={selected.length === 0} onClick={() => onChange([])}
        className="min-h-11 w-full rounded-lg px-2 text-left text-sm font-medium hover:bg-[var(--color-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] aria-pressed:bg-[var(--color-bg-subtle)] aria-pressed:text-[var(--color-primary)]">
        Todas as categorias
      </button>
      {Array.isArray(categories) ? (
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {categories.map(({ id, name }) => (
            <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-[var(--color-bg-subtle)]">
              <input type="checkbox" checked={selected.includes(id)}
                onChange={event => toggle(id, event.target.checked)}
                className="size-4 shrink-0 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]" />
              <span className="min-w-0 break-words">{name}</span>
            </label>
          ))}
        </div>
      ) : (
        <p role="status" className="px-2 text-xs text-[var(--color-text-subtle)]">
          {categories === "error" ? "Não foi possível carregar as categorias." : "Carregando categorias…"}
        </p>
      )}
    </fieldset>
  );
}

export function CatalogCategories(props: CategoryChoicesProps) {
  return (
    <aside aria-label="Categorias de equipamentos" className="hidden min-w-0 self-start rounded-xl border border-[var(--color-border)] p-2 @min-[58rem]/catalog:block">
      <CatalogCategoryChoices {...props} />
    </aside>
  );
}
