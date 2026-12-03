"use client";

import { useRef, useState } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/contexts/CartContext";
import { ReturnDateInput } from "@/components/loans/ReturnDateInput";
import { cartDueDate, displayReturnDay, loanDateAfter, loanReturnDateSchema } from "@/lib/validations/loan";
import Link from "next/link";

export default function CartPage() {
  const { items: lines, updateQuantity, removeItem, clearCart, totalCount: totalUnits, totalDistinct: totalItems } = useCart();
  const [showModal, setShowModal] = useState(false);
  const [returnDate, setReturnDate] = useState("");
  const [returnDateError, setReturnDateError] = useState("");
  const returnDateField = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const { user } = useAuth();
  const { addToast } = useToast();

  function updateQty(id: string, delta: number) {
    const current = lines.find((l) => String(l.id) === String(id));
    if (!current) return;
    updateQuantity(id, current.quantity + delta);
  }

  async function handleConfirm() {
    if (sending) return;
    if (!message.trim()) {
      setMessageError(true);
      return;
    }
    setMessageError(false);
    const date = loanReturnDateSchema.safeParse(returnDate);
    if (!date.success) {
      setReturnDateError(date.error.issues[0].message);
      returnDateField.current?.focus();
      return;
    }

    setReturnDateError("");
    setSending(true);
    try {
      await api.post("/loans", {
        items: lines.map((l) => ({
          inventoryItemId: String(l.id),
          quantity: l.quantity,
        })),
        notes: message,
        dueDate: new Date(date.data + "T12:00:00Z").toISOString(),
      });
      setShowModal(false);
      setMessage("");
      clearCart();
      setSubmitted(true);
      if (loanPopupsEnabled(user?.id)) addToast({ title: "Pedido enviado", message: "Seu pedido aguarda análise.", variant: "success" });
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao criar empréstimo", variant: "error" });
    } finally {
      setSending(false);
    }
  }

  if (submitted) {
    return (
      <div>
        <PageHeader title="Carrinho" />
        <EmptyState
          title="Empréstimo criado com sucesso!"
          description="Você pode acompanhar a análise em Meus empréstimos."
          action={
            <Link
              href="/items"
              className="inline-flex rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)]"
            >
              Continuar buscando
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Carrinho" />

      {lines.length === 0 ? (
        <EmptyState
          title="Seu carrinho está vazio"
          description="Adicione itens na página de busca para solicitar empréstimo."
          action={
            <Link
              href="/items"
              className="inline-flex rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)]"
            >
              Ir para catálogo
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Items List */}
          <div className="col-span-2 min-w-0 flex-1">
            <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
              {lines.map((line) => (
                <li key={line.id} className="grid grid-cols-[1fr_auto] items-center gap-3 p-4 sm:flex">
                  <div className="col-span-2 min-w-0 flex-1">
                    <p className="font-medium text-[var(--color-text)]">{line.name}</p>
                    <p className="text-xs text-[var(--color-text-subtle)]">{line.category}</p>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      Disponível: {line.availableQuantity} unidades
                    </p>
                  </div>

                  {/* Quantity Selector */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateQty(line.id, -1)}
                      disabled={line.quantity <= 1}
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] text-sm font-bold text-[var(--color-text)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Diminuir quantidade"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm font-semibold text-[var(--color-text)]">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.id, 1)}
                      disabled={line.quantity >= line.availableQuantity}
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] text-sm font-bold text-[var(--color-text)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Aumentar quantidade"
                    >
                      +
                    </button>
                  </div>

                  {/* Delete */}
                  <button
                    type="button"
                    onClick={() => removeItem(line.id)}
                    className="rounded px-2.5 py-1.5 text-xs font-medium text-[var(--color-danger)] transition-colors hover:bg-red-50 dark:hover:bg-red-950/30"
                    title="Remover do carrinho"
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Summary Panel */}
          <div className="w-full lg:w-80">
            <div className="lg:sticky lg:top-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-5">
              <h3 className="font-semibold text-[var(--color-text)]">Resumo do pedido</h3>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-[var(--color-text-subtle)]">Itens distintos</dt>
                  <dd className="font-medium text-[var(--color-text)]">{totalItems}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--color-text-subtle)]">Total de unidades</dt>
                  <dd className="font-medium text-[var(--color-text)]">{totalUnits}</dd>
                </div>
              </dl>
              <Button type="button" className="mt-6 w-full" onClick={() => {
                  if (!returnDate) setReturnDate(displayReturnDay(cartDueDate().toISOString().slice(0, 10)));
                  setShowModal(true);
                }}>
                Revisar pedido
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => { if (!sending) setShowModal(false); }}>
          <div
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-lg bg-[var(--color-bg)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar solicitação"
          >
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Confirmar solicitação</h2>
            <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
              Revise os itens, escolha a data de devolução e escreva uma mensagem para o laboratorista.
            </p>

            <ul className="mt-4 space-y-1 text-sm text-[var(--color-text)]">
              {lines.map((l) => (
                <li key={l.id}>
                  {l.name} <span className="text-[var(--color-text-subtle)]">× {l.quantity}</span>
                </li>
              ))}
            </ul>

            <fieldset className="mt-4 min-w-0" disabled={sending}>
              <ReturnDateInput id="cart-return-date" ref={returnDateField}
                label="Devolução prevista (7 a 30 dias úteis após o pedido)"
                value={returnDate}
                onChange={value => {
                  if (value !== returnDate) setReturnDateError("");
                  setReturnDate(value);
                }}
                min={loanDateAfter(7)} max={loanDateAfter(30)} error={returnDateError} />
            </fieldset>

            <div className="mt-4">
              <label htmlFor="cart-message" className="mb-1 block text-sm font-medium text-[var(--color-text)]">
                Mensagem para o laboratorista *
              </label>
              <textarea
                id="cart-message" aria-invalid={messageError} aria-describedby={messageError ? "cart-message-error" : undefined}
                rows={3}
                placeholder="Explique o motivo do empréstimo..."
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setMessageError(false);
                }}
                className={`w-full rounded-lg border px-4 py-2.5 text-sm text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:outline-none focus:ring-1 ${
                  messageError
                    ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]"
                    : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"
                }`}
              />
              {messageError && (
                <p id="cart-message-error" className="mt-1 text-xs text-[var(--color-danger)]">Informe o motivo do empréstimo.</p>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" disabled={sending} onClick={() => setShowModal(false)}>
                Cancelar
              </Button>
              <Button type="button" disabled={sending} onClick={handleConfirm}>
                {sending ? "Enviando..." : "Confirmar"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
