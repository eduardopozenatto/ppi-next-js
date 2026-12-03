import { PageHeader } from "@/components/shared/PageHeader";
import { CategoriesList } from "@/components/admin/settings/CategoriesList";

export default function AdminCategoriesPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Categorias" />
      <CategoriesList />
    </div>
  );
}
