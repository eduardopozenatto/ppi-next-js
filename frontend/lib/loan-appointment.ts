const timeZone = "America/Sao_Paulo";
const campusInputFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const campusDisplay = new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "short", timeStyle: "short" });

export function appointmentInputValue(instant: Date | string) {
  return campusInputFormat.format(new Date(instant)).replace(" ", "T");
}

export function parseAppointment(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const local = new Date(value + "Z");
  if (Number.isNaN(local.getTime())) return null;
  const observed = new Date(appointmentInputValue(local) + "Z");
  const candidate = new Date(local.getTime() + (local.getTime() - observed.getTime()));
  return appointmentInputValue(candidate) === value ? candidate.toISOString() : null;
}

export function formatAppointment(instant: string) {
  return campusDisplay.format(new Date(instant));
}
