/** A calendar day without a time or zone. Work-package inputs use four-digit years. */
export type IsoDate = string;

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A workday offset whose calendar day is outside ECMAScript's finite Date range.
 *
 * The offset is valid scheduler arithmetic; only its projection onto a calendar
 * is impossible. Keeping that distinction typed lets the plan reader report a
 * modeled calendar-range state without disguising unrelated defects as one.
 */
export class CalendarRangeError extends RangeError {
  constructor(
    readonly from: IsoDate,
    readonly workdays: number,
  ) {
    super(
      `calendar date is outside the ECMAScript Date range: ${from} + ${String(workdays)} workdays`,
    );
    this.name = 'CalendarRangeError';
  }
}

function asIso(at: Date): IsoDate {
  const instant = at.toISOString();
  // Proof: taking ten characters returned "+117018-02" in the mounted plan response.
  return instant.slice(0, instant.indexOf('T'));
}

/** Parses a canonical ECMAScript calendar day, including signed six-digit projected years. */
export function parseProjectedDay(date: IsoDate): Date | null {
  const at = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(at.getTime()) && asIso(at) === date ? at : null;
}

/** Whether a project date input names a real day in the four-digit calendar. */
export function isIsoDate(value: unknown): value is IsoDate {
  return typeof value === 'string' && ISO_DATE.test(value) && parseProjectedDay(value) !== null;
}

function toUtc(date: IsoDate): Date {
  const at = ISO_DATE.test(date) ? parseProjectedDay(date) : null;
  if (at === null) throw new Error(`not a calendar date: ${JSON.stringify(date)}`);
  return at;
}

/**
 * Whether a date falls on a Saturday or Sunday.
 *
 * Weekends only. Public holidays are deliberately absent: they differ by
 * country, by company and by year, and guessing them would put dates in a plan
 * that nobody can account for. A work package that needs them needs a calendar it
 * owns, which is a decision rather than a default.
 */
