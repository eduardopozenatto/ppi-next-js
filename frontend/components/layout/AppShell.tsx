"use client";

import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/shared/Toast";
import { BASE_URL } from "@/lib/api/client";
import { loanPopupsEnabled, useLoanPopups } from "@/lib/loan-popups";
import { useEffect, useState, type ReactNode } from "react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { Slogan } from "@/components/Body/Slogan";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { cn } from "@/lib/utils";

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [open, setOpen] = useState(false);

  const { user } = useAuth();
  const id = user?.id;
  const enabled = useLoanPopups(id);
  const { addToast } = useToast();

  useEffect(() => {
    if (!enabled || !id) return;
    const stream = new EventSource(`${BASE_URL}/notifications/decisions`, { withCredentials: true });
    stream.onmessage = event => {
      if (!loanPopupsEnabled(id) || (event.data !== "approval" && event.data !== "rejection")) return;
      const approved = event.data === "approval";
      addToast({
        title: approved ? "Seu empréstimo foi aprovado" : "Seu empréstimo foi rejeitado",
        message: "Confira os detalhes em Notificações.",
        variant: approved ? "success" : "info",
      });
    };
    return () => stream.close();
  }, [enabled, id, addToast]);

  return (
    <div className="lab-shell min-h-dvh bg-[var(--color-bg)]">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2 lg:hidden">
        <Slogan compact />
        <div className="flex items-center gap-2">
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-11 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm font-semibold text-[var(--color-text)] transition-colors hover:bg-[var(--color-bg-subtle)]"
            aria-expanded={open}
            aria-controls="app-sidebar"
          >
            Menu
          </button>
        </div>
      </header>

      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        {open ? (
          <button
            type="button"
            aria-label="Fechar menu"
            className="fixed inset-0 z-40 bg-[var(--color-text)]/25 lg:hidden"
            onClick={() => setOpen(false)}
          />
        ) : null}

        <aside
          id="app-sidebar"
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-[min(18rem,88vw)] flex-col border-r border-[var(--color-border)] bg-[var(--color-bg-subtle)] transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:h-dvh lg:max-h-dvh lg:overflow-hidden lg:z-0 lg:w-auto lg:translate-x-0 motion-reduce:transition-none",
            open ? "translate-x-0 shadow-2xl shadow-[var(--color-text)]/10" : "invisible -translate-x-full lg:visible lg:translate-x-0"
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3 lg:hidden">
            <span className="text-sm font-semibold text-[var(--color-text)]">Navegação</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="size-11 rounded-md p-2 text-lg leading-none text-[var(--color-text)] hover:bg-[var(--color-bg)]"
              aria-label="Fechar"
            >
              ×
            </button>
          </div>

          <div className="hidden lg:block">
            <Slogan className="px-5! py-5! [&>p]:text-left [&>p]:text-xl" />
          </div>
          <hr className="mx-4 hidden border-[var(--color-border)] lg:block" />

          <nav
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3"
            onClick={() => setOpen(false)}
          >
            <AppSidebar />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full max-w-[96rem] min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
        </div>
      </div>
    </div>
  );
}
