import Link from "next/link";
import { ThemeToggle } from "@/components/shared/ThemeToggle";

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-bg)]">
      <header className="border-b border-[var(--color-border)] bg-[var(--color-bg)]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <span className="text-lg font-bold tracking-tight text-[var(--color-text)]">LabControl</span>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-20">
          <h1 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Estoque e empréstimos do Laboratório de Hardware</h1>
          <p className="mt-4 max-w-xl text-[var(--color-text-subtle)]">Consulte os equipamentos disponíveis, solicite material e acompanhe o prazo de devolução.</p>
          <Link href="/login" className="mt-6 inline-flex min-h-11 items-center rounded-md bg-[var(--color-text)] px-5 font-semibold text-[var(--color-bg)]">Entrar no LabControl</Link>
          <p className="mt-4 max-w-xl text-sm text-[var(--color-text-subtle)]">Para o acesso institucional, use seu CPF e a senha do SIGAA ou LDAP.</p>
        </section>
      </main>

      <footer className="border-t border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-8 text-center text-sm text-[var(--color-text-subtle)] sm:px-6">
        <p>LabControl — Prática Profissional Integrada para auxílio ao Laboratório de Hardware.</p>
      </footer>
    </div>
  );
}
