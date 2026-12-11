/** Today's date (YYYY-MM-DD) in the pharmacy's timezone. */
export function todayInTz(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** UTC instant at which the given local calendar day starts in `tz`. */
export function startOfDayInTz(day: string, tz: string): Date {
  const utcMidnight = new Date(`${day}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(utcMidnight);
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asLocal = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  const offset = asLocal - utcMidnight.getTime();
  return new Date(utcMidnight.getTime() - offset);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A calendar date (stored as @db.Date) for comparisons against expiryDate. */
export const dateOnly = (day: string) => new Date(`${day}T00:00:00Z`);

/** [from, to) instants for an inclusive local day range. */
export function dayRange(from: string, to: string, tz: string) {
  return { gte: startOfDayInTz(from, tz), lt: startOfDayInTz(addDays(to, 1), tz) };
}

/**
 * For $queryRaw: Prisma stores DateTime as UTC in `timestamp without time zone`. Passing a JS Date
 * makes Postgres compare in the session timezone, so pass the UTC wall-clock text and cast ::timestamp.
 */
export const sqlTs = (d: Date) => d.toISOString().replace('Z', '');
