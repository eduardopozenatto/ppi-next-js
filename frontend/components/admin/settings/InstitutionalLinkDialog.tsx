"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { UserAccessDialog } from "@/components/admin/settings/UserAccessDialog";
import { api } from "@/lib/api/client";
import { validCpf } from "@/lib/validations/cpf";
import type { User, UserAccessType } from "@/types/user";

type Provider = Exclude<UserAccessType, "local">;

export function InstitutionalLinkDialog({ account, onClose, onConfirmed }: {
  account: Pick<User, "id" | "name" | "email">;
  onClose: () => void;
  onConfirmed: (provider: Provider) => void;
}) {
  const [provider, setProvider] = useState<Provider | "">("");
  const [cpf, setCpf] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  async function submit() {
    if (submitting.current || !provider || !confirmed) return;
    if (!validCpf(cpf)) {
      setError("Informe um CPF válido.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api.post(`/users/${encodeURIComponent(account.id)}/institutional-link`, { provider, cpf, confirmed });
      onConfirmed(provider);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível confirmar o vínculo institucional.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <UserAccessDialog title="Confirmar vínculo institucional" busy={busy} onClose={onClose}>
      <p className="mt-2 break-words text-sm">{account.name} ({account.email})</p>
      <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">
            Provedor institucional
            <select required value={provider} onChange={event => setProvider(event.target.value as Provider | "")}
              className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3">
              <option value="">Selecione o provedor</option>
              <option value="sigaa">SIGAA</option>
              <option value="ldap">LDAP</option>
            </select>
          </label>
          <Input label="CPF confirmado" inputMode="numeric" autoComplete="off" maxLength={14} required
            value={cpf} onChange={event => setCpf(event.target.value)} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 accent-[var(--color-primary)]"
              checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            Conferi que este CPF e esta conta pertencem à mesma pessoa em um registro autorizado do campus.
          </label>
        </fieldset>
        {error && <p role="alert" className="break-words text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Voltar</Button>
          <Button type="submit" disabled={busy || !provider || !cpf || !confirmed}>
            {busy ? "Confirmando…" : "Confirmar vínculo"}
          </Button>
        </div>
      </form>
    </UserAccessDialog>
  );
}