export function isWeekend(date: IsoDate): boolean {
  const day = toUtc(date).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Whether a date is a Monday.
 *
 * The day a calendar week begins on, which is where the Gantt's calendar axis
 * puts its heavy gridline: on an axis of seven cells a week, every fifth line
 * falls on a Saturday and says nothing.
 */
export function isMonday(date: IsoDate): boolean {
  return toUtc(date).getUTCDay() === 1;
}

/** Signed calendar-day distance between inputs or projections, including weekends.
 * Proof: local midnight gave 47 hours across the New York spring-forward weekend. */
export function calendarDaysBetween(from: IsoDate, to: IsoDate): number {
  const start = parseProjectedDay(from);
  if (start === null) throw new Error(`not a calendar date: ${JSON.stringify(from)}`);
  const end = parseProjectedDay(to);
  if (end === null) throw new Error(`not a calendar date: ${JSON.stringify(to)}`);
  return (end.getTime() - start.getTime()) / DAY_MS;
}

/**
 * Adds calendar days, including weekends. Inverts {@link calendarDaysBetween}.
 * @throws {RangeError} When the result is outside the four-digit ISO calendar.
 * @throws When `from` is not a calendar date.
 */
export function addCalendarDays(from: IsoDate, days: number): IsoDate {
  const at = new Date(toUtc(from).getTime() + days * DAY_MS);
  const year = at.getUTCFullYear();
  // Proof: without this check the public regression received "-000001-12".
  if (year < 0 || year > 9999) throw new RangeError('calendar date outside four-digit years');
  return asIso(at);
}

/**
 * How close to a whole day an offset must be before the difference is read as
 * floating-point drift rather than work.
 *
 * A schedule chains `finish = start + days` across work items, and doubles
 * accumulate: three PERT sixths that sum to exactly 15 arrive as
 * 15.000000000000002. At 1e-9 the window is about nine orders of magnitude
 * above any error a plan-sized chain of additions can accumulate, and about
 * eight below the smallest real fraction an estimate can carry (a sixth of a
 * day) — so it can never swallow work someone estimated.
 */
const DRIFT = 1e-9;

/**
 * `workdays` with accumulated floating-point drift removed: within {@link DRIFT}
 * of a whole day it **is** that whole day, and anything further is real work,
 * returned untouched.
 *
 * Applied only where a fractional number becomes a discrete one, because that
 * is the only step where a drifted bit can mint or eat a whole unit of
 * something; the engine's own numbers stay verbatim on the wire. Four such
 * sites: the discrete calendar boundaries {@link addWorkdays}' floor,
 * {@link firstWorkdayOf}, {@link lastWorkdayOf} and {@link wholeDaysCovering},
 * and — since 2026-09-03 — `durationUnits`' step onto the solver's integer
 * axis, whose unit is `1 / SOLVER_QUANTUM` of a day rather than a whole one.
 * The window survives that change of unit with room to spare: {@link DRIFT} is
 * chosen eight orders below a sixth of a day, and a sixth of a day is eight
 * solver units, so it is still nine orders below the smallest real fraction an
 * estimate can quantise to and still cannot swallow work somebody estimated.
 *
 * **That paragraph is true and it is not enough, which TASK-302 cost a
 * `plan-infeasible` to find out.** It answers "can the window swallow real
 * work in unit space" — no — and it was read as answering "do the two spaces
 * agree about the same duration", which is a different question with the
 * opposite answer. This function snaps to within {@link DRIFT} of a whole
 * **argument**, so the constant means one thing when the argument is workdays
 * and a window `SOLVER_QUANTUM` times tighter when the argument is units: a
 * duration `5e-10` above a whole day snaps here and does not snap after being
 * multiplied by 48. {@link lastWorkdayOf} then called such a slice on time
 * while the quantised duration `ceil`ed a unit higher and CP-SAT called the
 * plan infeasible.
 *
 * **The window stays a workday-space window and is not scaled.** `quantise`
 * snaps in workday space *before* it multiplies, so the value that crosses the
 * boundary has already been cleaned by this same window, and this constant is
 * still defined once, here, for one unit. Scaling {@link DRIFT} at the second
 * site would have been the other repair and was rejected: it puts the same
 * number in two units in two files, and the copy that is a multiple is the one
 * that goes stale when `SOLVER_QUANTUM` moves.
 *
 * Proof: with the window widened to 0.5, `keeps a genuine fraction just shy of
 * a boundary as real work` (the production path, `work-item.service.test.ts`)
 * failed — a 14.9-day row's successor started `"2026-08-31"` where
 * `"2026-08-28"` was owed, a shared day rounded away as if it were drift —
 * and `still floors a genuine fraction near a boundary — 14.9 is real work`
 * (`workday.test.ts`) failed on the same pair of dates; watched 2026-08-10.
 */
export function snapWorkdays(workdays: number): number {
  const whole = Math.round(workdays);
  return Math.abs(workdays - whole) < DRIFT ? whole : workdays;
}

/**
 * Whether two workday values denote the **same** point on the axis, up to the
 * same accumulated drift {@link snapWorkdays} exists for.
 *
 * The sibling of that function for the case it cannot serve: it snaps a value
 * towards a WHOLE day, and two numbers can be one ulp apart at 0.083 of a day
 * with no whole number anywhere near them. That is exactly where the optimized
 * materialiser lands. A solver offset divides back to `k / SOLVER_QUANTUM`
 * while Fast reached the same real point through `days / width`, and the two
 * roundings need not produce the same double: over every width 1–1000 and
 * offset 1–480 whose real duration is an exact unit multiple, 53,451 of 480,000
 * pairs put the dequantised value strictly below Fast's and 52,691 strictly
 * above (measured 2026-09-04). Compared with a bare `<` the first group made
 * `schedule()` refuse the plan's own quantised baseline, and the second labelled
 * a slice sitting on its floor `'optimizer'`.
 *
 * **The window is safe here with nine orders to spare, and that is an argument
 * rather than a hope.** The smallest gap this comparison must still be able to
 * SEE is one solver unit — the solver places integers, so a start that is
 * genuinely early is early by at least `1 / SOLVER_QUANTUM` of a day, about
 * 0.0208 — while {@link DRIFT} is 1e-9. Widening it to 0.5 would swallow a real
 * unit; at 1e-9 it cannot swallow anything the model can express.
 */
export function withinDrift(a: number, b: number): boolean {
  return Math.abs(a - b) < DRIFT;
}

/**
 * The whole workday a span standing at `offset` begins on: {@link snapWorkdays},
 * then floor.
 *
 * One of the three discrete calendar readings, shared so that be-01's printed
 * dates and fe-01's Gantt are one arithmetic rather than two copies of a rule
 * — a copy with the snap left out reads a drifted 8.999999999999998 as day 8
 * and starts a row a whole day early on screen. A genuine fraction still
 * floors: half a day is not half a date, and the fraction stays in the
 * schedule, where it means something.
 *
 * Proof: the snap dropped from this floor (a bare `Math.floor(offset)`) and
 * one test failed in each tier — `reads drift on either side of a whole day
 * as that whole day` here; `holds the calendar steady when a chained finish
 * drifts below the whole day` (`work-item.service.test.ts`) on a successor
 * `startsOn` of `"2026-08-20"`, its predecessor's own last day, where
 * `"2026-08-21"` was owed; and `reads a drifted schedule as the same days
 * be-01 prints` (`gantt-panel.test.tsx`) on the bar's sentence losing
 * `13 Aug → 14 Aug` to a bare floor's 12 Aug. Watched 2026-08-10.
 */
export function firstWorkdayOf(offset: number): number {
  return Math.floor(snapWorkdays(offset));
}

/**
 * The last workday a span is still on: {@link snapWorkdays}, then `ceil − 1`,
 * and never before the span's own first workday.
 *
 * A task of any length occupies the day it finishes on, so a two-day task
 * starting on workday 3 is still on workday 4 and not on workday 5 — `ceil −
 * 1` rather than `finish - Number.EPSILON`, which silently does nothing at a
 * whole finish (see `datesOf` in be-01's `work-item.service.ts`, where this
 * arithmetic lived first). The clamp keeps a zero-length span — a parent with
 * nothing under it, an unestimated leaf — on the same day
 * {@link firstWorkdayOf} starts it.
 *
 * The snap is why this is here and not written inline where it is needed: a
 * chain of PERT sixths that sums to exactly 15 arrives as 15.000000000000002,
 * and a bare ceil reads the drifted bit as a sixteenth day — a Monday, three
 * calendar days late on screen.
 *
 * Proof, twice, both watched 2026-08-10:
 *
 * - the snap dropped (a bare `Math.ceil(finish) - 1`): `reads drift on either
 *   side of a whole day as that whole day` failed here, `ends a chain of PERT
 *   estimates on the day the estimates add up to` and `holds the calendar
 *   steady when a chained finish drifts above the whole day`
 *   (`work-item.service.test.ts`) failed on an `endsOn` of `"2026-08-31"`
 *   where `"2026-08-28"` was owed, and `reads a drifted schedule as the same
 *   days be-01 prints` (`gantt-panel.test.tsx`) failed on a `data-last-day`
 *   of `'5'` where `'4'` was owed.
 * - the `- 1` dropped, so a span's last day is the one it spills into: four
 *   cases failed here, and `reads the same dates under a bar as the row's
 *   Start and End cells` (`gantt-panel.test.tsx`) failed on `expected
 *   '2026-08-17' to be '2026-08-14'` — the same failure first watched
 *   2026-08-09 against the panel's own copy of this arithmetic, re-watched
 *   against the shared one.
 */
export function lastWorkdayOf(start: number, finish: number): number {
  return Math.max(firstWorkdayOf(start), Math.ceil(snapWorkdays(finish)) - 1);
}

/**
 * How many whole days cover a span `span` days long: {@link snapWorkdays},
 * then ceil.
 *
 * What sizes a chart axis: a horizon of 5.5 workdays needs six cells, and a
 * horizon of 6.000000000000001 is six days arriving with a drifted bit, not a
 * reason to mint a seventh cell that no mark can ever stand in.
 *
 * Proof: the snap dropped (a bare `Math.ceil(span)`) and `counts the cells a
 * span needs, drift snapped and fractions covered` failed here, with `does
 * not mint an axis cell from a drifted horizon` (`gantt-panel.test.tsx`)
 * failing beside it on a seventh cell — `['0' … '6']` where `['0' … '5']` was
 * owed. Watched 2026-08-10.
 */
export function wholeDaysCovering(span: number): number {
  return Math.ceil(snapWorkdays(span));
}

/** The first workday on or after `date` — `date` itself unless it is a weekend. */
export function nextWorkday(date: IsoDate): IsoDate {
  let at = toUtc(date);
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) at = new Date(at.getTime() + DAY_MS);
  return asIso(at);
}

