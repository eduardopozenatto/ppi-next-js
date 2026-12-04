import Link from "next/link";
import { RecoveryForm } from "@/components/auth/RecoveryForm";
import { ThemeToggle } from "@/components/shared/ThemeToggle";

export const dynamic = "force-dynamic";

export default function RecoveryPage() {
  return (
    <main className="flex min-h-dvh flex-col bg-[var(--color-bg-subtle)] bg-[radial-gradient(ellipse_at_50%_15%,color-mix(in_srgb,var(--color-primary)_12%,transparent),transparent_60%)] px-4 pb-8 sm:px-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 py-4">
        <Link href="/login"
          className="inline-flex min-h-10 items-center gap-2 rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
          <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 19-7-7 7-7M5 12h14" />
          </svg>
          Voltar ao login
        </Link>
        <div className="[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--color-primary)]">
          <ThemeToggle compact />
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center py-4 sm:py-8">
        <RecoveryForm />
      </div>
    </main>
  );
}
