"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { z } from "zod";
import { Button } from "@/components/Button/Button";
import { ReturnDateInput } from "@/components/loans/ReturnDateInput";
import { displayReturnDay, parseReturnDay } from "@/lib/validations/loan";

export type DateRange = { startDate: string; endDate: string };
type Preset = "7" | "30" | "90" | "all";
export type ReportPeriod = { period: Preset } | ({ period: "custom" } & DateRange);
const isoDay = z.iso.date();

function rangeError(start: string, end: string) {
  if (start > end) return "A data final deve ser igual ou posterior à data inicial.";
  if (Date.parse(end) - Date.parse(start) >= 366 * 86_400_000) {
    return "O intervalo personalizado pode ter até 366 dias.";
  }
  return null;
}

export function readReportPeriod(params: Pick<URLSearchParams, "get">): ReportPeriod {
  const period = params.get("period");
  if (period === "7" || period === "30" || period === "90" || period === "all") return { period };
  if (period === "custom") {
    const startDate = params.get("startDate") ?? "";
    const endDate = params.get("endDate") ?? "";
    if (isoDay.safeParse(startDate).success && isoDay.safeParse(endDate).success && !rangeError(startDate, endDate)) {
      return { period, startDate, endDate };
    }
  }
  return { period: "30" };
}

export function reportRangeLabel(range: DateRange | null) {
  return range ? `${displayReturnDay(range.startDate)} a ${displayReturnDay(range.endDate)}` : "Histórico completo";
}

export const reportSelectClass = "min-h-11 w-full min-w-0 truncate rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]";

export function ReportPeriodFilter({ applied, onApply, children }: {
  applied: ReportPeriod;
  onApply: (value: ReportPeriod) => void;
  children?: ReactNode;
}) {
  const [editingCustom, setEditingCustom] = useState(applied.period === "custom");
  const [start, setStart] = useState(applied.period === "custom" ? displayReturnDay(applied.startDate) : "");
  const [end, setEnd] = useState(applied.period === "custom" ? displayReturnDay(applied.endDate) : "");
  const [error, setError] = useState<{ field: "start" | "end"; message: string } | null>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const endInput = useRef<HTMLInputElement>(null);

  const appliedKey = new URLSearchParams(applied).toString();
  const [draftSource, setDraftSource] = useState(appliedKey);
  if (draftSource !== appliedKey) {
    setDraftSource(appliedKey);
    setEditingCustom(applied.period === "custom");
    setStart(applied.period === "custom" ? displayReturnDay(applied.startDate) : "");
    setEnd(applied.period === "custom" ? displayReturnDay(applied.endDate) : "");
    setError(null);
  }

  function applyCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const startDate = parseReturnDay(start);
    const endDate = parseReturnDay(end);
    const message = startDate && endDate ? rangeError(startDate, endDate) : "Informe uma data válida no formato DD/MM/AAAA.";
    if (message) {
      (startDate ? endInput : startInput).current?.focus();
      setError({ field: startDate ? "end" : "start", message });
    } else {
      setError(null);
      onApply({ period: "custom", startDate, endDate });
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,22rem)]">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          Período
          <select id="report-period" className={reportSelectClass} value={editingCustom ? "custom" : applied.period}
            onChange={event => {
              const value = event.target.value as ReportPeriod["period"];
              setError(null);
              setEditingCustom(value === "custom");
              if (value !== "custom") onApply({ period: value });
            }}>
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="all">Histórico completo</option>
            <option value="custom">Personalizado</option>
          </select>
        </label>
        {children}
      </div>
      {editingCustom && (
        <form onSubmit={applyCustom} className="grid max-w-4xl items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <ReturnDateInput id="report-date-start" ref={startInput} label="Data inicial" value={start}
            onChange={value => { setStart(value); setError(null); }} error={error?.field === "start" ? error.message : undefined} />
          <ReturnDateInput id="report-date-end" ref={endInput} label="Data final" value={end}
            onChange={value => { setEnd(value); setError(null); }} error={error?.field === "end" ? error.message : undefined} />
          <Button type="submit" className="min-h-11 w-auto py-2 sm:justify-self-start">Aplicar período</Button>
          {(applied.period !== "custom" || parseReturnDay(start) !== applied.startDate || parseReturnDay(end) !== applied.endDate) && (
            <p className="text-sm text-[var(--color-text-subtle)] sm:col-span-2 xl:col-span-3">Alterações no período aguardando aplicação.</p>
          )}
        </form>
      )}
    </div>
  );
}
