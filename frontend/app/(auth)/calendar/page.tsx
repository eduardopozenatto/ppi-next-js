"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/Button/Button";
import { PageHeader } from "@/components/shared/PageHeader";
import { api } from "@/lib/api/client";
import { loanDateAfter } from "@/lib/validations/loan";
import { cn } from "@/lib/utils";
import {
  dayNames, eventTypes, formatCalendarDate, formatMonthName, periodDates, periodTitle, shiftDay, shiftPeriod,
  validCalendarDate, effectiveWindowsForDay, windowsLabel, type CalendarEventType, type CalendarView, type CalendarWindow,
} from "@/lib/calendar/dates";
import type { ApiResponse } from "@/types/api";

type View = CalendarView | "day";
type Day = { date: string; effective: CalendarWindow | null; effectiveWindows?: CalendarWindow[]; source: "weekly" | "unpublished" | Exclude<CalendarEventType, "notice"> };
type CalendarEvent = { id: string; date: string; type: CalendarEventType; title: string };
type Period = { days: Day[]; events: CalendarEvent[] };

const views = { day: "Dia", week: "Semana", month: "Mês", year: "Ano" } satisfies Record<View, string>;
const button = "min-h-11 w-auto min-w-0 rounded-lg px-3 py-1.5 text-sm sm:min-w-0";

function hours(day: Day) {
  if (day.source === "unpublished") return "Horário não publicado";
  const windows = effectiveWindowsForDay(day);
  return windows.length ? windowsLabel(windows) : "Fechado";
}

function Events({ entries }: { entries: CalendarEvent[] }) {
  if (!entries.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {entries.map(event => (
        <li key={event.id} className={cn("max-w-full wrap-break-word rounded-md px-2 py-1 text-xs font-medium", eventTypes[event.type].style)}>
          {event.title}
        </li>
      ))}
    </ul>
  );
}

function DayInfo({ day, entries }: { day: Day; entries: CalendarEvent[] }) {
  return (
    <section aria-label="Detalhes do dia" className="space-y-2 rounded-lg border border-[var(--color-border)] p-4">
      <h3 className="font-semibold first-letter:uppercase">{formatCalendarDate(day.date)}</h3>
      <p className="font-medium tabular-nums">{hours(day)}</p>
      <Events entries={entries} />
      {!entries.length && <p className="text-sm text-[var(--color-text-subtle)]">Sem eventos publicados.</p>}
    </section>
  );
}

export default function LibraryCalendarPage() {
  return (
    <div data-wide-calendar="">
      <PageHeader title="Calendário da biblioteca" description="Funcionamento conforme a agenda de empréstimos, no horário de Brasília." />
      <Suspense fallback={<p role="status">Carregando calendário…</p>}><LibraryCalendar /></Suspense>
    </div>
  );
}