function previousWorkdayUtc(date: IsoDate): Date {
  let at = toUtc(date);
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) at = new Date(at.getTime() - DAY_MS);
  return at;
}

/**
 * The most recent weekday on or before `date`.
 * @throws {RangeError} When its Friday lies before year zero.
 */
export function previousWorkday(date: IsoDate): IsoDate {
  const at = previousWorkdayUtc(date);
  // Proof: the first-weekend regression received the truncated string "-000001-12" without this check.
  if (at.getUTCFullYear() < 0) throw new RangeError('preceding workday outside four-digit years');
  return asIso(at);
}

/** Weekday inputs only. Shifting the Thursday Unix epoch by three days anchors weeks on Monday. */
function workdayIndexOf(at: Date): number {
  const days = Math.floor(at.getTime() / DAY_MS) + 3;
  // Proof: signed remainder assigned a Tuesday before 1970 a smaller index than the preceding Monday.
  const weeks = Math.floor(days / 7);
  return weeks * 5 + (days - weeks * 7);
}

/** {@link workdayIndexOf} inverted: the weekday that many workdays along. */
function dateOfWorkdayIndex(index: number): Date {
  // Proof: signed remainder projected 1969-12-01 plus one workday onto the previous Thursday.
  const weeks = Math.floor(index / 5);
  const days = weeks * 7 + (index - weeks * 5) - 3;
  return new Date(days * DAY_MS);
}

