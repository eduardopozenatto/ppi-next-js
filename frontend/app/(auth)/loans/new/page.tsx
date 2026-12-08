import { Suspense } from "react";
import { NewLoanForm } from "@/components/loans/NewLoanForm";
import { PageHeader } from "@/components/shared/PageHeader";

function FormFallback() {
  return (
    <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando formulário…</p>
  );
}

export default function NewLoanPage() {
  return (
    <div>
      <PageHeader title="Novo empréstimo" />
      <Suspense fallback={<FormFallback />}>
        <NewLoanForm />
      </Suspense>
    </div>
  );
}
