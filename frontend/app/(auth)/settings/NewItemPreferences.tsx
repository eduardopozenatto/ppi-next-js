"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

interface Preferences {
  inApp: boolean;
  email: boolean;
  emailVerified: boolean;
}

export function NewItemPreferences() {
  const [preferences, setPreferences] = useState<Preferences>();
  const [draft, setDraft] = useState({ inApp: false, email: false });
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<Preferences>>("/notifications/preferences", { cache: "no-store" }).then(({ data }) => {
      if (!current) return;
      setPreferences(data);
      setDraft({ inApp: data.inApp, email: data.emailVerified && data.email });
    }).catch(() => { if (current) setLoadError(true); });
    return () => { current = false; };
  }, [revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setMessage("");
    try {
      const { data } = await api.put<ApiResponse<Preferences>>("/notifications/preferences", draft);
      setPreferences(data);
      setDraft({ inApp: data.inApp, email: data.emailVerified && data.email });
      setMessage("Preferências salvas.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível salvar as preferências.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="new-item-heading" className="space-y-3 rounded-lg border border-[var(--color-border)] p-4 sm:p-5">
      <h2 id="new-item-heading" className="font-semibold">Avisos de novos itens</h2>
      {!preferences && (loadError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm">Não foi possível carregar suas preferências.</p>
          <Button variant="ghost" onClick={() => { setLoadError(false); setRevision(value => value + 1); }}>Tentar novamente</Button>
        </div>
      ) : <p role="status" className="text-sm">Carregando preferências…</p>)}
      {preferences && (
        <form onSubmit={save} className="space-y-2">
          <fieldset disabled={saving}>
            <legend className="sr-only">Canais de avisos de novos itens</legend>
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-primary)]" checked={draft.inApp}
                onChange={event => setDraft({ ...draft, inApp: event.target.checked })} />
              Pelo sistema
            </label>
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-primary)]" checked={draft.email} disabled={!preferences.emailVerified}
                aria-describedby={!preferences.emailVerified ? "new-item-email-help" : undefined}
                onChange={event => setDraft({ ...draft, email: event.target.checked })} />
              Por e-mail
            </label>
          </fieldset>
          {!preferences.emailVerified && (
            <p id="new-item-email-help" className="mt-1 text-sm text-[var(--color-text-subtle)]">
              <Link href="/settings" className="underline">Verifique seu e-mail nas configurações</Link> para ativar esse canal.
            </p>
          )}
          <Button type="submit" variant="secondary" className="w-auto px-3 py-2 text-sm"
            disabled={saving || (draft.inApp === preferences.inApp && draft.email === preferences.email)}>
            {saving ? "Salvando…" : "Salvar preferências"}
          </Button>
          <p role="status" className="text-sm">{message}</p>
        </form>
      )}
    </section>
  );
}
