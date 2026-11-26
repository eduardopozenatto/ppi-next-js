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
    const pastedCpf = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(value.trim());
    if (showingCpf && value.startsWith(displayedIdentifier)) {
      setEmail(email + value.slice(displayedIdentifier.length));
      return;
    }
    const editingMask = showingCpf && /^[\d.-]*$/.test(value);
    if (tipo !== "local" && (pastedCpf || editingMask)) {
      setEmail(value.replace(/[.-]/g, "").trim());
    } else {
      setEmail(value);
    }
  }

  const inputPlaceholder =
    tipo === "local" ? "E-mail ou Usuário local" : tipo === "S" ? "CPF" : "CPF / Matrícula";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (tipo === "S" && !validCpf(email)) {
      setError("Informe um CPF válido para acessar pelo SIGAA.");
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

    const err = await login(email, password, tipo);
    if (err) {
      setError(err);
      setLoading(false);
    } else {
      router.push("/dashboard");
    }
  }

  return (
    <FormCard className="w-full max-w-md">
      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-6">
        <AuthTabsHeader />

        <div className="flex rounded-xl bg-[var(--color-bg-subtle)] p-1" role="tablist">
          <button
            type="button"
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
            placeholder={inputPlaceholder}
            value={displayedIdentifier}
            onChange={(e) => updateIdentifier(e.target.value)}
          />
          <Input
            type="password"
            placeholder="Senha"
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
              {tipo === "S"
                ? "Use seu CPF e a senha do SIGAA. Se o laboratório precisar confirmar o vínculo com uma conta anterior, você verá um aviso ao entrar."
                : "Use seu CPF ou matrícula e a senha institucional para entrar pelo LDAP."}
            </p>
          </CollapsibleNotice>
        )}

        <AuthFormFooter loading={loading} error={error} />
      </form>
    </FormCard>
  );
}
