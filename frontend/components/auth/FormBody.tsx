"use client";

import { useState, type FormEvent } from "react";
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
import Link from "next/link";

export function AuthFormBody() {
  const { login } = useAuth();
  const router = useRouter();
  const [tipo, setTipo] = useState<"L" | "S" | "local">("S");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const cpfPattern = /^(\d{3})(\d{3})(\d{3})(\d{2})$/;
  const showingCpf = tipo !== "local" && cpfPattern.test(email);
  const displayedIdentifier = showingCpf ? email.replace(cpfPattern, "$1.$2.$3-$4") : email;

  function updateIdentifier(value: string) {
    setEmail(tipo === "local" ? value : value.trim().replace(/[.-]/g, ""));
  }

  const inputPlaceholder =
    tipo === "local" ? "E-mail ou Usuário local" : "CPF";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (tipo !== "local" && !validCpf(email)) {
      setError("Informe um CPF válido para o acesso institucional.");
      return;
    }

    if (!email.trim()) {
      setError(tipo === "local" ? "Informe o e-mail ou usuário." : "Informe o CPF ou matrícula.");
      return;
    }

    if (!password.trim()) {
      setError("Informe a senha.");
      return;
    }

    setLoading(true);

    const identifier = tipo === "local" ? email : email.trim().replace(/[.-]/g, "");
    const err = await login(identifier, password, tipo);
    if (err) {
      setError(err);
      setLoading(false);
    } else {
      const returnTo = inventoryReturnPath(new URLSearchParams(window.location.search).get("retorno"));
      if (returnTo) router.replace(returnTo);
      else router.push("/dashboard");
    }
  }

  return (
    <FormCard className="max-w-md rounded-2xl bg-[var(--color-bg)]/95 p-6 shadow-lg shadow-[var(--color-text)]/5 backdrop-blur-sm sm:max-w-lg sm:p-8 lg:max-w-xl lg:p-10">
      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-6">
        <AuthTabsHeader />

        <div className="flex rounded-xl bg-[var(--color-bg-subtle)] p-1" role="group" aria-label="Tipo de acesso">
          <button
            type="button"
            aria-pressed={tipo === "S"}
            onClick={() => setTipo("S")}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm",
              tipo === "S"
                ? "bg-[var(--color-bg)] text-[var(--color-primary)] shadow-sm"
                : "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"
            )}
          >
            SIGAA
          </button>
          <button
            type="button"
            aria-pressed={tipo === "L"}
            onClick={() => setTipo("L")}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm",
              tipo === "L"
                ? "bg-[var(--color-bg)] text-[var(--color-primary)] shadow-sm"
                : "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"
            )}
          >
            LDAP
          </button>
          <button
            type="button"
            aria-pressed={tipo === "local"}
            onClick={() => setTipo("local")}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm",
              tipo === "local"
                ? "bg-[var(--color-bg)] text-[var(--color-primary)] shadow-sm"
                : "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"
            )}
          >
            Local / Admin
          </button>
        </div>

        <section className="flex w-full flex-col gap-4">
          <Input
            type="text"
            label={tipo === "local" ? "Identificação da conta" : "CPF"}
            placeholder={inputPlaceholder}
            value={displayedIdentifier}
            onChange={(e) => updateIdentifier(e.target.value)}
          />
          <Input
            type="password"
            label="Senha" autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {tipo === "local" && (
            <div className="flex justify-end">
              <Link
                href="/recovery"
                className="text-sm font-semibold text-[var(--color-primary)] underline-offset-2 hover:underline"
              >
                Esqueceu a senha?
              </Link>
            </div>
          )}
        </section>

        {tipo !== "local" && (
          <CollapsibleNotice title="Primeiro acesso no LabControl?">
            <p>
              Use o CPF e a senha institucional. No primeiro acesso, complete seu perfil com nome e e-mail.
            </p>
          </CollapsibleNotice>
        )}

        <AuthFormFooter loading={loading} error={error} />
      </form>
    </FormCard>
  );
}
