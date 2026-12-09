import { useRef, useState } from "react";
import type { Tag } from "@/types/settings";

const untagged = { id: "none", name: "Sem tag" };

function searchKey(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
}

export function UserDirectoryTagFilter({ tags, selected, ready, onChange }: {
  tags: Pick<Tag, "id" | "name">[];
  selected: string[];
  ready: boolean;
  onChange: (selection: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLElement>(null);
  const picker = useRef<HTMLDetailsElement>(null);
  const selection = [...new Set(selected)];
  const term = searchKey(search.trim());
  const options = [untagged, ...tags].filter(tag => searchKey(tag.name).includes(term));
  const summary = selection.length === 0 ? "Todos" : `${selection.length} ${selection.length === 1 ? "filtro" : "filtros"}`;

  function toggle(id: string) {
    const checked = selection.includes(id);
    const next = checked ? selection.filter(value => value !== id) : [...selection, id];
    const allNamed = !checked && id !== untagged.id && tags.length > 0 &&
      tags.every(tag => next.includes(tag.id));
    onChange(allNamed ? [] : next);
  }

  return (
    <div className="min-w-0 flex-[1_1_12rem] xl:flex-[0_1_15rem]">
      <p className="mb-1.5 text-sm font-medium">Tags</p>
      <details ref={picker} className="relative" onKeyDown={event => {
        if (event.key === "Escape" && picker.current?.open) {
          event.stopPropagation();
          picker.current.open = false;
          trigger.current?.focus();
        }
      }}>
        <summary ref={trigger} aria-label={`Filtrar por tags · ${summary}`} className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] [&::-webkit-details-marker]:hidden">
          <span>{summary}</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <div className="absolute z-20 mt-1 w-full space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-2 shadow-md">
          <button type="button" className="min-h-9 px-1 text-sm font-medium hover:underline"
            onClick={() => onChange([])}>Mostrar todos</button>
          {ready ? (
            <>
              <input type="search" aria-label="Buscar tags" placeholder="Buscar tags" value={search}
                onChange={event => setSearch(event.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]" />
              <fieldset aria-label="Filtrar por tags" className="max-h-52 space-y-1 overflow-y-auto">
                {options.map(tag => (
                  <label key={tag.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-[var(--color-bg-subtle)]">
                    <input type="checkbox" checked={selection.includes(tag.id)} onChange={() => toggle(tag.id)} />
                    <span className="min-w-0 wrap-anywhere">{tag.name}</span>
                  </label>
                ))}
                {options.length === 0 && <p className="px-1 text-sm text-[var(--color-text-subtle)]">Nenhuma tag encontrada.</p>}
              </fieldset>
            </>
          ) : <p className="px-1 text-sm text-[var(--color-text-subtle)]">Opções de tag indisponíveis.</p>}
        </div>
      </details>
      {selection.length > 0 && (
        <ul aria-label="Tags aplicadas" className="mt-1 flex flex-wrap gap-1">
          {selection.map(id => {
            const label = id === untagged.id ? untagged.name : tags.find(tag => tag.id === id)?.name ?? "Tag indisponível";
            return (
              <li key={id} className="max-w-full">
                <button type="button" aria-label={`Remover filtro ${label}`}
                  onClick={() => {
                    onChange(selection.filter(value => value !== id));
                    trigger.current?.focus();
                  }}
                  className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 text-sm hover:bg-[var(--color-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                  <span className="min-w-0 truncate">{label}</span><span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
