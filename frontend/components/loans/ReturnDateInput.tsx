"use client";

import type { Ref } from "react";
import { Input } from "@/components/Input/Input";
import { displayReturnDay, parseReturnDay } from "@/lib/validations/loan";

interface ReturnDateInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  ref?: Ref<HTMLInputElement>;
  min?: string;
  max?: string;
  error?: string;
}

export function ReturnDateInput({ id, label, value, onChange, onBlur, ref, min, max, error }: ReturnDateInputProps) {
  const day = parseReturnDay(value);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="flex items-center gap-2">
        <Input id={id} ref={ref} value={value} inputMode="numeric" placeholder="DD/MM/AAAA"
          maxLength={10} aria-invalid={Boolean(error)} aria-describedby={error ? id + "-error" : undefined}
          onChange={event => onChange(event.target.value)}
          onBlur={() => { if (day) onChange(displayReturnDay(day)); onBlur?.(); }} />
        <label className="relative flex min-h-11 items-center rounded-xl border border-[var(--color-border)] px-3 text-sm focus-within:ring-2">
          Calendário
          <input type="date" lang="pt-BR" aria-label="Escolher data de devolução no calendário"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full"
            min={min} max={max} value={day}
            onClick={event => event.currentTarget.showPicker?.()}
            onChange={event => onChange(displayReturnDay(event.target.value))} />
        </label>
      </div>
      {error && <p id={id + "-error"} role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
