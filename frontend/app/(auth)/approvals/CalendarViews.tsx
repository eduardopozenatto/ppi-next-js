import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { Button } from "@/components/Button/Button";
import { cn } from "@/lib/utils";
import {
  dayNames, effectiveWindowsForDay, eventTypes, formatCalendarDate, formatMonthName, hourLabel, periodDates, shiftDay, validCalendarDate, windowsLabel,
  type CalendarDay, type CalendarEvent,
} from "@/lib/calendar/dates";

type DateProps = { selected: string; today: string };
type SelectionProps = DateProps & {
  onDate: (date: string, trigger: HTMLElement, opening?: number) => void;
  onEvent: (event: CalendarEvent, trigger: HTMLElement) => void;
};

const gridFocus = "focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]";
const hourHeight = 34;
const hours = Array.from({ length: 24 }, (_, hour) => hour * 60);

function onDateKey(event: KeyboardEvent<HTMLElement>) {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-calendar-date]");
  if (!button) return;
  const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const offset = offsets[event.key];
  if (!offset || !button.dataset.calendarDate) return;
  event.preventDefault();
  const nextDate = shiftDay(button.dataset.calendarDate, offset);
  const next = event.currentTarget.querySelector<HTMLElement>(`[data-calendar-date="${nextDate}"]`);
  if (!next) return;
  button.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

function DateButton({ date, selected, today, focusDate, onClick, className, hasEvents, inactive, fillCell }: DateProps & {
  date: string;
  focusDate: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  hasEvents?: boolean;
  inactive?: boolean;
  fillCell?: boolean;
}) {
  return (
    <button
      type="button" data-calendar-date={date} tabIndex={date === focusDate ? 0 : -1}
      aria-current={date === today ? "date" : undefined} aria-pressed={date === selected}
      aria-label={formatCalendarDate(date) + (hasEvents ? ", com eventos" : "")}
      onClick={onClick}
      className={cn(
        "flex min-w-0 items-center justify-center rounded-md text-sm tabular-nums hover:bg-[var(--color-bg-subtle)]",
        fillCell && "after:absolute after:inset-0 after:content-['']",
        gridFocus, inactive && "text-[var(--color-text-subtle)]",
        date === selected && "bg-[var(--color-primary)]/15 font-semibold",
        date === today && "font-bold ring-1 ring-inset ring-[var(--color-primary)]",
        className,
      )}
    >
      <span className="relative inline-flex items-center justify-center">
        {Number(date.slice(-2))}
        {hasEvents && <span aria-hidden className="absolute -bottom-1 size-1 rounded-full bg-[var(--color-primary)]" />}
      </span>
    </button>
  );
}

function EventButton({ event, onEvent, compact = false }: {
  event: CalendarEvent;
  onEvent: SelectionProps["onEvent"];
  compact?: boolean;
}) {
  const meta = eventTypes[event.type];
  return (
    <button
      type="button" title={`${meta.name} · ${event.title}`}
      aria-label={`${meta.name}: ${event.title}, ${formatCalendarDate(event.date)}`}
      onClick={e => onEvent(event, e.currentTarget)}
      className={cn("block w-full truncate rounded px-1.5 py-1 text-left text-xs font-medium hover:underline", meta.style, gridFocus)}
    >
      {compact ? event.title : `${meta.name} · ${event.title}`}
    </button>
  );
}

export function CalendarDaySummary({ day, events, onDate, onEvent }: {
  day: CalendarDay;
  events: CalendarEvent[];
  onDate: SelectionProps["onDate"];
  onEvent: SelectionProps["onEvent"];
}) {
  return (
    <section aria-label="Agenda do dia" className="space-y-2 rounded-lg border border-[var(--color-border)] px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold first-letter:uppercase">{formatCalendarDate(day.date)}</h3>
          <p className="text-xs text-[var(--color-text-subtle)]">
            {day.source === "weekly" ? "Envio de pedidos" : eventTypes[day.source].name} · {windowsLabel(effectiveWindowsForDay(day))}
          </p>
        </div>
        <Button variant="secondary" className="min-h-10 w-auto min-w-0 rounded-lg sm:min-w-0 px-3 py-1.5 text-sm" onClick={e => onDate(day.date, e.currentTarget)}>Adicionar evento</Button>
      </div>
      {events.length > 0 && (
        <ul className="space-y-1">{events.map(event => (
          <li key={event.id}><EventButton event={event} onEvent={onEvent} /></li>
        ))}</ul>
      )}
    </section>
  );
}

