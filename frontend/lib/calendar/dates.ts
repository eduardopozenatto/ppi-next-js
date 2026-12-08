import { z } from "zod";

export type CalendarView = "week" | "month" | "year";
export type CalendarEventType = "holiday" | "closure" | "special_hours" | "notice";
export type CalendarWindow = { opening: number; closing: number };
export type CalendarEvent = {
  id: string;
  revision: number;
  date: string;
  type: CalendarEventType;
  title: string;
  observation: string | null;
  publicTitle: string | null;
  opening: number | null;
  closing: number | null;
  windows?: CalendarWindow[] | null;
};
export type CalendarDay = {
  date: string;
  standard: CalendarWindow | null;
  effective: CalendarWindow | null;
  effectiveWindows?: CalendarWindow[];
  source: Exclude<CalendarEventType, "notice"> | "weekly";
};
export type WeeklyRule = CalendarWindow & { revision: number; weekdays: number[]; weeklyWindows?: CalendarWindow[][] };
export type LoanCalendarAppointment = {
  loanId: string;
  type: "pickup" | "return";
  date: string;
  at: string | null;
  items: { inventoryItemName: string; quantity: number }[];
  extraItems: number;
  borrowerName?: string;
};

export type CalendarPeriod = {
  weekly: WeeklyRule;
  events: CalendarEvent[];
  days: CalendarDay[];
  pickups?: { id: string; at: string; borrowerName: string; conflict: boolean }[];
  pickupConflicts?: string[];
  returnConflicts?: string[];
};

export const eventTypes = {
  holiday: { name: "Feriado", style: "bg-[var(--color-danger)]/10 text-[var(--color-danger)]" },
  closure: { name: "Fechamento", style: "bg-[var(--color-danger)]/10 text-[var(--color-danger)]" },
  special_hours: { name: "Horário especial", style: "bg-[var(--color-primary)]/15 text-[var(--color-text)]" },
  notice: { name: "Aviso", style: "bg-[var(--color-bg-subtle)] text-[var(--color-text)]" },
} satisfies Record<CalendarEventType, { name: string; style: string }>;

export const dayNames = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

function utc(date: string) {
  return new Date(date + "T00:00:00Z");
}

function iso(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function validCalendarDate(date: string) {
  return date >= "0001-01-01" && date <= "9998-12-31" && z.iso.date().safeParse(date).success;
}

export function weekday(date: string) {
  return utc(date).getUTCDay() || 7;
}

export function shiftDay(date: string, days: number) {
  const value = utc(date);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
}

export const calendarSelectionLimit = 366;

export function addCalendarRange(selection: ReadonlySet<string>, from: string, to: string) {
  if (!validCalendarDate(from) || !validCalendarDate(to) || from > to || to > shiftDay(from, calendarSelectionLimit - 1)) {
    return null;
  }
  const dates = new Set(selection);
  for (let date = from; date <= to; date = shiftDay(date, 1)) {
    dates.add(date);
    if (dates.size > calendarSelectionLimit) return null;
  }
  return dates;
}

export function shiftPeriod(date: string, view: CalendarView, amount: number) {
  if (view === "week") return shiftDay(date, amount * 7);
  const value = utc(date);
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + amount * (view === "year" ? 12 : 1));
  const end = new Date(value);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  value.setUTCDate(Math.min(day, end.getUTCDate()));
  return iso(value);
}

export function periodDates(date: string, view: CalendarView) {
  if (view === "year") return { from: date.slice(0, 4) + "-01-01", to: date.slice(0, 4) + "-12-31" };
  if (view === "week") {
    const from = shiftDay(date, 1 - weekday(date));
    return { from, to: shiftDay(from, 6) };
  }
  const first = date.slice(0, 7) + "-01";
  const last = shiftDay(shiftPeriod(first, "month", 1), -1);
  return { from: shiftDay(first, 1 - weekday(first)), to: shiftDay(last, 7 - weekday(last)) };
}

export function periodTitle(date: string, view: CalendarView) {
  if (view === "year") return date.slice(0, 4);
  if (view === "month") return monthDate.format(utc(date));
  const { from, to } = periodDates(date, view);
  const year = from.slice(0, 4) === to.slice(0, 4) ? to.slice(0, 4) : "";
  return year ? `${shortDate.format(utc(from))} a ${shortDate.format(utc(to))} de ${year}`
    : `${shortDate.format(utc(from))} de ${from.slice(0, 4)} a ${shortDate.format(utc(to))} de ${to.slice(0, 4)}`;
}

export function formatCalendarDate(date: string) {
  return longDate.format(utc(date));
}

export function formatMonthName(date: string) {
  return monthName.format(utc(date));
}

export function hourLabel(value: number) {
  return String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
}

export function minutesFromTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function windowLabel(window: CalendarWindow | null) {
  if (!window) return "Sem solicitações";
  return `${hourLabel(window.opening)}–${hourLabel(window.closing)}`;
}

export function weeklyWindowsForDay(weekly: WeeklyRule, day: number) {
  if (weekly.weeklyWindows) return weekly.weeklyWindows[day - 1] ?? [];
  return weekly.weekdays.includes(day) ? [{ opening: weekly.opening, closing: weekly.closing }] : [];
}

export function effectiveWindowsForDay(day: Pick<CalendarDay, "effective" | "effectiveWindows">) {
  return day.effectiveWindows ?? (day.effective ? [day.effective] : []);
}

export function windowsLabel(windows: CalendarWindow[]) {
  return windows.length ? windows.map(windowLabel).join(" · ") : windowLabel(null);
}
