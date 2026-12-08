"use client";

import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
import { useAuth } from "@/hooks/useAuth";
import { LoanRequestCalendar } from "./LoanRequestCalendar";

export function ManageCalendarEditor() {
  const { user, refreshUser } = useAuth();

  return (
    <div data-wide-calendar="">
      <PageHeader title="Cronograma" className="mb-3 pb-2 sm:mb-3"
        actions={user?.userPermissions.aprovar_emprestimos && (
          <Link href="/calendar?agenda=operacional" className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium hover:bg-[var(--color-bg-subtle)]">
            Agenda de empréstimos
          </Link>
        )}
      />
      <LoanRequestCalendar onAccessDenied={refreshUser} />
    </div>
  );
}
