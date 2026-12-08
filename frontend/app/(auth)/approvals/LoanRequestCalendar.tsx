"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/Button/Button";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { formatAppointment } from "@/lib/loan-appointment";
import { Input } from "@/components/Input/Input";
import { loanDateAfter } from "@/lib/validations/loan";
import { cn } from "@/lib/utils";
import { CalendarDaySummary, CalendarMonth, CalendarWeek, CalendarYear } from "./CalendarViews";
import {
  calendarAccessDenied, CalendarBulkEditor, CalendarDialog, CalendarEventEditor, CalendarWeeklyEditor, fetchCalendarPeriod,
} from "./CalendarEditor";
import {
  addCalendarRange, calendarSelectionLimit, formatCalendarDate, periodDates, periodTitle, shiftPeriod, validCalendarDate, type CalendarEvent, type CalendarPeriod, type CalendarView, type WeeklyRule,
} from "@/lib/calendar/dates";

type EditorSelection = { kind: "weekly" } | { kind: "bulk"; date: string; dates?: string[] } | { kind: "event"; date: string; event?: CalendarEvent; opening?: number };
type Editor = EditorSelection & { weekly: WeeklyRule };
type LoadResult = { key: string; data?: CalendarPeriod; error?: "forbidden" | "unavailable" };
const button = "min-h-11 w-auto min-w-0 rounded-lg sm:min-w-0 px-3 py-2 text-sm";
const selectionLimitMessage = `Selecione até ${calendarSelectionLimit} datas por lote.`;
const views = { week: "Semana", month: "Mês", year: "Ano" } satisfies Record<CalendarView, string>;

