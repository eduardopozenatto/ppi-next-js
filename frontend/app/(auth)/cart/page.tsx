"use client";

import { AppointmentField } from "@/components/DateTime/AppointmentField";
import { TimeField } from "@/components/DateTime/TimeField";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
import { parseAppointment } from "@/lib/loan-appointment";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { api, ApiRequestError } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/contexts/CartContext";
import { ReturnDateInput } from "@/components/loans/ReturnDateInput";
import { cartDueDate, displayReturnDay, loanDateAfter, loanReturnDateSchema } from "@/lib/validations/loan";
import type { ApiResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";

export default function CartPage() {
  const { items: lines, updateQuantity, removeItem, clearCart, totalCount: totalUnits, totalDistinct: totalItems } = useCart();
  const [returnDate, setReturnDate] = useState(() => displayReturnDay(cartDueDate().toISOString().slice(0, 10)));
  const [returnDateError, setReturnDateError] = useState("");
  const [returnTime, setReturnTime] = useState("");
  const [returnTimeError, setReturnTimeError] = useState(false);
  const returnTimeField = useRef<HTMLInputElement>(null);
  const [pickup, setPickup] = useState("");
  const [pickupError, setPickupError] = useState(false);
  const pickupField = useRef<HTMLInputElement>(null);
  const returnDateField = useRef<HTMLInputElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const requestInFlight = useRef(false);
  const [requestError, setRequestError] = useState("");
  const [availableById, setAvailableById] = useState<Record<string, number>>({});
  const { user } = useAuth();
  const { addToast } = useToast();

  async function refreshAvailability() {
    const results = await Promise.allSettled(lines.map(async line => {
      try {
        const { data } = await api.get<ApiResponse<LabInventoryListItem>>(
          `/inventory/${encodeURIComponent(line.id)}`, { cache: "no-store" },
        );
        return [line.id, data.isActive ? data.availableQuantity : 0] as const;
      } catch (error) {
        if (error instanceof ApiRequestError && error.statusCode === 404) return [line.id, 0] as const;
        throw error;
      }
    }));
    const confirmed = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    setAvailableById(Object.fromEntries(confirmed));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (user?.userPermissions.pedir_emprestimos !== true || requestInFlight.current || lines.length === 0) return;

    const date = loanReturnDateSchema.safeParse(returnDate);
    const proposedPickupAt = parseAppointment(pickup);
    const proposedReturnAt = date.success ? parseAppointment(date.data + "T" + returnTime) : null;
    const missingMessage = !message.trim();
    setRequestError("");
    setReturnDateError(date.success ? "" : date.error.issues[0].message);
    setMessageError(missingMessage);
    setPickupError(!proposedPickupAt);
    setReturnTimeError(date.success && !proposedReturnAt);
    if (!date.success) {
      returnDateField.current?.focus();
      return;
    }
    if (!proposedPickupAt) {
      pickupField.current?.focus();
      return;
    }
    if (!proposedReturnAt) {
      returnTimeField.current?.focus();
      return;
    }
    if (missingMessage) {
      messageField.current?.focus();
      return;
    }

    requestInFlight.current = true;
    setSending(true);
    try {
      await api.post("/loans", {
        items: lines.map(line => ({ inventoryItemId: String(line.id), quantity: line.quantity })),
        notes: message,
        proposedPickupAt,
        proposedReturnAt,
        dueDate: new Date(date.data + "T12:00:00Z").toISOString(),
      });
      clearCart();
      setSubmitted(true);
      if (loanPopupsEnabled(user?.id)) addToast({ title: "Pedido enviado", message: "Seu pedido aguarda análise.", variant: "success" });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "Falha ao criar empréstimo.");
      if (error instanceof ApiRequestError && (error.statusCode === 409 || error.statusCode === 400)) {
        await refreshAvailability();
      }
      requestInFlight.current = false;
      setSending(false);
    }
  }

  if (user?.userPermissions.pedir_emprestimos !== true) {
    return (
      <div>
        <PageHeader title="Carrinho" />
        <EmptyState title="O carrinho está disponível para quem pode solicitar empréstimos." />
      </div>
    );
  }

  if (submitted || lines.length === 0) {
    return (
      <div>
        <PageHeader title="Carrinho" />
        <EmptyState
          title={submitted ? "Pedido enviado" : "Seu carrinho está vazio"}
          description={submitted ? "Você pode acompanhar a análise em Meus Empréstimos." : "Adicione equipamentos do catálogo para solicitar um empréstimo."}
          action={
            <Link
              href={submitted ? "/loans" : "/items"}
              className="inline-flex rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] [.dark_&]:text-slate-950"
            >
              {submitted ? "Abrir Meus Empréstimos" : "Ir para o catálogo"}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Carrinho" />
      <form noValidate onSubmit={handleSubmit} aria-busy={sending}>
        <fieldset disabled={sending} className="min-w-0">
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.85fr)]">
            <section aria-labelledby="cart-items">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="cart-items" className="font-semibold">Itens selecionados</h2>
                <p className="text-sm text-[var(--color-text-subtle)]">
                  {totalItems} {totalItems === 1 ? "item" : "itens"} · {totalUnits} {totalUnits === 1 ? "unidade" : "unidades"}
                </p>
              </div>
              <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
                {lines.map(line => {
                  const checkedAvailability = availableById[line.id];
                  const availability = checkedAvailability ?? line.availableQuantity;
                  const hasConflict = checkedAvailability !== undefined && line.quantity > checkedAvailability;

                  return (
                    <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 sm:p-4">
                      <div className="min-w-0 flex-[1_1_12rem]">
                        <p className="break-words text-sm font-semibold">{line.name}</p>
                        <p className="break-words text-sm text-[var(--color-text-subtle)]">
                          {line.category} · {availability} disponíveis
                        </p>
                        {hasConflict && (
                          <p role="status" className="mt-1 text-sm font-medium text-[var(--color-danger)]">
                            {availability === 0 ? "Sem saldo para este item. Remova-o para enviar os demais." : `Ajuste a quantidade para no máximo ${availability}.`}
                          </p>
                        )}
                      </div>
                      <div role="group" aria-label={`Quantidade de ${line.name}`} className="flex items-center gap-1">
                        <Button variant="secondary" className="h-11 w-11 px-0 py-0 sm:w-11 sm:min-w-0"
                          aria-label={`Diminuir quantidade de ${line.name}`}
                          disabled={line.quantity <= 1 || availability === 0}
                          onClick={() => updateQuantity(line.id, line.quantity - 1)}>
                          −
                        </Button>
                        <span aria-live="polite" className="min-w-7 text-center text-sm font-semibold tabular-nums">{line.quantity}</span>
                        <Button variant="secondary" className="h-11 w-11 px-0 py-0 sm:w-11 sm:min-w-0"
                          aria-label={`Aumentar quantidade de ${line.name}`}
                          disabled={line.quantity >= Math.min(availability, line.availableQuantity)}
                          onClick={() => updateQuantity(line.id, line.quantity + 1)}>
                          +
                        </Button>
                      </div>
                      <Button variant="ghost" className="min-h-11 w-auto px-2 py-2 text-sm sm:min-w-0"
                        aria-label={`Remover ${line.name}`} onClick={() => removeItem(line.id)}>
                        Remover
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-labelledby="cart-request" className="space-y-4 rounded-lg border border-[var(--color-border)] p-4 sm:p-5">
              <h2 id="cart-request" className="font-semibold">Dados do pedido</h2>
              <div>
                <AppointmentField ref={pickupField} label="Retirada sugerida (horário de Brasília)"
                  value={pickup} required aria-invalid={pickupError}
                  aria-describedby={pickupError ? "cart-pickup-error" : undefined}
                  onChange={value => { setPickup(value); setPickupError(false); }} />
                {pickupError && <p id="cart-pickup-error" role="alert" className="mt-1 text-sm text-[var(--color-danger)]">
                  Informe a data e hora da retirada.
                </p>}
              </div>
              <ReturnDateInput id="cart-return-date" ref={returnDateField} weekdaysOnly
                label="Devolução prevista (7 a 30 dias úteis após o pedido)"
                value={returnDate}
                onChange={value => {
                  if (value !== returnDate) setReturnDateError("");
                  setReturnDate(value);
                }}
                min={loanDateAfter(7)} max={loanDateAfter(30)} error={returnDateError} />

              <div>
                <TimeField ref={returnTimeField} label="Hora da devolução sugerida (horário de Brasília)" required
                  value={returnTime} aria-invalid={returnTimeError}
                  aria-describedby={returnTimeError ? "cart-return-time-error" : undefined}
                  onChange={value => { setReturnTime(value); setReturnTimeError(false); }} />
                {returnTimeError && <p id="cart-return-time-error" role="alert" className="mt-1 text-sm text-[var(--color-danger)]">Informe a hora da devolução.</p>}
              </div>

              <div>
                <label htmlFor="cart-message" className="mb-1.5 block text-sm font-medium">Mensagem para o laboratorista *</label>
                <textarea
                  id="cart-message"
                  ref={messageField}
                  aria-invalid={messageError || undefined}
                  aria-describedby={messageError ? "cart-message-error" : undefined}
                  rows={3}
                  placeholder="Explique o motivo do empréstimo"
                  value={message}
                  onChange={event => {
                    setMessage(event.target.value);
                    setMessageError(false);
                  }}
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
                />
                {messageError && (
                  <p id="cart-message-error" className="mt-1 text-sm text-[var(--color-danger)]">Informe o motivo do empréstimo.</p>
                )}
              </div>

              {requestError && <p role="alert" className="text-sm font-medium text-[var(--color-danger)]">{requestError}</p>}
              <Button type="submit" disabled={sending} className="w-full sm:w-full [.dark_&]:text-slate-950">
                {sending ? "Enviando…" : "Enviar pedido"}
              </Button>
            </section>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
