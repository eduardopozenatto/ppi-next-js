"use client";

import { AppointmentField } from "@/components/DateTime/AppointmentField";
import { TimeField } from "@/components/DateTime/TimeField";

import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { Button } from "@/components/Button/Button";
import { ReturnDateInput } from "./ReturnDateInput";
import { Input } from "@/components/Input/Input";
import { api } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";
import { displayReturnDay, loanDateAfter, newLoanSchema, type NewLoanFormValues } from "@/lib/validations/loan";
import { parseAppointment } from "@/lib/loan-appointment";
import { cn } from "@/lib/utils";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { useAuth } from "@/hooks/useAuth";

export function NewLoanForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetItem = searchParams.get("item") ?? "";

  const [inventory, setInventory] = useState<{
    preset: string;
    options: LabInventoryListItem[];
    presetUnavailable: boolean;
  } | null>(null);
  const inventoryLoading = inventory?.preset !== presetItem;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const requestInFlight = useRef(false);
  const { addToast } = useToast();
  const { user } = useAuth();
  const isAdmin = user?.userPermissions?.aprovar_emprestimos === true;

  const {
    control,
    register,
    handleSubmit,
    getFieldState,
    setError,
    setValue,
    formState: { errors },
  } = useForm<NewLoanFormValues>({
    resolver: zodResolver(newLoanSchema),
    defaultValues: {
      borrowerName: user?.name ?? "",
      borrowerEmail: user?.email ?? "",
      itemId: "",
      quantity: 1,
      pickup: "",
      returnTime: "",
      dueDate: displayReturnDay(loanDateAfter(7)),
      notes: "",
    },
  });

  useEffect(() => {
    let current = true;

    async function loadItems() {
      const listed = await api.get<ApiResponse<LabInventoryListItem[]>>("/inventory")
        .catch(() => null);
      if (!current) return;
      const options = listed?.data ?? [];
      let selected = options.find((item) => item.id === presetItem);

      if (presetItem && !selected) {
        const detail = await api.get<ApiResponse<LabInventoryListItem>>(
          `/inventory/${encodeURIComponent(presetItem)}`,
        ).catch(() => null);
        if (!current) return;
        if (detail?.data?.isActive) {
          selected = detail.data;
          options.unshift(selected);
        }
      }

      const selectedId = selected?.isActive && selected.availableQuantity > 0 ? selected.id : "";
      setInventory({ preset: presetItem, options, presetUnavailable: Boolean(presetItem && !selectedId) });
      setValue("itemId", selectedId);
      if (!listed && !selectedId) {
        addToast({ title: "Erro", message: "Falha ao carregar itens de estoque", variant: "error" });
      }
    }

    void loadItems();
    return () => { current = false; };
  }, [addToast, presetItem, setValue]);

  useEffect(() => {
    if (!user) return;
    if (!getFieldState("borrowerName").isDirty) setValue("borrowerName", user.name);
    if (!getFieldState("borrowerEmail").isDirty) setValue("borrowerEmail", user.email);
  }, [user, getFieldState, setValue]);

  async function onSubmit(data: NewLoanFormValues) {
    if (inventoryLoading || requestInFlight.current) return;
    requestInFlight.current = true;
    setIsSubmitting(true);
    try {
      await api.post("/loans", {
        items: [{ inventoryItemId: data.itemId, quantity: data.quantity }],
        notes: data.notes,
        proposedPickupAt: parseAppointment(data.pickup),
        proposedReturnAt: parseAppointment(data.dueDate + "T" + data.returnTime),
        dueDate: new Date(data.dueDate + "T12:00:00Z").toISOString(),
        borrowerEmail: isAdmin ? data.borrowerEmail : undefined,
      });
      if (loanPopupsEnabled(user?.id)) addToast({ title: "Pedido enviado", message: "Seu pedido aguarda análise.", variant: "success" });
      router.push("/loans");
    } catch (error) {
      setError("root.request", { message: error instanceof Error ? error.message : "Falha ao registrar empréstimo." });
      requestInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={event => { void handleSubmit(onSubmit)(event); }} aria-busy={isSubmitting} className="w-full max-w-3xl">
      <fieldset disabled={isSubmitting} className="min-w-0 space-y-4 rounded-lg border border-[var(--color-border)] p-4 sm:p-5">
        <h2 className="font-semibold">Dados do pedido</h2>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <div>
            <label htmlFor="itemId" className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
              Item do laboratório
            </label>
            <Controller
              name="itemId"
              control={control}
              render={({ field }) => (
                <select
                  {...field}
                  id="itemId"
                  value={inventoryLoading ? "" : field.value}
                  disabled={inventoryLoading}
                  aria-invalid={Boolean(errors.itemId)}
                  aria-describedby={errors.itemId ? "loan-item-error" : undefined}
                  className={cn(
                    "min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-base text-[var(--color-text)] shadow-sm",
                    "focus-visible:border-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/25"
                  )}
                >
                  <option value="">{inventoryLoading ? "Carregando itens…" : "Selecione…"}</option>
                  {!inventoryLoading && inventory?.options.map((item) => (
                    <option key={item.id} value={item.id} disabled={item.availableQuantity < 1}>
                      {item.name} (em estoque: {item.availableQuantity})
                    </option>
                  ))}
                </select>
              )}
            />
            {!inventoryLoading && inventory?.presetUnavailable && (
              <p className="mt-1 text-sm text-[var(--color-text-subtle)]" role="status">
                O item selecionado no catálogo está indisponível. Selecione outro item.
              </p>
            )}
            {errors.itemId ? (
              <p id="loan-item-error" className="mt-1 text-sm text-[var(--color-danger)]">{errors.itemId.message}</p>
            ) : null}
          </div>
          <div>
            <Input label="Quantidade" type="number" min={1} max={99}
              aria-invalid={Boolean(errors.quantity)}
              aria-describedby={errors.quantity ? "loan-quantity-error" : undefined}
              {...register("quantity", { valueAsNumber: true })} />
            {errors.quantity && <p id="loan-quantity-error" className="mt-1 text-sm text-[var(--color-danger)]">Informe uma quantidade de 1 a 99.</p>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Input
              label="Nome do solicitante"
              placeholder="Nome completo"
              readOnly={!isAdmin}
              aria-invalid={Boolean(errors.borrowerName)}
              aria-describedby={errors.borrowerName ? "loan-name-error" : undefined}
              className={cn(!isAdmin && "bg-[var(--color-bg-subtle)] opacity-80 cursor-not-allowed")}
              {...register("borrowerName")}
            />
            {errors.borrowerName ? (
              <p id="loan-name-error" className="mt-1 text-sm text-[var(--color-danger)]">{errors.borrowerName.message}</p>
            ) : null}
          </div>
          <div>
            <Input
              label="E-mail"
              type="email"
              placeholder="email@instituicao.br"
              readOnly={!isAdmin}
              aria-invalid={Boolean(errors.borrowerEmail)}
              aria-describedby={errors.borrowerEmail ? "loan-email-error" : undefined}
              className={cn(!isAdmin && "bg-[var(--color-bg-subtle)] opacity-80 cursor-not-allowed")}
              {...register("borrowerEmail")}
            />
            {errors.borrowerEmail ? (
              <p id="loan-email-error" className="mt-1 text-sm text-[var(--color-danger)]">{errors.borrowerEmail.message}</p>
            ) : null}
          </div>
        </div>
        <div>
          <Controller name="pickup" control={control} render={({ field }) => (
            <AppointmentField {...field} label="Retirada sugerida (horário de Brasília)" required
              aria-invalid={Boolean(errors.pickup)} aria-describedby={errors.pickup ? "loan-appointment-error" : undefined} />
          )} />
          {errors.pickup && <p id="loan-appointment-error" role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{errors.pickup.message}</p>}
        </div>
        <Controller name="dueDate" control={control} render={({ field }) => (
          <ReturnDateInput {...field} id="loan-date" weekdaysOnly label="Devolução prevista (7 a 30 dias úteis após o pedido)"
            min={loanDateAfter(7)} max={loanDateAfter(30)} error={errors.dueDate?.message} />
        )} />
        <div>
          <Controller name="returnTime" control={control} render={({ field }) => (
            <TimeField {...field} label="Hora da devolução sugerida (horário de Brasília)" required
              aria-invalid={Boolean(errors.returnTime)} aria-describedby={errors.returnTime ? "loan-return-time-error" : undefined} />
          )} />
          {errors.returnTime && <p id="loan-return-time-error" role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{errors.returnTime.message}</p>}
        </div>
        <div>
          <label htmlFor="loan-notes" className="mb-1.5 block text-sm font-medium">Mensagem para o laboratorista (opcional)</label>
          <textarea id="loan-notes" rows={3} placeholder="Explique o motivo do empréstimo"
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
            {...register("notes")} />
        </div>
        {errors.root?.request?.message && <p role="alert" className="text-sm font-medium text-[var(--color-danger)]">{errors.root.request.message}</p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => router.back()}>Cancelar</Button>
          <Button type="submit" disabled={inventoryLoading || isSubmitting} className="[.dark_&]:text-slate-950">
            {isSubmitting ? "Enviando…" : "Enviar pedido"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
