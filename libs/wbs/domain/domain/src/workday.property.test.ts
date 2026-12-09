import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

import {
  addWorkdays,
  type DeadlineOffset,
  deadlineOffsetOf,
  type IsoDate,
  previousWorkday,
  workdaysBetween,
} from './workday';

const DAY_MS = 86_400_000;

/**
 * The loop `addWorkdays` was until 2026-09-02, kept here as the oracle.
 *
 * Copied rather than imported on purpose: the point is to compare the closed
 * form against an independent implementation of the same rule, and an oracle
 * that called the thing under test would prove nothing. It is deliberately the
 * naive walk — a `Date` per calendar day, weekends included and then skipped —
 * because that is what shipped and what every date in the repo was computed
 * with.
 */
function addWorkdaysByWalking(from: IsoDate, workdays: number): IsoDate {
  let at = new Date(`${from}T00:00:00Z`);
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) {
    at = new Date(at.getTime() + DAY_MS);
  }
  for (let moved = 0; moved < Math.floor(workdays); moved += 1) {
    do {
      at = new Date(at.getTime() + DAY_MS);
    } while (at.getUTCDay() === 0 || at.getUTCDay() === 6);
  }
  return at.toISOString().slice(0, 10);
}

/** The same, for `workdaysBetween`. */
function workdaysBetweenByWalking(from: IsoDate, to: IsoDate): number {
  const weekdayOn = (date: IsoDate): Date => {
    let at = new Date(`${date}T00:00:00Z`);
    while (at.getUTCDay() === 0 || at.getUTCDay() === 6) at = new Date(at.getTime() + DAY_MS);
    return at;
  };
  const start = weekdayOn(from);
  const end = weekdayOn(to);
  if (end.getTime() <= start.getTime()) return 0;
  let count = 0;
  let at = start;
  while (at.getTime() < end.getTime()) {
    at = new Date(at.getTime() + DAY_MS);
    if (at.getUTCDay() !== 0 && at.getUTCDay() !== 6) count += 1;
  }
  return count;
}

/** Walk backward from a date to the nearest workday. */
function previousWorkdayByWalking(date: IsoDate): IsoDate {
  let at = new Date(`${date}T00:00:00Z`);
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) {
    at = new Date(at.getTime() - DAY_MS);
  }
  return at.toISOString().slice(0, 10);
}

/** The same, for `deadlineOffsetOf`. */
function deadlineOffsetOfByWalking(workPackageStart: IsoDate, deadline: IsoDate): DeadlineOffset {
  // Day zero is the first workday on or after workPackageStart
  let dayZero = new Date(`${workPackageStart}T00:00:00Z`);
  while (dayZero.getUTCDay() === 0 || dayZero.getUTCDay() === 6) {
    dayZero = new Date(dayZero.getTime() + DAY_MS);
  }

  // The deadline rolls backward to the nearest workday
  let at = new Date(`${deadline}T00:00:00Z`);
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) {
    at = new Date(at.getTime() - DAY_MS);
  }

  // If rolled deadline is before day zero, it's before work package start
  if (at.getTime() < dayZero.getTime()) {
    return { kind: 'before-work-package-start' };
  }

  // Count workdays from dayZero to at
  let count = 0;
  let current = dayZero;
  while (current.getTime() < at.getTime()) {
    current = new Date(current.getTime() + DAY_MS);
    if (current.getUTCDay() !== 0 && current.getUTCDay() !== 6) {
      count += 1;
    }
  }

  return { kind: 'offset', offset: count };
}

/**
 * A `DeadlineOffset` as one comparable string.
 *
 * Reading `.offset` off the union to compare two of them does not typecheck —
 * `before-work-package-start` has no such field, which is the whole reason the
 * variant exists — and a per-case `if` inside the loop would compare the two
 * kinds under different rules. One string compares both kinds under one.
 */
function shown(at: DeadlineOffset): string {
  return at.kind === 'offset' ? `offset ${String(at.offset)}` : at.kind;
}

/** Every weekday on both sides of the UTC epoch. The earlier week also crosses it under positive offsets. */
const START_DATES: IsoDate[] = [
  '1969-12-22',
  '1969-12-23',
  '1969-12-24',
  '1969-12-25',
  '1969-12-26',
  '1969-12-27',
  '1969-12-28',
  '2026-06-01', // Monday
  '2026-06-02',
  '2026-06-03',
  '2026-06-04',
  '2026-06-05', // Friday
  '2026-06-06', // Saturday
  '2026-06-07', // Sunday
];

const isoDate = fc
  .integer({ min: -20_000, max: 20_000 })
  .map((days) => new Date(days * DAY_MS).toISOString().slice(0, 10));

