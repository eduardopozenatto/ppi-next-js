import Link from "next/link";
import { ThemeToggle } from "@/components/shared/ThemeToggle";

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-bg-subtle)] bg-[radial-gradient(ellipse_at_50%_10%,color-mix(in_srgb,var(--color-primary)_12%,transparent),transparent_60%)] px-4 sm:px-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 py-4">
        <span className="flex items-center gap-2 text-lg font-bold tracking-tight text-[var(--color-text)]">
          <span aria-hidden="true" className="size-5 shrink-0 bg-[var(--color-primary)] [mask:url(/buttonIcons/box.svg)_center/contain_no-repeat]" />
          LabControl
        </span>
        <div className="[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--color-primary)]">
          <ThemeToggle compact />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center py-8 sm:py-14">
        <div className="grid items-center gap-10 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
          <section aria-labelledby="landing-title" className="text-center lg:text-left">
            <h1 id="landing-title" className="text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
              Estoque e empréstimos do Laboratório de Hardware
            </h1>
            <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-pretty text-[var(--color-text-subtle)] sm:text-base lg:mx-0">
              Entre com CPF e senha do SIGAA ou LDAP. No primeiro acesso, complete seu perfil.
            </p>
            <Link href="/login"
              className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-azure-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-azure-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:w-auto">
              Acessar o LabControl
            </Link>
          </section>

          <dl className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            <div className="py-4">
              <dt className="font-semibold">Alunos</dt>
              <dd className="mt-1 text-sm leading-relaxed text-[var(--color-text-subtle)]">
                Consulte a disponibilidade dos equipamentos e acompanhe seus pedidos de empréstimo.
              </dd>
            </div>
            <div className="py-4">
              <dt className="font-semibold">Equipe do laboratório</dt>
              <dd className="mt-1 text-sm leading-relaxed text-[var(--color-text-subtle)]">
                Gerencie o estoque, analise pedidos e registre devoluções.
              </dd>
            </div>
          </dl>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl border-t border-[var(--color-border)] py-4 text-center text-xs text-[var(--color-text-subtle)] lg:text-left">
        Prática Profissional Integrada · Laboratório de Hardware
      </footer>
    </div>
  );
}
