import { addWorkdays } from '../../libs/wbs/domain/domain/src/workday';

// These offsets from a Monday are whole working weeks. UTC calendar weeks give
// an independent expected date, including the expanded year when it applies.
const start = '2026-01-05';
const differences: string[] = [];
for (const workdays of [10, 30_000_000, 60_000_000]) {
  const date = new Date(start + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (workdays / 5) * 7);
  const expected = date.toISOString().split('T')[0];
  const actual = addWorkdays(start, workdays);
  if (actual !== expected)
    differences.push(`${String(workdays)} workdays: ${actual} versus ${expected}`);
}
if (differences.length) throw new Error(differences.join('\n'));