export function LoanRequestCalendar({ onAccessDenied }: { onAccessDenied: () => void }) {
  const params = useSearchParams();
  const wantedView = params.get("calendarView");
  const view = wantedView === "week" || wantedView === "year" ? wantedView : "month";
  const today = loanDateAfter(0);
  const requestedDate = params.get("date") ?? "";
  const selected = validCalendarDate(requestedDate) ? requestedDate : today;
  const { from, to } = periodDates(selected, view);
  const key = from + ":" + to;
  const [snapshot, setSnapshot] = useState<LoadResult | null>(null);
  const [retry, setRetry] = useState(0);
  const queueUpdate = useLoanUpdate("queue");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [status, setStatus] = useState("");
  const [selectedDates, setSelectedDates] = useState<Set<string> | null>(null);
  const [range, setRange] = useState({ from: selected, to: selected });
  const [selectionError, setSelectionError] = useState("");
  const anchor = useRef<string | null>(null);
  const calendar = useRef<HTMLElement>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const current = snapshot?.key === key ? snapshot : null;
  const data = current?.data;

  useEffect(() => {
    let active = true;
    fetchCalendarPeriod(from, to).then(data => {
      if (active) setSnapshot({ key, data });
    }).catch(error => {
      if (!active) return;
      const forbidden = calendarAccessDenied(error);
      setSnapshot({ key, error: forbidden ? "forbidden" : "unavailable" });
      if (forbidden) onAccessDenied();
    });
    return () => { active = false; };
  }, [from, to, key, retry, queueUpdate, onAccessDenied]);

  useEffect(() => {
    const close = () => setEditor(null);
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);

  const events = useMemo(() => {
    const byDate = new Map<string, CalendarEvent[]>();
    for (const event of data?.events ?? []) {
      const entries = byDate.get(event.date);
      if (entries) entries.push(event);
      else byDate.set(event.date, [event]);
    }
    return byDate;
  }, [data]);
  const selecting = view === "month" && selectedDates !== null;
  const activeDay = data?.days.find(day => day.date === selected);
  const previous = shiftPeriod(selected, view, -1);
  const following = shiftPeriod(selected, view, 1);

  function navigate(date: string, nextView = view) {
    if (!validCalendarDate(date) || (requestedDate === date && wantedView === nextView)) return;
    const next = new URL(window.location.href);
    next.searchParams.set("calendarView", nextView);
    next.searchParams.set("date", date);
    if (next.href !== window.location.href) window.history.pushState(null, "", next);
  }

  function refresh() {
    setRetry(value => value + 1);
  }

  function openEditor(config: EditorSelection, trigger: HTMLElement) {
    if (!data) return;
    dialogTrigger.current = trigger;
    setStatus("");
    setEditor({ ...config, weekly: data.weekly });
  }

  function restoreFocus() {
    const target = dialogTrigger.current;
    if (target?.isConnected) target.focus();
    else toolbar.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }

  function closeEditor() {
    setEditor(null);
    requestAnimationFrame(restoreFocus);
  }

  function startSelection() {
    anchor.current = null;
    setSelectedDates(new Set());
    setRange({ from: selected, to: selected });
    setSelectionError("");
    setStatus("");
    requestAnimationFrame(() => calendar.current?.querySelector<HTMLElement>('input[data-calendar-date][tabindex="0"]')?.focus());
  }

  function clearSelection(exit = false) {
    anchor.current = null;
    setSelectedDates(exit ? null : new Set());
    setSelectionError("");
    if (exit) requestAnimationFrame(() => {
      const trigger = toolbar.current?.querySelector<HTMLButtonElement>("button[data-calendar-selection-trigger]:not(:disabled)");
      (trigger ?? toolbar.current?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
    });
  }

  function toggleDate(date: string, extend: boolean, isolated: boolean) {
    if (!selectedDates) return;
    if (extend && anchor.current) {
      const [from, to] = [anchor.current, date].sort();
      const next = addCalendarRange(selectedDates, from, to);
      if (!next) {
        setSelectionError(selectionLimitMessage);
        return;
      }
      setSelectedDates(next);
    } else {
      if (!selectedDates.has(date) && selectedDates.size >= calendarSelectionLimit) {
        setSelectionError(selectionLimitMessage);
        return;
      }
      const next = new Set(selectedDates);
      if (!next.delete(date)) next.add(date);
      if (!isolated && !extend) anchor.current = date;
      setSelectedDates(next);
    }
    setSelectionError("");
  }

  function addRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDates) return;
    if (!validCalendarDate(range.from) || !validCalendarDate(range.to) || range.from > range.to) {
      setSelectionError("Informe um intervalo de datas válido.");
      return;
    }
    const next = addCalendarRange(selectedDates, range.from, range.to);
    if (next) setSelectedDates(next);
    setSelectionError(next ? "" : selectionLimitMessage);
  }

  function finish(message: string, date?: string) {
    if (date && date !== selected) navigate(date);
    setStatus(message);
    refresh();
    closeEditor();
    if (selecting) clearSelection(true);
  }

  function openDate(date: string, trigger: HTMLElement, opening?: number) {
    if (!validCalendarDate(date)) return;
    const existing = events.get(date)?.find(event => event.type !== "notice");
    if (existing) openEvent(existing, trigger);
    else openNewEvent(date, trigger, opening);
  }

  function openNewEvent(date: string, trigger: HTMLElement, opening?: number) {
    openEditor({ kind: "event", date, opening }, trigger);
    navigate(date);
  }

  function openEvent(event: CalendarEvent, trigger: HTMLElement) {
    openEditor({ kind: "event", date: event.date, event }, trigger);
    navigate(event.date);
  }

  const selection = { selected, today, events, onDate: openDate, onEvent: openEvent };
  const editorActions = { onClose: closeEditor, onRefresh: refresh, onDenied: onAccessDenied };

  return (
    <section ref={calendar} aria-label="Calendário de solicitações" onKeyDown={event => {
      if (event.key === "Escape" && selecting && !editor) clearSelection(true);
    }} className="flex min-h-[max(26rem,calc(100dvh-12rem))] min-w-0 flex-col gap-3">
      <div ref={toolbar} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="secondary" className={button} onClick={() => navigate(today)}>Hoje</Button>
          <div role="group" aria-label="Navegar por períodos" className="flex">
            <Button variant="ghost" className={button + " size-11 px-0 sm:w-11"} aria-label="Período anterior" onClick={() => navigate(previous)} disabled={!validCalendarDate(previous)}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6" /></svg>
            </Button>
            <Button variant="ghost" className={button + " size-11 px-0 sm:w-11"} aria-label="Próximo período" onClick={() => navigate(following)} disabled={!validCalendarDate(following)}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6" /></svg>
            </Button>
          </div>
          <h2 className="font-semibold first-letter:uppercase text-[var(--color-text)] sm:text-lg">{periodTitle(selected, view)}</h2>
        </div>
        {!selecting && (
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Visão do calendário" className="inline-flex rounded-lg border border-[var(--color-border)] p-0.5">
              {(Object.keys(views) as CalendarView[]).map(option => (
                <Button variant="ghost" key={option} className={cn(button, "min-h-9 px-2.5 py-1.5", option === view && "bg-[var(--color-bg-subtle)] font-semibold")}
                  aria-pressed={option === view} onClick={() => navigate(selected, option)}>{views[option]}</Button>
              ))}
            </div>
            {view === "month" && (
              <Button data-calendar-selection-trigger="" variant="secondary" className={button} disabled={!data} onClick={startSelection}>
                Selecionar datas
              </Button>
            )}
            <Button variant="secondary" className={button} disabled={!data} onClick={e => openEditor({ kind: "weekly" }, e.currentTarget)}>Horário padrão</Button>
            <Button variant="secondary" className={button} disabled={!data} onClick={e => openEditor({ kind: "bulk", date: selected }, e.currentTarget)}>Aplicar em vários dias</Button>
            <Button className={button + " [.dark_&]:text-slate-950"} disabled={!data} onClick={e => openNewEvent(selected, e.currentTarget)}>Novo evento</Button>
          </div>
        )}
      </div>

      {selecting && (
        <section aria-label="Seleção de datas" className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
          <form onSubmit={addRange} className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <Input type="date" label="De" value={range.from} required
                onChange={event => setRange({ ...range, from: event.target.value })} />
              <Input type="date" label="Até" value={range.to} required
                onChange={event => setRange({ ...range, to: event.target.value })} />
            </div>
            <Button type="submit" variant="secondary" className={button}>Adicionar intervalo</Button>
          </form>
          <p className="text-xs text-[var(--color-text-subtle)]">Marque uma data com toque, Espaço ou Ctrl/Cmd + clique. Use Shift + clique para marcar um intervalo.</p>
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="mr-auto text-sm font-medium">
              {selectedDates.size === 1 ? "1 data selecionada" : `${selectedDates.size} datas selecionadas`}
            </p>
            <Button variant="ghost" className={button} disabled={!selectedDates.size} onClick={() => clearSelection()}>
              Limpar seleção
            </Button>
            <Button variant="secondary" className={button} onClick={() => clearSelection(true)}>Cancelar seleção</Button>
            <Button className={button + " [.dark_&]:text-slate-950"} disabled={!data || !selectedDates.size} onClick={event => {
              const dates = [...selectedDates].sort();
              openEditor({ kind: "bulk", date: dates[0], dates }, event.currentTarget);
            }}>Aplicar horários</Button>
          </div>
          {selectionError && <p role="alert" className="text-sm text-[var(--color-danger)]">{selectionError}</p>}
        </section>
      )}

      {status && <p role="status" className="text-sm text-[var(--color-text-subtle)]">{status}</p>}
      {!current && <p role="status" className="py-4 text-sm">Carregando calendário…</p>}
      {current?.error === "forbidden" && <p role="alert" className="py-4 text-sm text-[var(--color-danger)]">Seu acesso ao calendário mudou.</p>}
      {current?.error === "unavailable" && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-4">
          <p role="alert" className="text-sm">Não foi possível carregar o calendário neste período.</p>
          <Button variant="secondary" className={button} onClick={refresh}>Tentar novamente</Button>
        </div>
      )}

      {[
        { label: "retiradas confirmadas", dates: data?.pickupConflicts },
        { label: "devoluções agendadas", dates: data?.returnConflicts },
      ].map(({ label, dates }) => dates?.length ? (
        <section key={label} className="rounded-lg border border-[var(--color-border)] p-3 text-sm">
          <p role="status">
            Há {label} fora do horário atual do Cronograma em{" "}
            {dates.length === 1 ? formatCalendarDate(dates[0]) : `${dates.length} dias deste período`}.
            Confira os agendamentos antes do atendimento.
          </p>
          {dates.length > 1 && (
            <details className="mt-2">
              <summary className="cursor-pointer">Ver datas em conflito</summary>
              <ul className="mt-1 max-h-40 overflow-y-auto">
                {dates.map(date => <li key={date}>{formatCalendarDate(date)}</li>)}
              </ul>
            </details>
          )}
        </section>
      ) : null)}
      {!!data?.pickups?.length && (
        <details className="rounded-lg border border-[var(--color-border)] p-3 text-sm">
          <summary className="cursor-pointer font-medium">Retiradas confirmadas ({data.pickups.length})</summary>
          <ul className="mt-2 max-h-64 divide-y divide-[var(--color-border)] overflow-y-auto">
            {data.pickups.map(pickup => (
              <li key={pickup.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                <time dateTime={pickup.at}>{formatAppointment(pickup.at)}</time>
                <span>{pickup.borrowerName}</span>
                {pickup.conflict && <strong className="text-[var(--color-danger)]">Fora do horário atual</strong>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {data && view === "month" && (
        <CalendarMonth {...selection} days={data.days} batch={selecting ? { dates: selectedDates, onToggle: toggleDate } : undefined} onSummary={date => {
          navigate(date);
          requestAnimationFrame(() => summary.current?.focus());
        }} />
      )}
      {data && view === "week" && (
        <CalendarWeek {...selection} days={data.days} onSelect={navigate} />
      )}
      {data && view === "year" && (
        <CalendarYear {...selection} onSelect={date => navigate(date, "month")} />
      )}
      {activeDay && view !== "year" && !selecting && (
        <div ref={summary} tabIndex={-1} className="focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
          <CalendarDaySummary day={activeDay} events={events.get(selected) ?? []} onDate={openNewEvent} onEvent={openEvent} />
        </div>
      )}

      {editor && (
        <CalendarDialog
          title={editor.kind === "weekly" ? "Horário padrão" : editor.kind === "bulk" ? "Configurar vários dias" : editor.event ? "Detalhes do evento" : "Novo evento"}
          onClose={closeEditor}>
          {editor.kind === "weekly"
            ? <CalendarWeeklyEditor initial={editor.weekly} {...editorActions} onSaved={finish} />
            : editor.kind === "bulk"
              ? <CalendarBulkEditor date={editor.date} weekly={editor.weekly} initialDates={editor.dates} onClose={closeEditor} onDenied={onAccessDenied}
                  onSaved={(count, date) => finish(count === 1 ? "Exceção cadastrada em 1 dia." : `Exceções cadastradas em ${count} dias.`, date)} />
              : <CalendarEventEditor
                date={editor.date} initial={editor.event} opening={editor.opening} weekly={data?.weekly ?? editor.weekly}
                periodEvents={data?.events ?? []} {...editorActions} onSaved={(date, message) => finish(message, date)}
              />}
        </CalendarDialog>
      )}
    </section>
  );
}
