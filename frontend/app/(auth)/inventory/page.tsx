import { InventoryManagementTable } from "@/components/inventory/InventoryManagementTable";
import { PageHeader } from "@/components/shared/PageHeader";

export default function InventoryListPage() {
  return (
    <div>
      <PageHeader title="Estoque" />
      <InventoryManagementTable />
    </div>
  );
}
