const DAY_MS = 86_400_000;

// Os parâmetros são dias civis ISO. O dia inicial fica fora da contagem.
export function businessDaysBetween(start: string, end: string): number {
  const startTime = Date.parse(start);
  const elapsed = (Date.parse(end) - startTime) / DAY_MS;
  if (elapsed <= 0) return 0;

  const startWeekday = new Date(startTime).getUTCDay() || 7;
  const tail = startWeekday + elapsed % 7;
  return Math.floor(elapsed / 7) * 5
    + Math.min(5, tail) - Math.min(5, startWeekday)
    + Math.min(5, Math.max(0, tail - 7));
}

export function businessDayAfter(day: string, remaining: number): string {
  const date = new Date(day);
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday >= 1 && weekday <= 5) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}
