"use client";

import { useId } from "react";
import { maxItemCategories } from "@/lib/inventory-categories";

type CategoryOption = { id: string; name: string };

export function ItemCategoryPicker({ options, selected, onChange, error, disabled }: {
  options: CategoryOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const atLimit = selected.length >= maxItemCategories;
  const available = options.filter(category => !selected.includes(category.id));

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">Categorias</legend>
      <p id={id + "-help"} aria-live="polite" className="text-xs text-[var(--color-text-subtle)]">
        {selected.length} de {maxItemCategories} selecionadas. Escolha pelo menos uma.
      </p>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {selected.map(categoryId => {
            const name = options.find(category => category.id === categoryId)?.name ?? categoryId;
            return (
              <li key={categoryId} className="max-w-full">
                <button type="button" aria-label={`Remover categoria ${name}`}
                  className="min-h-11 max-w-full break-words rounded-lg border border-[var(--color-border)] px-2.5 text-sm hover:bg-[var(--color-bg-subtle)]"
                  onClick={() => onChange(selected.filter(id => id !== categoryId))}>
                  {name} <span aria-hidden>×</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <label className="sr-only" htmlFor={id}>Adicionar categoria</label>
      <select id={id} value="" disabled={atLimit || !available.length} aria-invalid={Boolean(error)}
        aria-describedby={id + "-help" + (error ? " " + id + "-error" : "")}
        className="min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2 text-sm disabled:opacity-60"
        onChange={event => { if (event.target.value && !atLimit) onChange([...selected, event.target.value]); }}>
        <option value="">{atLimit ? "Limite de categorias atingido" : available.length ? "Adicionar categoria" : "Sem outras categorias disponíveis"}</option>
        {available.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
      {error && <p id={id + "-error"} role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
    </fieldset>
  );
}
