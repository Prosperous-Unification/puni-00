import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';

import { addWorkdays } from '../../libs/wbs/domain/domain/src/workday.ts';

const start = '2026-09-01';
const weekdays = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });
if (process.argv[2] === '--calendar') {
  console.log('| Workday | Date |');
  console.log('| ---: | --- |');
  for (let offset = 0; offset < 26; offset++) {
    const date = addWorkdays(start, offset);
    const weekday = weekdays.format(new Date(date + 'T00:00:00Z'));
    console.log(`| ${String(offset)} | ${weekday} ${date} |`);
  }
  process.exit(0);
}

const plan = execFileSync(
  'git',
  [
    'show',
    '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:docs/wbs/testing/2026-08-11-manual-ui-testing-plan.md',
  ],
  { encoding: 'utf8' },
);
const cases = [...plan.matchAll(/^## ([ABCD]\d+) —/gm)].map((match) => match[1]);
assert.deepEqual(
  cases,
  Object.entries({ A: 18, B: 10, C: 6, D: 15 }).flatMap(([group, count]) =>
    Array.from({ length: count }, (_, i) => group + String(i + 1)),
  ),
);

function checkCalendar(table) {
  const offsets = [];
  for (const [, digits, weekday, date] of table.matchAll(
    /\|\s*(\d+)\s*\|\s*(\w{3}) (\d{4}-\d{2}-\d{2})/g,
  )) {
    const offset = Number(digits);
    assert.equal(addWorkdays(start, offset), date);
    assert.equal(weekdays.format(new Date(date + 'T00:00:00Z')), weekday);
    offsets.push(offset);
  }
  assert.deepEqual(
    offsets.sort((a, b) => a - b),
    Array.from({ length: 26 }, (_, i) => i),
  );
}

const calendar = plan
  .split('### Workday ↔ date reference')[1]
  .split('### The two calendar rules')[0];
checkCalendar(calendar);
assert.throws(
  () => checkCalendar(calendar.replace('Tue 2026-10-06', 'Tue 2026-10-07')),
  assert.AssertionError,
);
console.log(
  'Verified 49 case identities and 26 workday/date/weekday triples. Altering a date failed.',
);