/** Shared axis for bookings across work packages. A weekend start takes the following Monday's ordinal. */
export function workdayOrdinalOf(date: IsoDate): number {
  return workdayIndexOf(toUtc(nextWorkday(date)));
}

/**
 * {@link workdayOrdinalOf} inverted.
 *
 * @throws for a fractional ordinal: which day a fraction falls on is the
 * caller's decision ({@link firstWorkdayOf}, {@link lastWorkdayOf}), never a
 * rounding made here.
 */
export function dateOfWorkdayOrdinal(ordinal: number): IsoDate {
  if (!Number.isSafeInteger(ordinal)) {
    throw new Error(`a date needs a whole workday ordinal, got ${String(ordinal)}`);
  }
  return asIso(dateOfWorkdayIndex(ordinal));
}

/**
 * Project day zero is the first weekday on or after `from`. Fractions stay in the
 * schedule and are floored after {@link snapWorkdays} when projecting a date.
 * @throws For negative or non-finite offsets.
 * @throws {CalendarRangeError} When the projected instant exceeds the Date range.
 */
export function addWorkdays(from: IsoDate, workdays: number): IsoDate {
  if (!Number.isFinite(workdays) || workdays < 0) {
    throw new Error(`workdays must be zero or more, got ${String(workdays)}`);
  }
  const start = toUtc(nextWorkday(from));
  // Proof: removing the snap started the successor on 2026-08-20, its predecessor's last day.
  const answer = dateOfWorkdayIndex(workdayIndexOf(start) + Math.floor(snapWorkdays(workdays)));
  // Proof: removing this guard makes `reports an offset beyond Date's range as
  // a calendar-range error` fail with an untyped RangeError from toISOString.
  if (Number.isNaN(answer.getTime())) throw new CalendarRangeError(from, workdays);
  return asIso(answer);
}

/** Start constraints roll weekends forward and clamp dates before project day zero to zero. */
export function workdaysBetween(from: IsoDate, to: IsoDate): number {
  const start = toUtc(nextWorkday(from));
  const end = toUtc(nextWorkday(to));
  if (end.getTime() <= start.getTime()) return 0;
  return workdayIndexOf(end) - workdayIndexOf(start);
}

