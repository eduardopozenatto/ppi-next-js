"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormCard } from "@/components/Body/FormCard";
import { AuthFormFooter } from "@/components/auth/AuthFormFooter";
import { AuthTabsHeader } from "@/components/auth/Header";
import { Input } from "@/components/Input/Input";
import { CollapsibleNotice } from "@/components/shared/CollapsibleNotice";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { authenticatedReturnPath } from "@/lib/inventory-links";
import { validCpf } from "@/lib/validations/cpf";

const institutionalProviders = [
  { type: "S", label: "SIGAA" },
  { type: "L", label: "LDAP" },
] as const;

type LoginType = (typeof institutionalProviders)[number]["type"] | "local";

type LoginError = {
  message: string;
  field?: "identifier" | "password";
};

const secondaryAction = "rounded text-sm font-medium text-sky-800 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] [html.dark_&]:text-sky-200";

export function AuthFormBody() {
  const { login } = useAuth();
  const router = useRouter();
  const [tipo, setTipo] = useState<LoginType>("S");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const [loading, setLoading] = useState(false);

  const isLocal = tipo === "local";
  const cpfPattern = /^(\d{3})(\d{3})(\d{3})(\d{2})$/;
  const displayedIdentifier = isLocal
    ? identifier
    : identifier.replace(cpfPattern, "$1.$2.$3-$4");

  function selectType(nextType: LoginType) {
    if (nextType === tipo) return;
    if (isLocal || nextType === "local") {
      setIdentifier("");
      setPassword("");
    }
    setShowPassword(false);
    setTipo(nextType);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    if (!identifier.trim()) {
      setError({
        message: isLocal ? "Informe o e-mail ou usuário." : "Informe o CPF.",
        field: "identifier",
      });
      return;
    }

    if (!isLocal && !validCpf(identifier)) {
      setError({ message: "Informe um CPF válido para o acesso institucional.", field: "identifier" });
      return;
    }

    if (!password.trim()) {
      setError({ message: "Informe a senha.", field: "password" });
      return;
    }

    setError(null);
    setShowPassword(false);
    setLoading(true);

    const loginError = await login(identifier, password, tipo);
    if (loginError) {
      setError({ message: loginError });
      setLoading(false);
      return;
    }

    const returnTo = authenticatedReturnPath(new URLSearchParams(window.location.search).get("retorno"));
    router.replace(returnTo ?? "/inicio");
  }

  return (
    <FormCard className="rounded-2xl border-transparent p-5 shadow-[0_12px_36px_-18px_rgba(15,23,42,0.3)] sm:p-8 [html.dark_&]:border-[var(--color-border)]">
      <form onSubmit={handleSubmit} aria-labelledby="login-title" className="flex w-full flex-col gap-5">
        <AuthTabsHeader />

        {isLocal ? (
          <p className="text-sm font-medium text-[var(--color-text)]">Conta local</p>
        ) : (
          <fieldset disabled={loading} className="min-w-0">
            <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">
              Acesso institucional
            </legend>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--color-bg-subtle)] p-1">
              {institutionalProviders.map(({ type, label }) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={tipo === type}
                  onClick={() => selectType(type)}
                  className={cn(
                    "min-h-10 rounded-lg border border-transparent px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60",
                    tipo === type
                      ? "border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text)]"
                      : "text-[var(--color-text-subtle)] hover:bg-[var(--color-bg)]/60"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <div className="flex w-full flex-col gap-3.5">
          <Input
            name="username"
            label={isLocal ? "E-mail ou usuário" : "CPF"}
            inputMode={isLocal ? undefined : "numeric"}
            autoComplete="username"
            value={displayedIdentifier}
            onChange={(event) => setIdentifier(isLocal ? event.target.value : event.target.value.trim().replace(/[.-]/g, ""))}
            disabled={loading}
            aria-invalid={error?.field === "identifier" || undefined}
            aria-describedby={error?.field === "identifier" ? "login-error" : undefined}
          />
          <div className="space-y-1.5">
            <label htmlFor="login-password" className="text-sm font-medium text-[var(--color-text)]">Senha</label>
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={loading}
                aria-invalid={error?.field === "password" || undefined}
                aria-describedby={error?.field === "password" ? "login-error" : undefined}
                className="pr-12 sm:pr-12"
              />
              <button
                type="button"
                aria-controls="login-password"
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                disabled={loading}
                onClick={() => setShowPassword(value => !value)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-[var(--color-text-subtle)] transition-colors hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--color-primary)] disabled:opacity-60"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                  {showPassword ? (
                    <path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A12.5 12.5 0 0 1 12 5c5.5 0 9 4.5 10 7a13.5 13.5 0 0 1-2.2 3.3M6.1 6.1C4.1 7.5 2.7 9.5 2 12c1 2.5 4.5 7 10 7 1.6 0 3.1-.4 4.4-1.1" />
                  ) : (
                    <>
                      <path d="M2 12c1-2.5 4.5-7 10-7s9 4.5 10 7c-1 2.5-4.5 7-10 7s-9-4.5-10-7Z" />
                      <circle cx="12" cy="12" r="2.5" />
                    </>
                  )}
                </svg>
              </button>
            </div>
          </div>
          {isLocal && (
            <Link href="/recovery" className={cn(secondaryAction, "self-end")}>
              Esqueceu a senha?
            </Link>
          )}
        </div>

        <AuthFormFooter loading={loading} error={error?.message} />

        {!isLocal && (
          <CollapsibleNotice title="Primeiro acesso?" className="rounded-xl border-[var(--color-border)] shadow-none [&_button>div>span]:text-[var(--color-text)]">
            <p>Use o CPF e a senha institucional. Após entrar, complete seu perfil com nome e e-mail.</p>
          </CollapsibleNotice>
        )}

        <div className="flex justify-center border-t border-[var(--color-border)] pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => selectType(isLocal ? "S" : "local")}
            className={cn(secondaryAction, "min-h-10 px-2 disabled:opacity-60")}
          >
            {isLocal ? "Voltar ao acesso institucional" : "Entrar com conta local"}
          </button>
        </div>
      </form>
    </FormCard>
  );
}
