import Link from "next/link";
import { AuthFormBody } from "@/components/auth/FormBody";
import { ThemeToggle } from "@/components/shared/ThemeToggle";

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh w-full flex-col bg-[var(--color-bg-subtle)] px-4 pb-8 sm:px-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 py-4">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-2 rounded text-sm font-medium text-[var(--color-text)] underline-offset-4 hover:underline"
        >
          <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 19-7-7 7-7M5 12h14" />
          </svg>
          Página inicial
        </Link>
        <div className="[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--color-primary)]">
          <ThemeToggle compact />
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center justify-items-center gap-6 py-3 sm:py-8 lg:grid-cols-[1fr_1.1fr] lg:gap-12">
        <div className="flex w-full max-w-md flex-col items-center gap-3 text-center lg:min-h-104 lg:items-start lg:justify-center lg:rounded-2xl lg:bg-sky-950 lg:p-12 lg:text-left lg:text-white">
          <div aria-hidden="true" className="grid size-11 place-items-center rounded-xl bg-sky-900 text-white lg:bg-white/10 lg:text-sky-200">
            <span className="size-5 bg-current [mask:url(/buttonIcons/box.svg)_center/contain_no-repeat]" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight lg:mt-3 lg:text-5xl">LabControl</h1>
          <p className="max-w-[26ch] text-sm leading-relaxed text-[var(--color-text-subtle)] lg:text-lg lg:text-sky-100">
            Estoque e empréstimos do Laboratório de Hardware
          </p>
        </div>
        <AuthFormBody />
      </div>
    </main>
  );
}
