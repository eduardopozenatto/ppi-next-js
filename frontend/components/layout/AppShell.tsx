"use client";

import { Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { Slogan } from "@/components/Body/Slogan";
import { ThemeToggle } from "@/components/shared/ThemeToggle";

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!drawer.current?.open) return;
    drawer.current.close();
    content.current?.focus({ preventScroll: true });
  }, [pathname]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    function closeOnDesktop() {
      if (!desktop.matches || !drawer.current?.open) return;
      drawer.current.close();
      content.current?.focus({ preventScroll: true });
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!open) return;
    const { style } = document.body;
    const overflow = style.overflow;
    style.overflow = "hidden";
    return () => { style.overflow = overflow; };
  }, [open]);

  function openMenu() {
    if (!drawer.current || drawer.current.open) return;
    drawer.current.showModal();
    setOpen(true);
  }

  function closeForNavigation() {
    drawer.current?.close();
    content.current?.focus({ preventScroll: true });
  }

  function keepMenuFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)"))
      .filter(control => control.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    const boundary = event.shiftKey ? first : last;
    if (!boundary || document.activeElement !== boundary) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }

  return (
    <div className="lab-shell min-h-dvh bg-[var(--color-bg)]">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2 lg:hidden">
        <Slogan compact />
        <div className="flex items-center gap-2">
          <ThemeToggle compact />
          <button
            type="button"
            onClick={openMenu}
            className="min-h-11 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm font-semibold text-[var(--color-text)] transition-colors hover:bg-[var(--color-bg-subtle)]"
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-controls="app-sidebar"
          >
            Menu
          </button>
        </div>
      </header>

      <dialog
        id="app-sidebar"
        ref={drawer}
        aria-labelledby="app-sidebar-title"
        onClose={() => setOpen(Boolean(drawer.current?.open))}
        onKeyDown={keepMenuFocus}
        onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-[var(--color-text)] backdrop:bg-black/40 lg:hidden"
      >
        <div className="flex h-full w-[min(18rem,88vw)] flex-col border-r border-[var(--color-border)] bg-[var(--color-bg-subtle)]">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <h2 id="app-sidebar-title" className="text-sm font-semibold">Navegação</h2>
            <button
              type="button"
              onClick={() => drawer.current?.close()}
              className="size-11 rounded-md p-2 text-lg leading-none hover:bg-[var(--color-bg)]"
              aria-label="Fechar menu"
            >
              ×
            </button>
          </div>
          <nav aria-label="Navegação principal" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3">
            <Suspense>
              {open && <AppSidebar onNavigate={closeForNavigation} />}
            </Suspense>
          </nav>
        </div>
      </dialog>

      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <aside className="hidden border-r border-[var(--color-border)] bg-[var(--color-bg-subtle)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:min-h-0 lg:flex-col">
          <Slogan className="px-5! py-5! [&>p]:text-left [&>p]:text-xl" />
          <hr className="mx-4 border-[var(--color-border)]" />
          <nav aria-label="Navegação principal" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3">
            <Suspense>
              <AppSidebar />
            </Suspense>
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <main ref={content} tabIndex={-1} className="mx-auto w-full max-w-[96rem] min-w-0 flex-1 scroll-mt-16 has-[>[data-wide-approval-calendar]]:max-w-none px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
        </div>
      </div>
    </div>
  );
}
