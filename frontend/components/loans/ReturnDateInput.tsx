"use client";

import type { Ref } from "react";
import { Input } from "@/components/Input/Input";
import { displayReturnDay, isWeekday, parseReturnDay, returnWeekdayError } from "@/lib/validations/loan";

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
  weekdaysOnly?: boolean;
}

export function ReturnDateInput({ id, label, value, onChange, onBlur, ref, min, max, error, weekdaysOnly }: ReturnDateInputProps) {
  const day = parseReturnDay(value);
  const validationError = weekdaysOnly && day && !isWeekday(day) ? returnWeekdayError : error;
  const errorId = validationError ? id + "-error" : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="flex items-center gap-2">
        <Input id={id} ref={ref} value={value} inputMode="numeric" placeholder="DD/MM/AAAA"
          maxLength={10} aria-invalid={Boolean(validationError)} aria-describedby={errorId}
          onChange={event => onChange(event.target.value)}
          onBlur={() => {
            if (day && displayReturnDay(day) !== value) onChange(displayReturnDay(day));
            onBlur?.();
          }} />
        <label className="relative flex min-h-11 items-center rounded-xl border border-[var(--color-border)] px-3 text-sm focus-within:ring-2">
          Calendário
          <input type="date" lang="pt-BR" aria-label="Escolher data de devolução no calendário"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full"
            min={min} max={max} value={day} aria-invalid={Boolean(validationError)} aria-describedby={errorId}
            onClick={event => event.currentTarget.showPicker?.()}
            onChange={event => onChange(displayReturnDay(event.target.value))} />
        </label>
      </div>
      {validationError && <p id={errorId} role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{validationError}</p>}
    </div>
  );
}
