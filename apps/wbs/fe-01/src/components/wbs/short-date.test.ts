import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  longInstant,
  longIsoDate,
  MalformedDayError,
  shortInstant,
  shortIsoDate,
} from './short-date';

/** Somebody's today, in 2026. */
const IN_2026 = new Date(2026, 6, 15);

const BEHIND_UTC = 'America/Los_Angeles';

// A fresh process sets the Date engine's zone before any module is loaded.
function inZone(zone: string, script: string): string {
  return execFileSync('bun', ['-e', script], {
    encoding: 'utf8',
    env: { ...process.env, TZ: zone },
  }).trim();
}

const MODULE = resolve(process.cwd(), 'src/components/wbs/short-date.ts');
if (!existsSync(MODULE)) {
  throw new Error(`short-date.ts is not at ${MODULE}; this suite runs from apps/wbs/fe-01.`);
}

describe('a calendar day, printed as somebody reads one', () => {
  it('prints the complete projected day beyond the four-digit input range', () => {
    expect(shortIsoDate('+010000-01-03', IN_2026)).toBe("3 Jan '00");
    expect(longIsoDate('+010000-01-03')).toBe('3 Jan +010000');
  });

  it('drops the year while it is the reader’s own', () => {
    expect(shortIsoDate('2026-06-01', IN_2026)).toBe('1 Jun');
    expect(shortIsoDate('2026-11-24', IN_2026)).toBe('24 Nov');
  });

  it('carries the year when it is not, as two digits behind an apostrophe', () => {
    // Never ambiguous: a plan that runs into next year prints that year on the
    // days that are in it, so a bare `1 Jun` always means this year. Two digits
    // since 2026-09-13, because the year is what the date columns are sized by
    // and Dany asked for them narrower — see `offYear`.
    expect(shortIsoDate('2027-06-01', IN_2026)).toBe("1 Jun '27");
    expect(shortIsoDate('2025-06-01', IN_2026)).toBe("1 Jun '25");
    // A year ending in one digit is still two: `'05`, never `'5`.
    expect(shortIsoDate('2105-06-01', IN_2026)).toBe("1 Jun '05");
  });

  it('reads either side of a year boundary as the year it is in', () => {
    expect(shortIsoDate('2026-12-31', IN_2026)).toBe('31 Dec');
    expect(shortIsoDate('2027-01-01', IN_2026)).toBe("1 Jan '27");
  });

  it('prints the day the string says, for a reader west of UTC', () => {
    // Proof: reading a parsed calendar day in local time produced '31|31 May'.
    const printed = inZone(
      BEHIND_UTC,
      `const { shortIsoDate } = await import(${JSON.stringify(MODULE)});` +
        `process.stdout.write(new Date('2026-06-01').getDate() + '|' + shortIsoDate('2026-06-01', new Date(2026, 6, 15)));`,
    );

    expect(printed).toBe('31|1 Jun');
  });

  it('refuses anything that is not a calendar day, rather than printing one', () => {
    // Unknown is not OK: every string reaching this comes from be-01's own
    // `IsoDate`, so anything else is a fault in this application. An em-dash
    // for it would look exactly like a row that has no day.
    // Proof: the `parts === null` throw replaced by `return iso`, this failed
    // on `expected [Function] to throw an error`. Watched, 2026-08-09.
    expect(() => shortIsoDate('2026-6-1', IN_2026)).toThrow(MalformedDayError);
    expect(() => shortIsoDate('', IN_2026)).toThrow(MalformedDayError);
    expect(() => shortIsoDate('2026-06-01T00:00:00Z', IN_2026)).toThrow(MalformedDayError);
    // The shape can match and the day still not exist, which is what the
    // pattern alone cannot refuse.
    expect(() => shortIsoDate('2026-13-01', IN_2026)).toThrow(MalformedDayError);
    expect(() => shortIsoDate('2026-06-00', IN_2026)).toThrow(MalformedDayError);
  });
});

