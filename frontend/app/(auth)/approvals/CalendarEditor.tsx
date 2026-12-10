import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { DateField } from "@/components/DateTime/DateField";
import { TimeField } from "@/components/DateTime/TimeField";
import { isTime24 } from "@/lib/local-date-time";
import { api, ApiRequestError } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";
import {
  addCalendarRange, dayNames, eventTypes, formatCalendarDate, hourLabel, minutesFromTime, validCalendarDate, weekday, weeklyWindowsForDay, windowsLabel,
  type CalendarEvent, type CalendarEventType, type CalendarPeriod, type CalendarWindow, type WeeklyRule,
} from "@/lib/calendar/dates";

export const calendarPath = "/loans/request-calendar";

export function fetchCalendarPeriod(from: string, to: string) {
  return api.get<ApiResponse<CalendarPeriod>>(`${calendarPath}/events?from=${from}&to=${to}`, { cache: "no-store" })
    .then(({ data }) => data);
}

export function calendarAccessDenied(error: unknown) {
  return error instanceof ApiRequestError && (error.statusCode === 401 || error.statusCode === 403);
}

const actionStyle = "min-h-11 w-auto min-w-0 rounded-lg sm:min-w-0 px-3 py-2 text-sm";
const primaryActionStyle = actionStyle + " [.dark_&]:text-slate-950";
const fieldClass = "min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]";

type EditorActions = { onClose: () => void; onDenied: () => void; onRefresh: () => void };

