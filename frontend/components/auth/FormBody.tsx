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
import { inventoryReturnPath } from "@/lib/inventory-links";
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

    const returnTo = inventoryReturnPath(new URLSearchParams(window.location.search).get("retorno"));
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
            <div className="flex items-stretch gap-2">
              <div className="min-w-0 flex-1">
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
                />
              </div>
              <button type="button" aria-controls="login-password"
                disabled={loading} onClick={() => setShowPassword(value => !value)}
                className="min-h-11 shrink-0 rounded-xl border border-[var(--color-border)] px-3 text-sm font-medium hover:bg-[var(--color-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60">
                {showPassword ? "Ocultar senha" : "Ver senha"}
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
