"use client";

import { PageHeader } from "@/components/shared/PageHeader";
import { useAuth } from "@/hooks/useAuth";
import { LoanRequestCalendar } from "./LoanRequestCalendar";

export function ManageCalendarEditor() {
  const { refreshUser } = useAuth();

  return (
    <div data-wide-calendar="">
      <PageHeader title="Calendário de empréstimos" className="mb-3 pb-2 sm:mb-3" />
      <LoanRequestCalendar onAccessDenied={refreshUser} />
    </div>
  );
}