export function CalendarMonth({ days, events, selected, today, onDate, onEvent, onSummary, batch }: SelectionProps & {
  days: CalendarDay[];
  events: Map<string, CalendarEvent[]>;
  onSummary: (date: string) => void;
  batch?: { dates: ReadonlySet<string>; onToggle: (date: string, range: boolean, isolated: boolean) => void };
}) {
  return (
    <div className="flex min-h-[24rem] flex-1 flex-col overflow-hidden rounded-lg border border-[var(--color-border)]">
      <div aria-hidden className="grid grid-cols-7 border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)]">
        {dayNames.map(name => <div key={name} className="py-2 text-center text-xs font-medium text-[var(--color-text-subtle)]">{name.slice(0, 3)}</div>)}
      </div>
      <div onKeyDown={onDateKey} className="grid flex-1 auto-rows-fr grid-cols-7">
        {days.map(({ date }, index) => {
          const entries = events.get(date) ?? [];
          const inactive = !date.startsWith(selected.slice(0, 7));
          const checked = batch?.dates.has(date) ?? false;
          return (
            <div key={date} className={cn(
              "relative min-h-11 min-w-0 border-[var(--color-border)] p-0.5 sm:min-h-23 sm:p-1",
              index % 7 !== 6 && "border-r", index < days.length - 7 && "border-b",
              checked ? "bg-[var(--color-primary)]/15" : inactive && "bg-[var(--color-bg-subtle)]/55",
            )}>
              {batch ? (
                <label className={cn(
                  "absolute inset-0.5 flex cursor-pointer select-none flex-col items-center justify-center gap-0.5 rounded-md text-xs hover:bg-[var(--color-bg-subtle)] focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--color-primary)] sm:flex-row sm:items-start sm:justify-start sm:gap-1.5 sm:px-1 sm:pt-2.5",
                  inactive && !checked && "text-[var(--color-text-subtle)]",
                  date === today && "font-bold",
                )} onClick={event => {
                  if (event.target instanceof HTMLInputElement || (!event.shiftKey && !event.ctrlKey && !event.metaKey)) return;
                  if (!validCalendarDate(date)) return;
                  event.preventDefault();
                  batch.onToggle(date, event.shiftKey, event.ctrlKey || event.metaKey);
                }}>
                  <input
                    type="checkbox" data-calendar-date={date} tabIndex={date === selected ? 0 : -1}
                    aria-label={formatCalendarDate(date) + (entries.length ? ", com eventos" : "")}
                    aria-current={date === today ? "date" : undefined}
                    checked={checked} disabled={!validCalendarDate(date)} className="size-3.5 shrink-0 accent-[var(--color-primary)]"
                    onChange={event => {
                      const click = event.nativeEvent;
                      batch.onToggle(date, click instanceof MouseEvent && click.shiftKey,
                        click instanceof MouseEvent && (click.ctrlKey || click.metaKey));
                    }}
                  />
                  <span aria-hidden className="tabular-nums">{Number(date.slice(-2))}</span>
                </label>
              ) : (
                <>
                  <DateButton
                    date={date} selected={selected} today={today} focusDate={selected} inactive={inactive} fillCell
                    hasEvents={entries.length > 0} onClick={e => onDate(date, e.currentTarget)}
                    className="h-10 w-full sm:h-7 sm:w-8"
                  />
                  <div className="pointer-events-none relative z-10 mt-1 hidden space-y-0.5 sm:block [&>button]:pointer-events-auto">
                    {entries.slice(0, 2).map(event => <EventButton key={event.id} event={event} onEvent={onEvent} compact />)}
                    {entries.length > 2 && (
                      <button type="button" onClick={() => onSummary(date)} className={cn("w-full truncate rounded px-1 text-left text-xs text-[var(--color-text-subtle)] hover:underline", gridFocus)}>
                        +{entries.length - 2} <span className="sr-only">eventos em {formatCalendarDate(date)}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarWeek({ days, events, selected, today, onDate, onEvent, onSelect }: SelectionProps & {
  days: CalendarDay[];
  events: Map<string, CalendarEvent[]>;
  onSelect: (date: string) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const earliest = Math.min(...days.map(day => effectiveWindowsForDay(day)[0]?.opening ?? 1440));
  const startHour = Math.min(7, earliest === 0 ? 0 : Math.floor(earliest / 60));
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = startHour * hourHeight;
  }, [startHour, days]);

  return (
    <>
      <div className="grid grid-cols-7 gap-1 sm:hidden" onKeyDown={onDateKey}>
        {days.map(({ date }, i) => (
          <div key={date} className="min-w-0 text-center">
            <span aria-hidden className="text-xs text-[var(--color-text-subtle)]">{dayNames[i].slice(0, 3)}</span>
            <DateButton
              date={date} selected={selected} today={today} focusDate={selected} hasEvents={events.has(date)}
              onClick={e => {
                const hasException = events.get(date)?.some(event => event.type !== "notice");
                if (hasException) onDate(date, e.currentTarget);
                else onSelect(date);
              }} className="h-11 w-full"
            />
          </div>
        ))}
      </div>
      <div ref={scroll} className="hidden min-h-80 max-h-[max(20rem,calc(100dvh-19rem))] flex-1 overflow-auto rounded-lg border border-[var(--color-border)] sm:block"
        tabIndex={0} aria-label="Grade horária da semana">
        <div className="sticky top-0 z-20 grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)]" onKeyDown={onDateKey}>
          <div className="self-center text-center text-xs text-[var(--color-text-subtle)]">BRT</div>
          {days.map((day, i) => (
            <div key={day.date} className="min-w-0 space-y-1 border-l border-[var(--color-border)] px-1 py-1.5 lg:px-2">
              <div className="flex flex-wrap items-center gap-x-1">
                <span aria-hidden className="text-xs text-[var(--color-text-subtle)]">{dayNames[i].slice(0, 3)}</span>
                <DateButton date={day.date} selected={selected} today={today} focusDate={selected} onClick={e => onDate(day.date, e.currentTarget)} className="size-7" />
              </div>
              <p className="break-words text-xs font-medium">
                {day.source !== "weekly" && <span className="block">{eventTypes[day.source].name}</span>}
                {windowsLabel(effectiveWindowsForDay(day))}
              </p>
              {events.get(day.date)?.slice(0, 2).map(event => <EventButton key={event.id} event={event} onEvent={onEvent} compact />)}
              {(events.get(day.date)?.length ?? 0) > 2 && (
                <button type="button" onClick={() => onSelect(day.date)} className={cn("rounded px-1 text-xs hover:underline", gridFocus)}
                  aria-label={`Mostrar mais eventos em ${formatCalendarDate(day.date)}`}>
                  +{(events.get(day.date)?.length ?? 0) - 2}
                </button>
              )}
            </div>
          ))}
        </div>
          <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]">
            <div aria-hidden>
              {hours.map(hour => <div key={hour} className="h-[34px] border-b border-[var(--color-border)] pt-1 text-center text-xs tabular-nums text-[var(--color-text-subtle)]">{hourLabel(hour)}</div>)}
            </div>
            {days.map(day => (
              <div key={day.date} className="relative min-w-0 border-l border-[var(--color-border)] bg-[var(--color-bg-subtle)]/45">
                {effectiveWindowsForDay(day).map(effective => (
                  <div key={effective.opening} aria-hidden className={cn("pointer-events-none absolute inset-x-0", day.source === "special_hours" ? "bg-[var(--color-primary)]/20" : "bg-[var(--color-primary)]/8")}
                    style={{ top: effective.opening / 60 * hourHeight, height: (effective.closing - effective.opening) / 60 * hourHeight }}
                  />
                ))}
                {hours.map(hour => (
                  <button
                    type="button" key={hour} tabIndex={-1} aria-label={`${formatCalendarDate(day.date)}, ${hourLabel(hour)}`}
                    onClick={e => onDate(day.date, e.currentTarget, hour)}
                    className="relative block h-[34px] w-full border-b border-[var(--color-border)] hover:bg-[var(--color-primary)]/15"
                  />
                ))}
              </div>
            ))}
          </div>
      </div>
    </>
  );
}

export function CalendarYear({ selected, today, events, onSelect }: DateProps & {
  events: Map<string, CalendarEvent[]>;
  onSelect: (date: string) => void;
}) {
  return (
    <div className="grid flex-1 auto-rows-fr grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {Array.from({ length: 12 }, (_, i) => {
        const month = selected.slice(0, 4) + "-" + String(i + 1).padStart(2, "0");
        const first = month + "-01";
        const { from } = periodDates(first, "month");
        const focusDate = selected.startsWith(month) ? selected : first;
        return (
          <section key={month} className="rounded-lg border border-[var(--color-border)] p-2 sm:p-3">
            <h3 className="mb-2 text-sm font-semibold first-letter:uppercase">{formatMonthName(first)}</h3>
            <div aria-hidden className="grid grid-cols-7 gap-0.5 text-center text-xs text-[var(--color-text-subtle)]">
              {dayNames.map(name => <span key={name}>{name.slice(0, 1)}</span>)}
            </div>
            <div onKeyDown={onDateKey} className="grid grid-cols-7 gap-0.5">
              {Array.from({ length: 42 }, (_, offset) => {
                const date = shiftDay(from, offset);
                return date.startsWith(month) ? (
                  <DateButton
                    key={date} date={date} selected={selected} today={today} focusDate={focusDate}
                    hasEvents={events.has(date)} onClick={() => onSelect(date)} className="min-h-9 w-full sm:min-h-7"
                  />
                ) : <span key={date} />;
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
