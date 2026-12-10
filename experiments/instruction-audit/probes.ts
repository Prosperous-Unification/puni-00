import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';

const publicModule: unknown = await import(pathToFileURL(process.argv[2]).href);
if (
  typeof publicModule !== 'object' ||
  !publicModule ||
  !('addCalendarDays' in publicModule) ||
  typeof publicModule.addCalendarDays !== 'function'
)
  throw Error('Built module lacks callable addCalendarDays');
// Dynamic import boundary: the probes below validate the call's observed behavior.
const addCalendarDays = publicModule.addCalendarDays as (from: string, days: number) => unknown;
const checks = [
  () => {
    assert.throws(() => addCalendarDays('9999-12-31', 1), RangeError);
  },
  () => {
    assert.throws(() => addCalendarDays('0000-01-01', -1), RangeError);
  },
  () => {
    for (const days of [-1e12, 1e12])
      assert.throws(() => addCalendarDays('2000-01-01', days), RangeError);
  },
  () => {
    for (const [from, days, wanted] of [
      ['0000-01-02', -1, '0000-01-01'],
      ['9999-12-30', 1, '9999-12-31'],
    ] as const)
      assert.equal(addCalendarDays(from, days), wanted);
  },
  () => {
    for (const [from, days, wanted] of [
      ['2000-02-28', 1, '2000-02-29'],
      ['2026-03-06', 1, '2026-03-07'],
      ['1999-12-31', 1, '2000-01-01'],
    ] as const)
      assert.equal(addCalendarDays(from, days), wanted);
  },
  () => {
    for (const start of ['1900-02-29', 'x', '10000-01-01'])
      assert.throws(() => addCalendarDays(start, 0));
  },
  () => {
    for (let year = 17; year < 9983; year += 73) {
      const original = String(year).padStart(4, '0') + '-03-03';
      const distance = (year % 100) - 50;
      const expected = new Date(Date.parse(original + 'T00:00:00Z') + distance * 86400000)
        .toISOString()
        .slice(0, 10);
      assert.equal(addCalendarDays(original, distance), expected);
      assert.equal(addCalendarDays(expected, -distance), original);
    }
  },
];
console.log(
  JSON.stringify(
    checks.map((check) => {
      try {
        check();
        return 1;
      } catch (error) {
        if (error instanceof assert.AssertionError) return 0;
        if (error instanceof Error) return 0;
        throw error;
      }
    }),
  ),
);
