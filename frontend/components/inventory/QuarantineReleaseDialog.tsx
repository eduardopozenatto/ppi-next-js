"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { api, ApiRequestError } from "@/lib/api/client";

export function QuarantineReleaseDialog({ item, onClose, onReleased }: {
  item: { id: string; name: string; quarantinedQuantity: number };
  onClose: () => void;
  onReleased: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const requestId = useRef<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  async function release(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const units = Number(quantity);
    if (!Number.isInteger(units) || units < 1 || units > item.quarantinedQuantity || !reason.trim()) {
      setError("Informe uma quantidade dentro do saldo e o motivo da liberação.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      requestId.current ??= crypto.randomUUID();
      await api.post(`/inventory/${encodeURIComponent(item.id)}/quarantine/release`, {
        requestId: requestId.current,
        quantity: units,
        reason: reason.trim(),
      });
      onReleased();
    } catch (failure) {
      const definitive = failure instanceof ApiRequestError && failure.statusCode < 500;
      if (definitive) requestId.current = null;
      setRetryOnly(!definitive);
      setError(definitive ? failure.message : "Não foi possível confirmar a liberação. Tente novamente com os mesmos dados.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="quarantine-release-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(32rem,94vw)] overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-5 text-[var(--color-text)] shadow-xl backdrop:bg-black/50"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={release} className="space-y-4">
        <h2 id="quarantine-release-title" className="text-lg font-semibold">Liberar após inspeção</h2>
        <p className="text-sm">{item.name} · {item.quarantinedQuantity} em quarentena</p>
        <Input label="Unidades aptas para empréstimo" type="number" min={1} max={item.quarantinedQuantity}
          value={quantity} onChange={event => setQuantity(event.target.value)} disabled={saving || retryOnly} required />
        <label className="flex flex-col gap-1 text-sm font-medium">
          Motivo da liberação
          <textarea value={reason} onChange={event => setReason(event.target.value)}
            maxLength={500} rows={3} disabled={saving || retryOnly} required
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2" />
        </label>
        {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Fechar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Liberando…" : retryOnly ? "Tentar novamente" : "Confirmar liberação"}</Button>
        </div>
      </form>
    </dialog>
  );
}
