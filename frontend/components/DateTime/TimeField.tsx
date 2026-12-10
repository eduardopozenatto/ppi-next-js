"use client";

import type { Ref } from "react";
import { Input, type InputProps } from "@/components/Input/Input";
import { time24Pattern, timeEntry } from "@/lib/local-date-time";

interface TimeFieldProps extends Omit<InputProps, "type" | "value" | "defaultValue" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
}

export function TimeField({ onChange, ...props }: TimeFieldProps) {
  return <Input {...props} lang="pt-BR" inputMode="numeric" placeholder="HH:MM" pattern={time24Pattern} maxLength={5}
    onChange={event => onChange(timeEntry(event.target.value))} />;
}
