import { parseProjectedDay } from '@wbs/domain/workday';

/** Fixed English labels are shared by the plan's date displays. */
const MONTHS: readonly string[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export class MalformedDayError extends Error {
  constructor(given: string) {
    super(`"${given}" is not a calendar day.`);
    this.name = 'MalformedDayError';
  }
}

function calendarParts(iso: string) {
  // Proof: the former day <= 31 guard printed 29 Feb 1900 and 31 Apr 2026.
  const at = parseProjectedDay(iso);
  if (at === null) throw new MalformedDayError(iso);
  const month = MONTHS[at.getUTCMonth()];
  return { dayMonth: `${String(at.getUTCDate())} ${month}`, year: iso.slice(0, -6) };
}

/** A zone-free calendar day. The reader's local year determines whether its year appears.
 * @throws {MalformedDayError} for a day outside the ECMAScript calendar. */
export function shortIsoDate(iso: string, today: Date): string {
  const { dayMonth, year } = calendarParts(iso);
  return Number(year) === today.getFullYear() ? dayMonth : `${dayMonth} '${year.slice(-2)}`;
}

/** A standalone calendar day including its full year.
 * @throws {MalformedDayError} for a day outside the ECMAScript calendar. */
export function longIsoDate(iso: string): string {
  const { dayMonth, year } = calendarParts(iso);
  return `${dayMonth} ${year}`;
}

function offYear(year: number): string {
  return `'${String(year % 100).padStart(2, '0')}`;
}

/** An epoch millisecond in the reader's local zone.
 * @throws {MalformedDayError} for an unrepresentable instant. */
export function shortInstant(epochMs: number, now: Date): string {
  const at = new Date(epochMs);
  const year = at.getFullYear();
  if (Number.isNaN(year)) throw new MalformedDayError(String(epochMs));
  const month = MONTHS[at.getMonth()];
  const day = at.getDate();
  return year === now.getFullYear()
    ? `${String(day)} ${month}`
    : `${String(day)} ${month} ${offYear(year)}`;
}

/** Local day, full year and 24-hour time to the minute.
 * @throws {MalformedDayError} for an unrepresentable instant. */
export function longInstant(epochMs: number): string {
  const at = new Date(epochMs);
  const year = at.getFullYear();
  if (Number.isNaN(year)) throw new MalformedDayError(String(epochMs));
  const month = MONTHS[at.getMonth()];
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${String(at.getDate())} ${month} ${String(year)}, ${clock}`;
}

export interface PrintedDay {
  /** What the cell shows: a short date, a workday offset, or an em-dash. */
  text: string;
  /** The day in full, where the figure is a real date and not an offset. */
  iso: string | null;
}

/** Preserve the full date for the cell title. The caller owns the off-calendar reading. */
export const printedDay = (iso: string | null, today: Date, fallback: () => string): PrintedDay =>
  iso === null ? { text: fallback(), iso: null } : { text: shortIsoDate(iso, today), iso };
