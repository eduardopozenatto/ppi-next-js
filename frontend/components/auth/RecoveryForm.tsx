"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { FormCard } from "@/components/Body/FormCard";
import { api, ApiRequestError } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";

type Step = "email" | "code" | "newPassword";
type Field = "code" | "newPassword" | "confirmPassword";
type RecoveryError = { message: string; field?: Field };

const primaryAction = "w-full bg-sky-800 font-semibold hover:translate-y-0 hover:bg-sky-900 [html.dark_&]:bg-sky-300 [html.dark_&]:text-slate-950 [html.dark_&]:hover:bg-sky-200";

export function RecoveryForm() {
  const router = useRouter();
  const { addToast } = useToast();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<RecoveryError | null>(null);
  const stepInput = useRef<HTMLInputElement>(null);
  const confirmationInput = useRef<HTMLInputElement>(null);
  const focusRequested = useRef(false);

  useEffect(() => {
    if (!pending && focusRequested.current) {
      focusRequested.current = false;
      stepInput.current?.focus();
    }
  }, [step, pending]);

  function goTo(next: Step) {
    setError(null);
    focusRequested.current = true;
    setStep(next);
  }

  async function requestCode() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await api.post("/auth/forgot-password", { email: email.trim() });
      setCode("");
      setResent(step === "code");
      goTo("code");
    } catch {
      setError({ message: "Não foi possível solicitar o código. Tente novamente." });
    } finally {
      setPending(false);
    }
  }

  function continueWithCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!/^\d{6}$/.test(code)) {
      setError({ field: "code", message: "Informe o código de 6 dígitos." });
      stepInput.current?.focus();
      return;
    }
    goTo("newPassword");
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    if (newPassword.length < 6) {
      setError({ field: "newPassword", message: "A senha deve ter pelo menos 6 caracteres." });
      stepInput.current?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      setError({ field: "confirmPassword", message: "As senhas não coincidem." });
      confirmationInput.current?.focus();
      return;
    }

    setPending(true);
    setError(null);
    try {
      await api.post("/auth/reset-password", { email: email.trim(), code, newPassword });
      addToast({ variant: "success", title: "Senha redefinida", message: "Entre pela opção Conta local com a nova senha." });
      router.replace("/login");
    } catch (err) {
      const invalidCode = err instanceof ApiRequestError && err.statusCode === 400;
      setError({ message: invalidCode
        ? "Código inválido ou expirado. Edite o código ou solicite outro."
        : "Não foi possível redefinir a senha. Tente novamente." });
      setPending(false);
    }
  }

  function editEmail() {
    setCode("");
    setResent(false);
    setNewPassword("");
    setConfirmPassword("");
    goTo("email");
  }

  function errorFor(field?: Field) {
    return error && error.field === field
      ? <p id="recovery-error" role="alert" className="text-sm text-[var(--color-danger)]">{error.message}</p>
      : null;
  }

  function fieldError(field: Field) {
    return {
      "aria-invalid": error?.field === field || undefined,
      "aria-describedby": error?.field === field ? "recovery-error" : undefined,
    };
  }

  return (
    <FormCard className="rounded-2xl border-transparent p-5 shadow-[0_12px_36px_-18px_rgba(15,23,42,0.3)] sm:p-8 [html.dark_&]:border-[var(--color-border)]">
      <h1 id="recovery-title" className="text-xl font-semibold sm:text-2xl">Recuperar senha</h1>
      {step === "email" && (
        <form aria-labelledby="recovery-title" className="flex flex-col gap-4"
          onSubmit={event => { event.preventDefault(); void requestCode(); }}>
          <p className="text-sm text-[var(--color-text-subtle)]">
            Informe o e-mail verificado no LabControl. A nova senha será usada na opção Conta local. Para alterar sua senha institucional, use o portal do campus.
          </p>
          <Input ref={stepInput} type="email" name="email" label="E-mail da conta" autoComplete="email"
            required value={email} disabled={pending} onChange={event => { setEmail(event.target.value); setError(null); }} />
          {errorFor()}
          <Button type="submit" className={primaryAction} disabled={pending}>{pending ? "Enviando…" : "Enviar código"}</Button>
        </form>
      )}

      {step === "code" && (
        <form aria-labelledby="recovery-title" className="flex flex-col gap-4" onSubmit={continueWithCode}>
          <p role="status" className="break-words text-sm text-[var(--color-text-subtle)]">
            {resent && "Você solicitou outro código. "}
            Se o endereço estiver verificado no LabControl, o código será enviado para <strong>{email.trim()}</strong>. O código vale por 15 minutos.
          </p>
          <div className="space-y-1">
            <Input ref={stepInput} label="Código de 6 dígitos" name="code" inputMode="numeric" autoComplete="one-time-code"
              value={code} disabled={pending} {...fieldError("code")}
              onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(null); }} />
            {errorFor("code")}
          </div>
          {errorFor()}
          <Button type="submit" className={primaryAction} disabled={pending}>Continuar</Button>
          <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-2">
            <Button variant="ghost" className="w-auto px-2 py-2 text-sm sm:min-w-0" disabled={pending} onClick={editEmail}>
              Alterar e-mail
            </Button>
            <Button variant="ghost" className="w-auto px-2 py-2 text-sm sm:min-w-0" disabled={pending} onClick={() => void requestCode()}>
              {pending ? "Reenviando…" : "Reenviar código"}
            </Button>
          </div>
        </form>
      )}

      {step === "newPassword" && (
        <form aria-labelledby="recovery-title" className="flex flex-col gap-4" onSubmit={handleResetPassword}>
          <div className="space-y-1">
            <Input ref={stepInput} type="password" name="newPassword" label="Nova senha" autoComplete="new-password"
              value={newPassword} disabled={pending} {...fieldError("newPassword")}
              onChange={event => { setNewPassword(event.target.value); setError(null); }} />
            {errorFor("newPassword")}
          </div>
          <div className="space-y-1">
            <Input ref={confirmationInput} type="password" name="confirmPassword" label="Confirmar senha" autoComplete="new-password"
              value={confirmPassword} disabled={pending} {...fieldError("confirmPassword")}
              onChange={event => { setConfirmPassword(event.target.value); setError(null); }} />
            {errorFor("confirmPassword")}
          </div>
          {errorFor()}
          <Button type="submit" className={primaryAction} disabled={pending}>{pending ? "Redefinindo…" : "Redefinir senha"}</Button>
          <Button variant="ghost" disabled={pending} onClick={() => goTo("code")}>Editar código</Button>
        </form>
      )}
    </FormCard>
  );
}
