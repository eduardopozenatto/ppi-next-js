"use client";

import type { Ref } from "react";
import { DateField } from "@/components/DateTime/DateField";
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
      <DateField id={id} ref={ref} label={label} displayValue value={value} onChange={onChange}
        min={min} max={max} weekdaysOnly={weekdaysOnly} aria-invalid={Boolean(validationError)} aria-describedby={errorId}
        onBlur={() => {
          if (day && displayReturnDay(day) !== value) onChange(displayReturnDay(day));
          onBlur?.();
        }} />
      {validationError && <p id={errorId} role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{validationError}</p>}
    </div>
  );
}