describe('a calendar day named on its own, with its year', () => {
  it('prints the cells’ day and month words and the whole year (F-007)', () => {
    expect(longIsoDate('2026-09-19')).toBe('19 Sep 2026');
    expect(longIsoDate('2027-01-04')).toBe('4 Jan 2027');
  });

  it('refuses anything that is not a calendar day', () => {
    expect(() => longIsoDate('09/19/2026')).toThrow(MalformedDayError);
    expect(() => longIsoDate('2026-13-01')).toThrow(MalformedDayError);
    expect(() => longIsoDate('2026-09-32')).toThrow(MalformedDayError);
  });
});

describe('calendar dates at the display boundary', () => {
  it.each(['2026-02-29', '1900-02-29', '2026-04-31'])(
    'refuses nonexistent %s in both forms',
    (iso) => {
      expect.soft(() => shortIsoDate(iso, IN_2026)).toThrow(MalformedDayError);
      expect.soft(() => longIsoDate(iso)).toThrow(MalformedDayError);
    },
  );

  it.each(['0000-02-29', '0096-02-29', '2000-02-29', '2024-02-29'])(
    'preserves leap day %s',
    (iso) => {
      expect(shortIsoDate(iso, IN_2026)).toBe(`29 Feb '${iso.slice(2, 4)}`);
      expect(longIsoDate(iso)).toBe(`29 Feb ${iso.slice(0, 4)}`);
    },
  );
});

describe('an instant, printed in the browser’s own zone', () => {
  it('prints the day, dropping the year while it is the reader’s own', () => {
    expect(shortInstant(new Date(2026, 5, 1, 9, 30).getTime(), IN_2026)).toBe('1 Jun');
  });

  it('carries the year when it is not', () => {
    expect(shortInstant(new Date(2027, 5, 1, 9, 30).getTime(), IN_2026)).toBe("1 Jun '27");
  });

  it('reads a UTC midnight as the day it is in the zone it is read in', () => {
    // The stated cost of having no display-timezone concept, asserted rather
    // than assumed: an instant is a point in time, and the day it falls on is
    // the reader's own machine's answer. Midnight UTC on 1 June is still the
    // evening of 31 May in Los Angeles — and that is what a reader there
    // should see, because that is when it happened for them.
    //
    // Run in a zone behind UTC for the same reason as above: in this machine's
    // own zone the two answers coincide and the assertion would be empty.
    const printed = inZone(
      BEHIND_UTC,
      `const { shortInstant } = await import(${JSON.stringify(MODULE)});` +
        `process.stdout.write(shortInstant(Date.UTC(2026, 5, 1), new Date(2026, 6, 15)));`,
    );

    expect(printed).toBe('31 May');
    // And the calendar-day formatter, handed the same day as a string, does
    // not move it — which is the whole reason there are two of these.
    expect(shortIsoDate('2026-06-01', IN_2026)).toBe('1 Jun');
  });

  it('keeps a work package start on New Year’s Day when both picker instants still read New Year’s Eve', () => {
    const picker = resolve(process.cwd(), 'src/components/wbs/work-package-picker.ts');
    const card = inZone(
      BEHIND_UTC,
      `const { workPackageCardMeta } = await import(${JSON.stringify(picker)});
       const now = new Date('2027-01-01T00:30:00Z');
       const entry = { createdByName: 'kat', createdAt: +now, startDate: '2027-01-01', lastOpenedAt: +now };
       process.stdout.write(JSON.stringify(workPackageCardMeta(entry, now)));`,
    );
    expect(JSON.parse(card)).toEqual({
      creation: '(31 Dec · kat)',
      start: "Start 1 Jan '27",
      lastOpened: 'Last opened 31 Dec',
    });
  });

  it('refuses an epoch that is not a time', () => {
    expect(() => shortInstant(Number.NaN, IN_2026)).toThrow(MalformedDayError);
  });
});

describe('a moment named on its own', () => {
  it('reads as day, month, year and a 24-hour minute, in the reader’s zone (F-067)', () => {
    expect(longInstant(new Date(2026, 9, 14, 6, 41, 50).getTime())).toBe('14 Oct 2026, 06:41');
    expect(longInstant(new Date(2027, 0, 2, 18, 5).getTime())).toBe('2 Jan 2027, 18:05');
  });

  it('refuses an epoch that is not a time at all', () => {
    expect(() => longInstant(Number.NaN)).toThrow(MalformedDayError);
  });
});