export function CalendarDialog({ title, children, onClose }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-calendar-focus]")?.focus();
    return () => { dialog.close(); };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="calendar-editor-title"
      onCancel={event => {
        event.preventDefault();
        if (!ref.current?.querySelector('[aria-busy="true"]')) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-full max-w-none overflow-y-auto bg-[var(--color-bg)] p-0 text-[var(--color-text)] shadow-xl backdrop:bg-black/45 sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[min(100%,30rem)] sm:border-l sm:border-[var(--color-border)]"
    >
      <div className="space-y-5 p-4 sm:p-6">
        <h2 id="calendar-editor-title" tabIndex={-1} className="text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

function TimeWindowFields({ window, onChange }: {
  window: { start: string; end: string };
  onChange: (value: { start: string; end: string }) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <TimeField label="Início" value={window.start} required
        onChange={value => onChange({ ...window, start: value })} />
      <TimeField label="Término" value={window.end} aria-description="Em branco, termina à meia-noite"
        onChange={value => onChange({ ...window, end: value })} />
      <p className="col-span-2 text-xs text-[var(--color-text-subtle)]">Término em branco significa meia-noite.</p>
    </div>
  );
}

function timeFields(window?: CalendarWindow | null) {
  return { start: hourLabel(window?.opening ?? 480), end: window?.closing === 1440 ? "" : hourLabel(window?.closing ?? 1020) };
}

function toWindow(fields: { start: string; end: string }) {
  if (!isTime24(fields.start) || (fields.end && !isTime24(fields.end))) return null;
  const opening = minutesFromTime(fields.start);
  const closing = fields.end ? minutesFromTime(fields.end) : 1440;
  return Number.isFinite(opening) && Number.isFinite(closing) && opening < closing ? { opening, closing } : null;
}

function DailyWindowFields({ fields, onChange }: {
  fields: ReturnType<typeof timeFields>[];
  onChange: (fields: ReturnType<typeof timeFields>[]) => void;
}) {
  return (
    <div className="space-y-2">
      {fields.map((field, index) => (
        <fieldset key={index} className="space-y-1 border-b border-[var(--color-border)] pb-2">
          <legend className="text-sm font-medium">Intervalo {index + 1}</legend>
          <TimeWindowFields window={field} onChange={value => onChange(fields.map((entry, i) => i === index ? value : entry))} />
          <Button type="button" variant="ghost" className={actionStyle} aria-label={`Remover intervalo ${index + 1}`}
            onClick={() => onChange(fields.filter((_, i) => i !== index))}>Remover intervalo</Button>
        </fieldset>
      ))}
      <Button type="button" variant="secondary" className={actionStyle}
        onClick={() => onChange([...fields, fields.length ? { start: "", end: "" } : timeFields()])}>Adicionar intervalo</Button>
    </div>
  );
}

function weeklyTimeFields(weekly: WeeklyRule) {
  return dayNames.map((_, index) => weeklyWindowsForDay(weekly, index + 1).map(timeFields));
}

function parseDailyWindows(fields: ReturnType<typeof timeFields>[]) {
  const windows: CalendarWindow[] = [];
  for (const field of fields) {
    const window = toWindow(field);
    if (!window) return null;
    windows.push(window);
  }
  windows.sort((a, b) => a.opening - b.opening);
  return windows.every((window, index) => index === 0 || windows[index - 1].closing <= window.opening) ? windows : null;
}

export function CalendarWeeklyEditor({ initial, onClose, onDenied, onRefresh, onSaved }: EditorActions & {
  initial: WeeklyRule;
  onSaved: (message: string) => void;
}) {
  const [revision, setRevision] = useState(initial.revision);
  const [day, setDay] = useState(1);
  const [schedule, setSchedule] = useState(() => weeklyTimeFields(initial));
  const [targets, setTargets] = useState<number[]>([]);
  const fields = schedule[day - 1];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<WeeklyRule | null>(null);

  async function reload() {
    setBusy(true);
    try {
      const { data } = await api.get<ApiResponse<WeeklyRule>>(calendarPath, { cache: "no-store" });
      setLatest(data);
      setError("");
      setConflict(false);
      onRefresh();
    } catch (failure) {
      if (calendarAccessDenied(failure)) onDenied();
      setError("Não foi possível carregar o horário atualizado.");
    } finally {
      setBusy(false);
    }
  }

  function setFields(next: typeof fields) {
    setSchedule(current => current.map((dayFields, index) => index === day - 1 ? next : dayFields));
  }

  function copyHours() {
    if (!parseDailyWindows(fields)) {
      setError("Confira o início, o término e a sobreposição dos intervalos antes de copiar.");
      return;
    }
    setSchedule(current => current.map((dayFields, index) => targets.includes(index + 1) ? fields : dayFields));
    setTargets([]);
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || conflict || latest) return;
    const weeklyWindows: CalendarWindow[][] = [];
    for (const [index, dayFields] of schedule.entries()) {
      const windows = parseDailyWindows(dayFields);
      if (!windows) {
        setDay(index + 1);
        setTargets([]);
        setError(`Confira os intervalos de ${dayNames[index]}. O início deve vir antes do término e os intervalos não podem se sobrepor.`);
        return;
      }
      weeklyWindows.push(windows);
    }
    setBusy(true);
    setError("");
    try {
      await api.put(calendarPath, { revision, weeklyWindows });
      onSaved("Horário padrão salvo.");
    } catch (failure) {
      if (calendarAccessDenied(failure)) onDenied();
      setConflict(failure instanceof ApiRequestError && failure.statusCode === 409);
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar o horário.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-busy={busy} className="space-y-4">
      <fieldset disabled={busy} className="space-y-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>Dia da semana</span>
          <select className={fieldClass} value={day} data-calendar-focus="" onChange={event => {
            setDay(Number(event.target.value));
            setTargets([]);
          }}>
            {dayNames.map((name, index) => (
              <option key={name} value={index + 1}>{name}{schedule[index].length === 0 ? " · Fechado" : ""}</option>
            ))}
          </select>
        </label>
        {fields.length === 0 && <p className="text-sm text-[var(--color-text-subtle)]">Fechado para novas solicitações.</p>}
        <DailyWindowFields fields={fields} onChange={setFields} />
      </fieldset>
      <fieldset disabled={busy} className="space-y-2 border-t border-[var(--color-border)] pt-2">
        <legend className="text-sm font-medium">Copiar para outros dias</legend>
        <div className="grid grid-cols-2 gap-1">
          {dayNames.map((name, index) => {
            const number = index + 1;
            return (
              <label key={name} className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--color-border)] px-2 text-sm">
                <input type="checkbox" checked={targets.includes(number)} disabled={day === number}
                  className="accent-[var(--color-primary)]"
                  onChange={event => setTargets(event.target.checked ? [...targets, number] : targets.filter(target => target !== number))} />
                {name}
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="ghost" className={actionStyle}
            onClick={() => setTargets([1, 2, 3, 4, 5].filter(number => number !== day))}>Selecionar segunda a sexta</Button>
          <Button type="button" variant="secondary" className={actionStyle} disabled={!targets.length}
            onClick={copyHours}>Substituir horários nos dias marcados</Button>
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
      {conflict && <Button variant="secondary" className={actionStyle} onClick={reload} disabled={busy}>Carregar horário atualizado</Button>}
      {latest && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
          <p>Outra sessão salvou este horário:</p>
          <ul className="space-y-1">{dayNames.map((name, index) => (
            <li key={name}>{name} · {windowsLabel(weeklyWindowsForDay(latest, index + 1))}</li>
          ))}</ul>
          <Button type="button" variant="secondary" className={actionStyle} onClick={() => {
            setSchedule(weeklyTimeFields(latest));
            setRevision(latest.revision);
            setLatest(null);
          }}>Usar horário atualizado</Button>
          <Button variant="secondary" className={actionStyle} onClick={() => { setRevision(latest.revision); setLatest(null); }}>Manter minha edição</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={primaryActionStyle} disabled={busy || conflict || Boolean(latest)}>Salvar horário</Button>
        <Button variant="secondary" className={actionStyle} onClick={onClose} disabled={busy}>Cancelar</Button>
      </div>
    </form>
  );
}

function eventTimeFields(weekly: WeeklyRule, date: string, event?: CalendarEvent, opening?: number) {
  if (event?.windows?.length) return event.windows.map(timeFields);
  if (event?.opening != null && event.closing != null) return [timeFields({ opening: event.opening, closing: event.closing })];
  if (opening !== undefined) return [timeFields({ opening, closing: Math.min(opening + 60, 1440) })];
  const standard = weeklyWindowsForDay(weekly, weekday(date));
  return standard.length ? standard.map(timeFields) : [timeFields()];
}

export function CalendarEventEditor({ date, initial, opening, weekly, periodEvents, onClose, onDenied, onRefresh, onSaved }: EditorActions & {
  date: string;
  initial?: CalendarEvent;
  opening?: number;
  weekly: WeeklyRule;
  periodEvents: CalendarEvent[];
  onSaved: (date: string, message: string) => void;
}) {
  const [record, setRecord] = useState(initial);
  const [selectedDate, setSelectedDate] = useState(date);
  const [type, setType] = useState<CalendarEventType>(initial?.type ?? (opening === undefined ? "closure" : "special_hours"));
  const [title, setTitle] = useState(initial?.title ?? "");
  const [observation, setObservation] = useState(initial?.observation ?? "");
  const [publicTitle, setPublicTitle] = useState(initial?.publicTitle ?? "");
  const [fields, setFields] = useState(() => eventTimeFields(weekly, date, initial, opening));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<CalendarEvent | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const conflicting = type === "notice" ? undefined : periodEvents.find(event => event.date === selectedDate && event.type !== "notice" && event.id !== record?.id);
  const standard = validCalendarDate(selectedDate) ? weeklyWindowsForDay(weekly, weekday(selectedDate)) : [];
  const windows = type === "special_hours" ? parseDailyWindows(fields) : null;
  const preview = type === "notice" ? "O horário de solicitações será mantido."
    : type === "special_hours"
      ? windows?.length ? `Envio de pedidos · ${windowsLabel(windows)}` : "Adicione ao menos um intervalo válido e sem sobreposição."
      : "Envio de pedidos bloqueado o dia inteiro.";

  function editExisting(event: CalendarEvent) {
    setRecord(event);
    setSelectedDate(event.date);
    setType(event.type);
    setTitle(event.title);
    setObservation(event.observation ?? "");
    setPublicTitle(event.publicTitle ?? "");
    setFields(eventTimeFields(weekly, event.date, event));
    setError("");
    setConflict(false);
    setLatest(null);
  }

  function handleFailure(failure: unknown) {
    if (calendarAccessDenied(failure)) onDenied();
    setConfirmDelete(false);
    setConflict(failure instanceof ApiRequestError && failure.statusCode === 409);
    setError(failure instanceof Error ? failure.message : "Não foi possível salvar o evento.");
  }

  async function reload() {
    setBusy(true);
    try {
      const targetDate = record?.date ?? selectedDate;
      const snapshots = await Promise.all(
        [...new Set([targetDate, selectedDate])].map(day => fetchCalendarPeriod(day, day)),
      );
      const entries = snapshots.flatMap(snapshot => snapshot.events);
      const updated = record ? entries.find(event => event.id === record.id)
        : entries.find(event => event.date === selectedDate && event.type !== "notice");
      setLatest(updated ?? null);
      setError(updated ? "" : "O evento foi removido ou movido. Feche o formulário para consultar o calendário atualizado.");
      onRefresh();
    } catch (failure) {
      if (calendarAccessDenied(failure)) onDenied();
      setError("Não foi possível carregar o evento atualizado.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || conflict || conflicting || confirmDelete || latest) return;
    if (!validCalendarDate(selectedDate) || !title.trim() || (type === "special_hours" && !windows?.length)) {
      setError("Confira a data, o título e os intervalos do evento.");
      return;
    }
    setBusy(true);
    setError("");
    const data = { date: selectedDate, title, type, observation, publicTitle, windows };

    try {
      if (record) await api.put(`${calendarPath}/events/${record.id}`, { ...data, revision: record.revision });
      else await api.post(`${calendarPath}/events`, data);
      onSaved(selectedDate, record ? "Evento atualizado." : "Evento cadastrado.");
    } catch (failure) {
      handleFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!record || busy || conflict) return;
    setBusy(true);
    setError("");
    try {
      await api.del(`${calendarPath}/events/${record.id}`, { revision: record.revision });
      onSaved(record.date, "Evento excluído.");
    } catch (failure) {
      handleFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-busy={busy} className="space-y-4">
      <fieldset disabled={busy} className="space-y-4">
        <DateField label="Data" value={selectedDate} required min="0001-01-01" max="9998-12-31"
          onChange={value => { setSelectedDate(value); setConfirmDelete(false); }} />
        {validCalendarDate(selectedDate) && (
          <p className="text-sm text-[var(--color-text-subtle)]">Horário padrão em {formatCalendarDate(selectedDate)}: {windowsLabel(standard)}</p>
        )}
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Tipo de evento</span>
          <select className={fieldClass} value={type} onChange={event => setType(event.target.value as CalendarEventType)}>
            {Object.entries(eventTypes).map(([value, meta]) => <option key={value} value={value}>{meta.name}</option>)}
          </select>
        </label>
        <Input label="Título" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required data-calendar-focus="" />
        <div className="space-y-1">
          <Input label="Título para alunos (opcional)" value={publicTitle} maxLength={100}
            onChange={event => setPublicTitle(event.target.value)} aria-describedby="calendar-public-title-help" />
          <p id="calendar-public-title-help" className="text-xs text-[var(--color-text-subtle)]">
            {type === "notice"
              ? "Preencha para publicar este aviso no calendário dos alunos."
              : "Se vazio, os alunos veem apenas o tipo do evento e o horário de funcionamento."}
          </p>
        </div>
        {type === "special_hours" && <DailyWindowFields fields={fields} onChange={setFields} />}
        <p className="rounded-lg bg-[var(--color-bg-subtle)] px-3 py-2 text-sm">{preview}</p>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Observação (opcional)</span>
          <textarea rows={3} className={fieldClass} value={observation} maxLength={1000} onChange={event => setObservation(event.target.value)} />
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
      {conflict && <Button variant="secondary" className={actionStyle} disabled={busy} onClick={reload}>Carregar versão atual</Button>}
      {!conflict && conflicting && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
          <p>Já existe uma exceção nessa data: {conflicting.title}.</p>
          {!record && <Button variant="secondary" className={actionStyle} disabled={busy} onClick={() => editExisting(conflicting)}>Editar exceção existente</Button>}
        </div>
      )}
      {latest && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
          <p>Registro atual: {eventTypes[latest.type].name} · {latest.title} · {formatCalendarDate(latest.date)}.</p>
          <Button variant="secondary" className={actionStyle} disabled={busy} onClick={() => editExisting(latest)}>Abrir registro atual</Button>
          {record && (
            <Button variant="ghost" className={actionStyle} disabled={busy}
              onClick={() => { setRecord(latest); setLatest(null); setConflict(false); setError(""); }}>Manter minha edição</Button>
          )}
        </div>
      )}
      {confirmDelete ? (
        <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
          <p className="text-sm">{record?.type === "notice" ? "Excluir este aviso?" : "Excluir esta exceção? O horário padrão voltará a valer nessa data."}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className={actionStyle + " text-[var(--color-danger)]"} onClick={remove} disabled={busy}>Confirmar exclusão</Button>
            <Button variant="ghost" className={actionStyle} onClick={() => setConfirmDelete(false)} disabled={busy}>Voltar</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={primaryActionStyle} disabled={busy || conflict || Boolean(conflicting) || Boolean(latest)}>Salvar evento</Button>
          <Button variant="secondary" className={actionStyle} onClick={onClose} disabled={busy}>Cancelar</Button>
          {record && <Button variant="ghost" className={actionStyle + " text-[var(--color-danger)]"} onClick={() => setConfirmDelete(true)} disabled={busy || conflict}>Excluir evento</Button>}
        </div>
      )}
    </form>
  );
}

export function CalendarBulkEditor({ date, weekly, initialDates, onClose, onDenied, onSaved }: Pick<EditorActions, "onClose" | "onDenied"> & {
  date: string;
  weekly: WeeklyRule;
  initialDates?: string[];
  onSaved: (count: number, first: string) => void;
}) {
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState(date);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5, 6, 7]);
  const [kind, setKind] = useState<"closure" | "special_hours">("closure");
  const [title, setTitle] = useState("");
  const [publicTitle, setPublicTitle] = useState("");
  const [fields, setFields] = useState(() => eventTimeFields(weekly, date));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflictDates, setConflictDates] = useState<string[]>([]);

  const range = initialDates ? null : addCalendarRange(new Set(), from, to);
  const dates = initialDates ?? (range ? [...range] : []);

  function isSelected(day: string) {
    return overrides[day] ?? weekdays.includes(weekday(day));
  }

  const selected = dates.filter(isSelected);
  const windows = kind === "special_hours" ? parseDailyWindows(fields) : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!selected.length || !title.trim()) {
      setError("Selecione pelo menos um dia e preencha os dados da exceção.");
      return;
    }

    if (kind === "special_hours" && !windows?.length) {
      setError("Adicione ao menos um intervalo válido e sem sobreposição.");
      return;
    }

    setBusy(true);
    setError("");
    setConflictDates([]);
    try {
      const { data } = await api.post<ApiResponse<{ count: number }>>(`${calendarPath}/events/bulk`, {
        dates: selected, type: kind, title: title.trim(), publicTitle: publicTitle.trim(), windows,
      });
      onSaved(data.count, selected[0]);
    } catch (failure) {
      if (calendarAccessDenied(failure)) onDenied();
      if (failure instanceof ApiRequestError) setConflictDates(failure.errors?.dates ?? []);
      setError(failure instanceof Error ? failure.message : "Não foi possível aplicar as exceções.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-busy={busy} className="space-y-4">
      <fieldset disabled={busy} className="space-y-4">
        {!initialDates && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <DateField label="Data inicial" value={from} required data-calendar-focus="" onChange={value => {
                setFrom(value);
                setOverrides({});
              }} />
              <DateField label="Data final" value={to} required onChange={value => {
                setTo(value);
                setOverrides({});
              }} />
            </div>
            {!range && <p className="text-sm text-[var(--color-danger)]">Informe um período válido de até 366 dias.</p>}
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Dias da semana</legend>
              <div className="flex flex-wrap gap-2">
                {dayNames.map((name, index) => (
                  <label key={name} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-2 text-xs">
                    <input type="checkbox" checked={weekdays.includes(index + 1)} onChange={event => {
                      setWeekdays(event.target.checked ? [...weekdays, index + 1] : weekdays.filter(value => value !== index + 1));
                    }} />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {dates.length > 0 && (
          <details open={initialDates ? true : undefined} className="rounded-lg border border-[var(--color-border)] px-3 py-2">
            <summary className="cursor-pointer text-sm">Ajustar datas individuais</summary>
            <div className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-y-auto">
              {dates.map(day => (
                <label key={day} className="flex min-h-9 items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={isSelected(day)} onChange={event => {
                    const { checked } = event.target;
                    setOverrides(current => ({ ...current, [day]: checked }));
                  }} />
                  {day.split("-").reverse().join("/")}
                </label>
              ))}
            </div>
          </details>
        )}
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Tipo de exceção</span>
          <select className={fieldClass} value={kind} data-calendar-focus={initialDates ? "" : undefined} onChange={event => {
            setKind(event.target.value === "special_hours" ? "special_hours" : "closure");
          }}>
            <option value="closure">Fechamento o dia inteiro</option>
            <option value="special_hours">Horário especial</option>
          </select>
        </label>
        <Input label="Título interno" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required />
        <Input label="Título para alunos (opcional)" value={publicTitle} onChange={event => setPublicTitle(event.target.value)} maxLength={100} />
        {kind === "special_hours" && <DailyWindowFields fields={fields} onChange={setFields} />}
      </fieldset>
      <section aria-label="Resumo do lote" className="rounded-lg bg-[var(--color-bg-subtle)] px-3 py-2 text-sm">
        <p role="status" className="font-medium">{selected.length === 1 ? "1 dia selecionado" : `${selected.length} dias selecionados`}</p>
        <p>{kind === "closure" ? "Fechamento o dia inteiro"
          : windows?.length ? windowsLabel(windows) : "Adicione ao menos um intervalo válido e sem sobreposição."}</p>
      </section>
      <p className="text-xs text-[var(--color-text-subtle)]">Se houver conflito em alguma data, o lote inteiro fica sem alterações.</p>
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
      {conflictDates.length > 5 && (
        <details className="text-sm">
          <summary className="cursor-pointer">Ver todas as datas em conflito</summary>
          <ul className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-y-auto">
            {conflictDates.map(day => <li key={day}>{day.split("-").reverse().join("/")}</li>)}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !selected.length} className={primaryActionStyle}>Aplicar aos dias selecionados</Button>
        <Button variant="secondary" disabled={busy} onClick={onClose} className={actionStyle}>Cancelar</Button>
      </div>
    </form>
  );
}
