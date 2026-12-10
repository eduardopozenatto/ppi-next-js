"use client";

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { Input, type InputProps } from "@/components/Input/Input";
import { Button } from "@/components/Button/Button";
import { dayNames, formatCalendarDate, periodDates, periodTitle, shiftDay, shiftPeriod } from "@/lib/calendar/dates";
import { dateEntry, displayReturnDay, parseReturnDay } from "@/lib/local-date-time";

const campusDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const weekHeadings = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const firstDay = "0001-01-01";
const lastDay = "9998-12-31";

export interface DateFieldProps extends Omit<InputProps, "type" | "value" | "defaultValue" | "min" | "max" | "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  weekdaysOnly?: boolean;
  displayValue?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function DateField({
  label, value, onChange, id, ref, min = firstDay, max = lastDay, weekdaysOnly,
  displayValue = false, disabled, ...props
}: DateFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ value: string; text: string }>();
  const selected = displayValue ? parseReturnDay(value) : value;
  const text = displayValue ? value : draft?.value === value ? draft.text : displayReturnDay(value);

  function change(textValue: string) {
    if (displayValue) {
      onChange(textValue);
      return;
    }
    const day = parseReturnDay(textValue);
    setDraft({ value: day, text: textValue });
    onChange(day);
  }

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-28 flex-1">
          <Input {...props} id={inputId} ref={ref} lang="pt-BR" disabled={disabled} value={text}
            inputMode="numeric" placeholder="DD/MM/AAAA" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxLength={10}
            onChange={event => change(dateEntry(event.target.value))} />
        </div>
        <Button variant="secondary" className="min-h-11 w-auto shrink-0 px-2.5 py-2 text-sm sm:min-w-0"
          disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-label={`Abrir calendário para ${label}`}
          onClick={() => setOpen(true)}>
          Calendário
        </Button>
      </div>
      {open && <DateCalendar selected={selected} min={min} max={max} weekdaysOnly={weekdaysOnly}
        onClose={() => setOpen(false)} onSelect={day => {
          setDraft(undefined);
          onChange(displayValue ? displayReturnDay(day) : day);
        }} />}
    </div>
  );
}

function DateCalendar({ selected, min, max, weekdaysOnly, onClose, onSelect }: {
  selected: string;
  min: string;
  max: string;
  weekdaysOnly?: boolean;
  onClose: () => void;
  onSelect: (day: string) => void;
}) {
  const today = campusDay.format(new Date());
  const initial = selected || today;
  const [month, setMonth] = useState(() => (initial < min ? min : initial > max ? max : initial).slice(0, 7) + "-01");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { from, to } = periodDates(month, "month");
  const dates: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) dates.push(day);
  const prev = shiftPeriod(month, "month", -1);
  const next = shiftPeriod(month, "month", 1);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      element.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')?.focus();
    }
  }, []);

  return (
    <dialog ref={dialog} lang="pt-BR" aria-labelledby={titleId}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dialog.current?.close();
      }}
      onCancel={event => event.stopPropagation()} onClose={event => { event.stopPropagation(); onClose(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-sm rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-[var(--color-text)] backdrop:bg-black/50">
      <div className="mb-2 flex items-center justify-between gap-1">
        <Button variant="ghost" className="min-h-10 w-auto px-2 py-1 text-sm sm:min-w-0"
          aria-label="Mês anterior" disabled={month.slice(0, 7) <= min.slice(0, 7)} onClick={() => setMonth(prev)}>‹</Button>
        <h2 id={titleId} aria-live="polite" className="text-center text-sm font-semibold">{periodTitle(month, "month")} de {month.slice(0, 4)}</h2>
        <Button variant="ghost" className="min-h-10 w-auto px-2 py-1 text-sm sm:min-w-0"
          aria-label="Próximo mês" disabled={next.slice(0, 7) > max.slice(0, 7)} onClick={() => setMonth(next)}>›</Button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {weekHeadings.map((heading, i) => (
          <abbr key={heading} title={dayNames[i]} className="px-0.5 py-1 text-center text-xs font-semibold text-[var(--color-text-subtle)] no-underline">{heading}</abbr>
        ))}
        {dates.map((day, index) => {
          if (!day.startsWith(month.slice(0, 7))) return <span key={day} />;
          const disabled = day < min || day > max || (weekdaysOnly && index % 7 >= 5);
          return (
            <button key={day} type="button" disabled={disabled}
              aria-label={formatCalendarDate(day)} aria-pressed={day === selected}
              aria-current={day === today ? "date" : undefined}
              className="min-h-9 rounded-lg text-sm tabular-nums hover:bg-[var(--color-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] aria-[current=date]:font-bold aria-pressed:bg-[var(--color-primary)] aria-pressed:text-white disabled:opacity-40"
              onClick={() => { onSelect(day); dialog.current?.close(); }}>
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-end border-t border-[var(--color-border)] pt-2">
        <Button variant="ghost" className="w-auto px-2.5 py-2 text-sm sm:min-w-0"
          onClick={() => dialog.current?.close()}>Fechar</Button>
      </div>
    </dialog>
  );
}
