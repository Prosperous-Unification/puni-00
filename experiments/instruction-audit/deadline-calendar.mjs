import { Database } from 'bun:sqlite';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import { deadlineOffsetOf } from '../../libs/wbs/domain/domain/src/workday.ts';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';

function compare(converter) {
  const earliest = '0000-01-01';
  const latest = '9999-12-31';
  const last = Date.parse(latest + 'T00:00:00Z');
  let weekday = 6;
  let offset = -1;
  let days = 0;
  let errors = 0;
  let before = 0;
  for (let ms = Date.parse(earliest + 'T00:00:00Z'); ms <= last; ms += 86_400_000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const weekend = weekday === 0 || weekday === 6;
    if (!weekend) offset++;
    for (const [start, expected] of [
      [earliest, offset],
      [date, weekend ? -1 : 0],
      [latest, date === latest ? 0 : -1],
    ]) {
      if (expected < 0) before++;
      try {
        const answer = converter(start, date);
        if (
          expected < 0
            ? answer.kind !== 'before-project-start'
            : answer.kind !== 'offset' || answer.offset !== expected
        )
          errors++;
      } catch {
        errors++;
      }
    }
    weekday = (weekday + 1) % 7;
    days++;
  }
  return { days, pairs: days * 3, before, errors };
}

const scratch = mkdtempSync(join(tmpdir(), 'deadline-calendar-'));
try {
  const module = join(scratch, 'workday.ts');
  writeFileSync(
    module,
    execFileSync('git', ['show', baseline + ':libs/wbs/domain/domain/src/workday.ts']),
  );
  const original = await import(pathToFileURL(module).href);
  const prior = compare(original.deadlineOffsetOf);
  const current = compare(deadlineOffsetOf);
  assert.deepEqual(current, { days: 3652425, pairs: 10957275, before: 4695976, errors: 0 });
  assert.equal(prior.errors, 616740);
  console.log(JSON.stringify({ baseline: prior, current }));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const migration = new URL(
  '../../apps/wbs/be-01/drizzle/20260906090000_add_work_item_deadline/',
  import.meta.url,
);
const db = new Database(':memory:');
try {
  db.exec(
    "CREATE TABLE work_item(id TEXT PRIMARY KEY, name TEXT); INSERT INTO work_item VALUES ('sample', 'original')",
  );
  const forward = readFileSync(new URL('migration.sql', migration), 'utf8');
  db.exec(forward);
  assert.deepEqual(db.query('SELECT deadline FROM work_item').values(), [[null]]);
  db.exec("UPDATE work_item SET deadline = '2026-10-09'");
  assert.deepEqual(db.query('SELECT id, name FROM work_item').values(), [['sample', 'original']]);
  db.exec(readFileSync(new URL('down.sql', migration), 'utf8'));
  assert.deepEqual(db.query('SELECT * FROM work_item').values(), [['sample', 'original']]);
  db.exec(forward);
  assert.deepEqual(db.query('SELECT deadline FROM work_item').values(), [[null]]);
} finally {
  db.close();
}