function LibraryCalendar() {
  const params = useSearchParams();
  const requestedView = params.get("view");
  const view = requestedView === "day" || requestedView === "week" || requestedView === "year" ? requestedView : "month";
  const today = loanDateAfter(0);
  const requestedDate = params.get("date") ?? "";
  const selected = validCalendarDate(requestedDate) ? requestedDate : today;
  const { from, to } = view === "day" ? { from: selected, to: selected } : periodDates(selected, view);
  const endpoint = `/loans/calendar?from=${from}&to=${to}`;
  const [result, setResult] = useState<{ endpoint: string; data?: Period } | null>(null);
  const [retry, setRetry] = useState(0);
  const current = result?.endpoint === endpoint ? result : null;
  const data = current?.data;

  useEffect(() => {
    let active = true;
    api.get<ApiResponse<Period>>(endpoint, { cache: "no-store" }).then(({ data }) => {
      if (active) setResult({ endpoint, data });
    }).catch(() => {
      if (active) setResult({ endpoint });
    });
    return () => { active = false; };
  }, [endpoint, retry]);

  const eventsByDate = useMemo(() => {
    const entries = new Map<string, CalendarEvent[]>();
    for (const event of data?.events ?? []) {
      const group = entries.get(event.date);
      if (group) group.push(event);
      else entries.set(event.date, [event]);
    }
    return entries;
  }, [data]);

  function navigate(date: string, nextView: View = view) {
    if (!validCalendarDate(date)) return;
    const next = new URL(window.location.href);
    next.searchParams.set("date", date);
    next.searchParams.set("view", nextView);
    if (next.href !== window.location.href) window.history.pushState(null, "", next);
  }

  const previous = view === "day" ? shiftDay(selected, -1) : shiftPeriod(selected, view, -1);
  const following = view === "day" ? shiftDay(selected, 1) : shiftPeriod(selected, view, 1);
  const activeDay = data?.days.find(day => day.date === selected);

  return (
    <section className="min-w-0 space-y-4" aria-label="Agenda da biblioteca">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" className={button} onClick={() => navigate(today)}>Hoje</Button>
          <div role="group" aria-label="Navegar por períodos" className="flex">
            <Button variant="ghost" className={button + " size-11 px-0 sm:w-11"} aria-label="Período anterior" onClick={() => navigate(previous)} disabled={!validCalendarDate(previous)}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6" /></svg>
            </Button>
            <Button variant="ghost" className={button + " size-11 px-0 sm:w-11"} aria-label="Próximo período" onClick={() => navigate(following)} disabled={!validCalendarDate(following)}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6" /></svg>
            </Button>
          </div>
          <h2 className="font-semibold first-letter:uppercase" aria-live="polite">{view === "day" ? formatCalendarDate(selected) : periodTitle(selected, view)}</h2>
        </div>
        <div role="group" aria-label="Visão do calendário" className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--color-border)] p-0.5">
          {(Object.keys(views) as View[]).map(option => (
            <Button variant="ghost" key={option} className={cn(button, "px-2.5", option === view && "bg-[var(--color-bg-subtle)] font-semibold")}
              aria-pressed={option === view} onClick={() => navigate(selected, option)}>{views[option]}</Button>
          ))}
        </div>
      </div>

      {!current && <p role="status" className="text-sm">Carregando calendário…</p>}
      {current && !data && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-4">
          <p role="alert" className="text-sm">Não foi possível carregar o calendário.</p>
          <Button variant="secondary" className={button} onClick={() => { setResult(null); setRetry(value => value + 1); }}>Tentar novamente</Button>
        </div>
      )}
      {data && view === "month" && (
        <div className="overflow-hidden rounded-lg border border-[var(--color-border)]">
          <div className="grid grid-cols-7 border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-center text-xs font-medium">
            {dayNames.map(day => <div className="py-2" key={day} title={day}>{day.slice(0, 3)}</div>)}
          </div>
          <div className="grid auto-rows-fr grid-cols-7">
            {data.days.map((day, i) => {
              const entries = eventsByDate.get(day.date) ?? [];
              return (
                <button type="button" key={day.date} onClick={() => navigate(day.date)}
                  aria-current={day.date === today ? "date" : undefined} aria-pressed={day.date === selected}
                  aria-label={`${formatCalendarDate(day.date)}, ${hours(day)}${entries.length ? `, ${entries.length} evento(s)` : ""}`}
                  className={cn(
                    "min-h-14 min-w-0 border-[var(--color-border)] px-1 py-1 text-left hover:bg-[var(--color-bg-subtle)] sm:min-h-20 sm:px-2",
                    i % 7 !== 6 && "border-r", i < data.days.length - 7 && "border-b",
                    !day.date.startsWith(selected.slice(0, 7)) && "text-[var(--color-text-subtle)]",
                    day.date === selected && "bg-[var(--color-primary)]/10",
                  )}>
                  <span className={cn("inline-flex size-6 items-center justify-center rounded text-sm", day.date === today && "ring-1 ring-inset ring-[var(--color-primary)]")}>
                    {Number(day.date.slice(-2))}
                  </span>
                  <span className="hidden truncate text-xs tabular-nums sm:block">{hours(day)}</span>
                  {entries.length > 0 && (
                    <span className="block truncate px-1 text-xs text-[var(--color-text-subtle)] sm:px-0" aria-hidden>
                      <span className="sm:hidden">• {entries.length}</span>
                      <span className="hidden sm:inline">{entries.map(event => event.title).join(" · ")}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {data && view === "week" && (
        <ul aria-label="Horários da semana" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {data.days.map(day => (
            <li key={day.date} className="grid gap-1.5 px-3 py-2 sm:grid-cols-[minmax(12rem,1fr)_minmax(10rem,0.65fr)_1.5fr] sm:items-center">
              <button type="button" onClick={() => navigate(day.date, "day")}
                aria-current={day.date === today ? "date" : undefined}
                className="min-h-9 text-left text-sm font-semibold first-letter:uppercase hover:underline">
                {formatCalendarDate(day.date)}
              </button>
              <p className="text-sm tabular-nums">{hours(day)}</p>
              <Events entries={eventsByDate.get(day.date) ?? []} />
            </li>
          ))}
        </ul>
      )}
      {data && view === "year" && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 12 }, (_, i) => {
            const month = `${selected.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`;
            const monthDays = data.days.filter(day => day.date.startsWith(month));
            const openDays = monthDays.filter(day => effectiveWindowsForDay(day).length > 0).length;
            const unknownDays = monthDays.filter(day => day.source === "unpublished").length;
            const monthEvents = monthDays.reduce((count, day) => count + (eventsByDate.get(day.date)?.length ?? 0), 0);
            return (
              <button type="button" key={month} onClick={() => navigate(month + "-01", "month")}
                className="space-y-1 rounded-lg border border-[var(--color-border)] p-3 text-left hover:bg-[var(--color-bg-subtle)]">
                <span className="block font-semibold first-letter:uppercase">{formatMonthName(month + "-01")}</span>
                <span className="block text-sm">{openDays} {openDays === 1 ? "dia aberto" : "dias abertos"} · {monthEvents} {monthEvents === 1 ? "evento" : "eventos"}</span>
                {unknownDays > 0 && <span className="block text-xs text-[var(--color-text-subtle)]">{unknownDays} sem horário publicado</span>}
              </button>
            );
          })}
        </div>
      )}
      {activeDay && (view === "day" || view === "month") && <DayInfo day={activeDay} entries={eventsByDate.get(selected) ?? []} />}
    </section>
  );
}
