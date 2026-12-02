import Link from "next/link";
import { InventoryManagementTable } from "@/components/inventory/InventoryManagementTable";
import { PageHeader } from "@/components/shared/PageHeader";

export default function InventoryListPage() {
  return (
    <div>
      <PageHeader title="Estoque" />
      <div className="mb-3 flex sm:justify-end">
        <Link
          href="/inventory/new"
          className="inline-flex items-center justify-center rounded-xl bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--color-primary-hover)]"
        >
          Adicionar item
        </Link>
      </div>
      <InventoryManagementTable />
    </div>
  );
}
