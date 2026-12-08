import { Button } from "@/components/Button/Button";

export function Pagination({ label, page, totalPages, onPageChange }: {
  label: string;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <nav aria-label={label} className="mt-3 flex flex-wrap items-center justify-center gap-2">
      <Button variant="secondary" className="w-auto py-2 text-sm sm:min-w-0"
        disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Anterior</Button>
      <span className="text-sm tabular-nums">Página {page} de {totalPages}</span>
      <Button variant="secondary" className="w-auto py-2 text-sm sm:min-w-0"
        disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Próxima</Button>
    </nav>
  );
}
