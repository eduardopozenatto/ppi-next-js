"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

interface Category {
  id: string;
  name: string;
}

export function useCatalogCategories() {
  const [categories, setCategories] = useState<Category[] | "error" | null>(null);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<Category[]>>("/categories")
      .then(response => { if (current) setCategories(response.data); })
      .catch(() => { if (current) setCategories("error"); });
    return () => { current = false; };
  }, []);

  return categories;
}

export function CatalogCategories({ categories, value, onChange }: {
  categories: Category[] | "error" | null;
  value: string;
  onChange: (id: string) => void;
}) {
  const options = Array.isArray(categories) ? categories : [];
  const entries = [{ id: "", name: "Todas as categorias" }, ...options];

  return (
    <nav aria-label="Categorias de equipamentos" className="min-w-0 @min-[58rem]/catalog:self-start @min-[58rem]/catalog:rounded-xl @min-[58rem]/catalog:border @min-[58rem]/catalog:border-[var(--color-border)] @min-[58rem]/catalog:p-2">
      <h2 className="hidden px-2 pb-1 pt-2 text-sm font-semibold @min-[58rem]/catalog:block">Categorias</h2>
      <div className="flex gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:thin] @min-[58rem]/catalog:flex-col @min-[58rem]/catalog:overflow-visible">
        {entries.map(category => (
          <button key={category.id} type="button" aria-pressed={category.id === value}
            onClick={() => onChange(category.id)}
            className="min-h-11 max-w-56 shrink-0 truncate rounded-lg border border-[var(--color-border)] px-3 text-left text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-pressed:border-[var(--color-primary)] aria-pressed:bg-[var(--color-bg-subtle)] @min-[58rem]/catalog:max-w-none @min-[58rem]/catalog:shrink @min-[58rem]/catalog:whitespace-normal @min-[58rem]/catalog:break-words @min-[58rem]/catalog:border-transparent @min-[58rem]/catalog:hover:bg-[var(--color-bg-subtle)]">
            {category.name}
          </button>
        ))}
      </div>
      {categories === "error" && <p role="status" className="px-2 text-xs text-[var(--color-text-subtle)]">Não foi possível carregar as categorias.</p>}
    </nav>
  );
}
