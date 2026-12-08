import type { UserDirectorySort } from "@/hooks/useUserDirectory";

export function UserDirectorySortSelect({ value, onChange }: {
  value: UserDirectorySort;
  onChange: (sort: UserDirectorySort) => void;
}) {
  return (
    <label className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1.5 text-sm font-medium xl:flex-[0_1_11rem]">
      Ordenar por
      <select value={value} onChange={event => onChange(event.target.value as UserDirectorySort)}
        className="min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <option value="recent">Mais recentes</option>
        <option value="name-asc">Nome A–Z</option>
        <option value="name-desc">Nome Z–A</option>
      </select>
    </label>
  );
}
