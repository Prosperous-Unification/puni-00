import { expect, test } from 'bun:test';

import { importSqliteTimings } from './import-sqlite-ci-timings';

const head = 'a'.repeat(40);
const names = ['src/fast.test.ts', 'src/types.test.ts'];
const text = [
  'runtime phase start partition=heavy-wbs-store-sqlite head=' + head + ' utc=2026-12-06T00:00:00Z',
  'wbs-store-sqlite: bun test v1.4.4 (38afee6c8)',
  'wbs-store-sqlite: ::group::src/fast.test.ts:',
  'wbs-store-sqlite: ✓ a [3.50ms]',
  'wbs-store-sqlite: ✓ b',
  'wbs-store-sqlite: ::group::src/types.test.ts:',
  'wbs-store-sqlite:  2 pass',
  'wbs-store-sqlite:  0 fail',
  'wbs-store-sqlite: Ran 2 tests across 2 files. [80.00ms]',
  'runtime phase end partition=heavy-wbs-store-sqlite utc=2026-12-06T00:00:01Z elapsedSeconds=1 exit=0',
].join('\n');
test('imports the completed exact-head SQLite artifact and accounts for type-only and untimed cases', () => {
  expect(importSqliteTimings(text, head, names).files).toEqual({
    'src/fast.test.ts': 4,
    'src/types.test.ts': 0,
  });
  for (const changed of [
    text.replace(head, 'b'.repeat(40)),
    text.replace('exit=0', 'exit=1'),
    text.replace('2 pass', '1 pass'),
    text.replace('2 files', '1 file'),
    text.replace('::group::src/types.test.ts:', '::group::src/fast.test.ts:'),
    text.replace(' ✓ b', ' dropped b'),
    text.replace('0 fail', '1 fail'),
  ]) {
    expect(() => importSqliteTimings(changed, head, names)).toThrow();
  }
  expect(() => importSqliteTimings(text, head, [...names, 'src/added.test.ts'])).toThrow();
});
