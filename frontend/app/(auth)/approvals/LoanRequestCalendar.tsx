"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { api } from "@/lib/api/client";
import { displayReturnDay } from "@/lib/validations/loan";
import type { ApiResponse } from "@/types/api";

type Calendar = { revision: number; weekdays: number[]; opening: number; closing: number; blockedDates: string[] };
const endpoint = "/loans/request-calendar";
const weekdays = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function timeLabel(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
}

function minutesFromTime(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function LoanRequestCalendar() {
  const [calendar, setCalendar] = useState<Calendar | "error" | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<Calendar>>(endpoint, { cache: "no-store" })
      .then(({ data }) => { if (current) setCalendar(data); })
      .catch(() => { if (current) setCalendar("error"); });
    return () => { current = false; };
  }, [version]);

  function reload() {
    setCalendar(null);
    setVersion(value => value + 1);
  }

  if (calendar === null) return <p role="status" className="text-sm">Carregando calendário…</p>;
  if (calendar === "error") return (
    <div className="space-y-2">
      <p role="alert" className="text-sm">Não foi possível carregar o calendário.</p>
      <Button variant="secondary" onClick={reload}>Tentar novamente</Button>
    </div>
  );
  return <CalendarEditor initial={calendar} onReload={reload} />;
}

function CalendarEditor({ initial, onReload }: { initial: Calendar; onReload: () => void }) {
  const [calendar, setCalendar] = useState(initial);
  const [days, setDays] = useState(initial.weekdays);
  const [opening, setOpening] = useState(timeLabel(initial.opening));
  const [closing, setClosing] = useState(initial.closing === 1440 ? "" : timeLabel(initial.closing));
  const [blockedDates, setBlockedDates] = useState(initial.blockedDates);
  const [date, setDate] = useState("");
  const dateInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function addDate() {
    if (!date || blockedDates.includes(date)) {
      dateInput.current?.focus();
      return;
    }
    setBlockedDates([...blockedDates, date].sort());
    setDate("");
    dateInput.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setStatus("");
    const start = minutesFromTime(opening);
    const end = closing ? minutesFromTime(closing) : 1440;
    if (!days.length || !Number.isFinite(start) || start >= end) {
      setError("Selecione ao menos um dia e informe um término posterior ao início.");
      return;
    }

    setError("");
    setSaving(true);
    try {
      const { data } = await api.put<ApiResponse<Calendar>>(endpoint, {
        revision: calendar.revision, weekdays: days, opening: start, closing: end, blockedDates,
      });
      setCalendar(data);
      setStatus("Calendário salvo.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar o calendário.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="loan-calendar-title" className="max-w-3xl space-y-4">
      <div>
        <h2 id="loan-calendar-title" className="text-lg font-semibold">Calendário de solicitações</h2>
        <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
          Defina quando novos pedidos podem ser enviados. O horário segue Brasília.
        </p>
      </div>

      <form onSubmit={save} className="space-y-4">
        <fieldset disabled={saving} className="space-y-3 rounded-xl border border-[var(--color-border)] p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold">Horário semanal</legend>
          <div className="flex flex-wrap gap-2">
            {weekdays.map((label, index) => {
              const day = index + 1;
              return (
                <label key={label} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-2.5 text-sm has-checked:bg-[var(--color-bg-subtle)]">
                  <input type="checkbox" checked={days.includes(day)} className="accent-[var(--color-primary)]"
                    onChange={event => setDays(event.target.checked ? [...days, day] : days.filter(value => value !== day))} />
                  {label}
                </label>
              );
            })}
          </div>
          <Button variant="ghost" className="min-h-11 w-auto px-2 py-2 text-sm sm:min-w-0" onClick={() => setDays([1, 2, 3, 4, 5])}>
            Selecionar segunda a sexta
          </Button>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input type="time" label="Início" value={opening} onChange={event => setOpening(event.target.value)} required />
            <Input type="time" label="Término (vazio = meia-noite)" value={closing} onChange={event => setClosing(event.target.value)} />
          </div>
        </fieldset>

        <fieldset disabled={saving} className="space-y-3 rounded-xl border border-[var(--color-border)] p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold">Datas bloqueadas</legend>
          <p className="text-sm text-[var(--color-text-subtle)]">O bloqueio vale pelo dia inteiro, mesmo que ele faça parte do horário semanal.</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-[1_1_10rem]">
              <Input ref={dateInput} type="date" label="Data a bloquear" value={date}
                onChange={event => setDate(event.target.value)}
                onKeyDown={event => { if (event.key === "Enter" && date) { event.preventDefault(); addDate(); } }} />
            </div>
            <Button variant="secondary" className="min-h-11 w-auto py-2" onClick={addDate} disabled={!date || blockedDates.includes(date)}>
              Adicionar data
            </Button>
          </div>
          {blockedDates.length ? (
            <ul className="divide-y divide-[var(--color-border)]">
              {blockedDates.map(day => (
                <li key={day} className="flex items-center justify-between gap-2 py-1">
                  <time dateTime={day} className="text-sm tabular-nums">{displayReturnDay(day)}</time>
                  <Button variant="ghost" className="min-h-11 w-auto px-2 py-2 text-sm sm:min-w-0"
                    aria-label={`Remover bloqueio de ${displayReturnDay(day)}`}
                    onClick={() => { setBlockedDates(blockedDates.filter(value => value !== day)); dateInput.current?.focus(); }}>
                    Remover
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[var(--color-text-subtle)]">Nenhuma data bloqueada.</p>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
        {status && <p role="status" className="text-sm">{status}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="w-auto py-2 [.dark_&]:text-slate-950" disabled={saving}>
            {saving ? "Salvando…" : "Salvar calendário"}
          </Button>
          <Button variant="secondary" className="w-auto py-2" disabled={saving} onClick={onReload}>
            Recarregar calendário
          </Button>
        </div>
      </form>
    </section>
  );
}
