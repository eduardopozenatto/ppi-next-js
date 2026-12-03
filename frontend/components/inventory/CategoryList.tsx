"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

interface Category {
  id: string;
  name: string;
}

export function CategoryList({ value, onChange }: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [categories, setCategories] = useState<Category[] | "error" | null>(null);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<Category[]>>("/categories")
      .then(response => { if (current) setCategories(response.data); })
      .catch(() => { if (current) setCategories("error"); });
    return () => { current = false; };
  }, []);

  const options = Array.isArray(categories) ? categories : [];
  const selectedMissing = value && !options.some(category => category.id === value);
  const emptyLabel = categories === null ? "Carregando categorias…" : "Todas as categorias";

  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      Categoria
      <select
        value={value}
        onChange={event => onChange(event.target.value)}
        disabled={categories === null}
        className="min-h-11 w-full truncate rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
      >
        <option value="">{emptyLabel}</option>
        {selectedMissing && <option value={value}>Categoria selecionada</option>}
        {options.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
      {categories === "error" && <span role="status">Não foi possível carregar as categorias.</span>}
    </label>
  );
}