// Proof: shifting the epoch by one day broke the projection sweep. Counting calendar
// days in the inverse counted a weekend. The independent walker detected both faults.
describe('the closed form and the walk agree', () => {
  it('for every offset 0..500 from every day of a week', () => {
    const disagreements: string[] = [];
    for (const from of START_DATES) {
      for (let workdays = 0; workdays <= 500; workdays += 1) {
        const closed = addWorkdays(from, workdays);
        const walked = addWorkdaysByWalking(from, workdays);
        if (closed !== walked)
          disagreements.push(`${from}+${String(workdays)}: ${closed} ≠ ${walked}`);
      }
    }
    expect(disagreements).toEqual([]);
    // The precondition: an empty sweep would also report no disagreement.
    expect(addWorkdays('2026-06-05', 1)).toBe('2026-06-08');
  });

  it('for a thousand random dates and offsets', () => {
    fc.assert(
      fc.property(isoDate, fc.integer({ min: 0, max: 2_000 }), (from, workdays) => {
        expect(addWorkdays(from, workdays)).toBe(addWorkdaysByWalking(from, workdays));
      }),
      { numRuns: 1_000, seed: 20_260_902 },
    );
  });

  it('and `workdaysBetween` is the same inverse it was', () => {
    const disagreements: string[] = [];
    for (const from of START_DATES) {
      for (let ahead = -3; ahead <= 400; ahead += 1) {
        const to = new Date(new Date(`${from}T00:00:00Z`).getTime() + ahead * DAY_MS)
          .toISOString()
          .slice(0, 10);
        const closed = workdaysBetween(from, to);
        const walked = workdaysBetweenByWalking(from, to);
        if (closed !== walked) {
          disagreements.push(`${from}→${to}: ${String(closed)} ≠ ${String(walked)}`);
        }
      }
    }
    expect(disagreements).toEqual([]);
    // A date before `from` is zero, not a negative — the clamp, asserted.
    expect(workdaysBetween('2026-06-08', '2026-06-01')).toBe(0);
  });

  it('round-trips: n workdays along is n workdays between', () => {
    fc.assert(
      fc.property(isoDate, fc.integer({ min: 0, max: 500 }), (from, workdays) => {
        expect(workdaysBetween(from, addWorkdays(from, workdays))).toBe(workdays);
      }),
      { numRuns: 500, seed: 20_260_902 },
    );
  });

  it('deadlineOffsetOf(s, addWorkdays(s, k)) is { kind: "offset", offset: k } for every s and k in 0..500', () => {
    const disagreements: string[] = [];
    for (const from of START_DATES) {
      for (let offset = 0; offset <= 500; offset += 1) {
        const deadline = addWorkdays(from, offset);
        const closed = shown(deadlineOffsetOf(from, deadline));
        const expected = `offset ${String(offset)}`;
        if (closed !== expected) {
          disagreements.push(`${from}+${String(offset)}: got ${closed} expected ${expected}`);
        }
      }
    }
    expect(disagreements).toEqual([]);
  });

  it('deadlineOffsetOf is the same inverse it was', () => {
    const disagreements: string[] = [];
    for (const from of START_DATES) {
      for (let ahead = -10; ahead <= 400; ahead += 1) {
        const to = new Date(new Date(`${from}T00:00:00Z`).getTime() + ahead * DAY_MS)
          .toISOString()
          .slice(0, 10);
        const closed = shown(deadlineOffsetOf(from, to));
        const walked = shown(deadlineOffsetOfByWalking(from, to));
        if (closed !== walked) {
          disagreements.push(`${from}→${to}: got ${closed} expected ${walked}`);
        }
      }
    }
    expect(disagreements).toEqual([]);
    // A deadline before the work package's day zero rolls back to before-work-package-start
    expect(deadlineOffsetOf('2026-06-08', '2026-06-01')).toEqual({
      kind: 'before-work-package-start',
    });
  });

  it('previousWorkday walks backward to the nearest workday', () => {
    const disagreements: string[] = [];
    for (const from of START_DATES) {
      for (let behind = -3; behind <= 10; behind += 1) {
        const to = new Date(new Date(`${from}T00:00:00Z`).getTime() + behind * DAY_MS)
          .toISOString()
          .slice(0, 10);
        const closed = previousWorkday(to);
        const walked = previousWorkdayByWalking(to);
        if (closed !== walked) {
          disagreements.push(`${to}: ${closed} ≠ ${walked}`);
        }
      }
    }
    expect(disagreements).toEqual([]);
    // A weekend day rolls backward to the preceding Friday
    expect(previousWorkday('2026-06-06')).toBe('2026-06-05');
    expect(previousWorkday('2026-06-07')).toBe('2026-06-05');
  });

  it('deadlineOffsetOf agrees with the backward walk for arbitrary date pairs', () => {
    // The loop above covers one week of starts exhaustively; this covers pairs
    // no hand-written week would reach — month and year boundaries, leap days,
    // and deadlines on either side of their own work package start.
    fc.assert(
      fc.property(isoDate, fc.integer({ min: -400, max: 400 }), (workPackageStart, ahead) => {
        const deadline = new Date(
          new Date(`${workPackageStart}T00:00:00Z`).getTime() + ahead * DAY_MS,
        )
          .toISOString()
          .slice(0, 10);
        expect(shown(deadlineOffsetOf(workPackageStart, deadline))).toBe(
          shown(deadlineOffsetOfByWalking(workPackageStart, deadline)),
        );
      }),
      { numRuns: 1000, seed: 20_260_906 },
    );
  });
});