/** Offset zero is a valid first-day deadline. An earlier ceiling needs its own outcome. */
export type DeadlineOffset =
  | { readonly kind: 'offset'; readonly offset: number }
  | { readonly kind: 'before-work-package-start' };

/**
 * Inclusive workday ceiling counted from the first working day on or after work-package start.
 * A weekend deadline rolls back to Friday. A ceiling before day zero returns
 * `before-work-package-start`, including when that Friday precedes the four-digit calendar.
 * @throws When either input fails {@link isIsoDate}.
 */
export function deadlineOffsetOf(workPackageStart: IsoDate, deadline: IsoDate): DeadlineOffset {
  const dayZero = toUtc(nextWorkday(workPackageStart));
  // Proof: formatting the rolled Friday before comparing it made the command return 500 for 0000-01-02.
  const at = previousWorkdayUtc(deadline);
  if (at.getTime() < dayZero.getTime()) return { kind: 'before-work-package-start' };
  return { kind: 'offset', offset: workdayIndexOf(at) - workdayIndexOf(dayZero) };
}

/**
 * Whether a value is a zone this runtime can read instants in: one of
 * `Intl.supportedValuesOf('timeZone')`, or the literal `UTC` that list may leave
 * out. Validated once at the boundary that stores a **work package timezone**; the
 * list is the runtime's, so `GET /api/timezones` serves the same one and a
 * select built from it cannot offer a zone this refuses.
 */
export function isTimezone(value: unknown): value is string {
  // Proof: reduced to `typeof value === 'string'` and `isTimezone admits UTC and
  // Europe/Kyiv and refuses Kyiv` failed on `Kyiv`; watched 2026-10-12.
  return typeof value === 'string' && supportedTimezones().has(value);
}

let timezones: ReadonlySet<string> | undefined;

/** The zones {@link isTimezone} admits, in the runtime's order, `UTC` included. */
export function listTimezones(): readonly string[] {
  return [...supportedTimezones()];
}

function supportedTimezones(): ReadonlySet<string> {
  timezones ??= new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
  return timezones;
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The calendar day an instant falls on in `zone` — the one zoned day function
 * every fill and every card reads (`step-node-attempts` design D3).
 *
 * `en-CA` because its parts are already year, month and day in ISO order; the
 * parts are joined rather than the formatted string trusted, so a locale data
 * change cannot slip a separator in. The formatter is kept per zone: a read
 * folds every attempt of a plan.
 *
 * @throws on a stamp that is not a finite instant (a clock that answered
 * nothing) and on a zone {@link isTimezone} refuses — a stored zone is trusted
 * state, so an unknown one is a fault, never a reason to read UTC instead.
 */
export function isoDateOfInstantIn(zone: string, epochMs: number): IsoDate {
  if (!Number.isFinite(epochMs)) throw new Error(`not an instant: ${String(epochMs)}`);
  if (!isTimezone(zone)) throw new Error(`not a timezone: ${JSON.stringify(zone)}`);
  let formatter = dayFormatters.get(zone);
  if (formatter === undefined) {
    // Proof: `timeZone` dropped from these options and, under `TZ=UTC`,
    // `isoDateOfInstantIn('Europe/Kyiv', 2026-10-11T23:30Z) is 2026-10-12` read
    // `2026-10-11`; under the host's EEST `reads the UTC calendar day off an epoch
    // instant` failed too (`2026-09-12` for `2026-09-13`); watched 2026-10-12.
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(zone, formatter);
  }
  const parts = formatter.formatToParts(epochMs);
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const found = parts.find((candidate) => candidate.type === type);
    if (found === undefined) throw new Error(`no ${type} in the day of ${String(epochMs)}`);
    return found.value;
  };
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

/**
 * The calendar day an instant falls on, in UTC: {@link isoDateOfInstantIn} for
 * the `UTC` zone, kept because a work package that never set a zone reads every
 * instant there and every existing fill stays byte-identical.
 *
 * Throws on a stamp that is not a finite instant, which is R5's answer to a
 * clock that answered nothing.
 */
export function isoDateOfInstant(epochMs: number): IsoDate {
  return isoDateOfInstantIn('UTC', epochMs);
}
