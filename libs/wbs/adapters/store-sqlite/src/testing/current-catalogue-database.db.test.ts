import { deepStrictEqual } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, spyOn, test } from 'bun:test';

import * as database from '../db';
import { migrateEmptyCatalogueFixture } from './catalogue-database';
import { createCurrentCatalogueDatabase } from './current-catalogue-database';
import { readRecoveryState } from './recovery-state';

test('fresh current fixtures preserve native schema, data and fixed admission, with independent runtime identity and clocks', () => {
  const root = mkdtempSync(join(tmpdir(), 'wbs-current-catalogue-test-'));
  const custody = { hasUnknownOwner: false };
  try {
    const create = (build: typeof migrateEmptyCatalogueFixture) => {
      const directory = mkdtempSync(join(root, 'case-'));
      const path = join(directory, 'case.db');
      build({ directory, path, reportedAt: 123 }, custody);
      return path;
    };
    const native = create(migrateEmptyCatalogueFixture);
    const current: typeof migrateEmptyCatalogueFixture = ({ path }, owner) => {
      createCurrentCatalogueDatabase(path, owner);
    };
    const first = create(current);
    const since = Date.now();
    const second = create(current);
    const ids = new Set<string>();
    for (const path of [native, first, second]) {
      const sqlite = database.openDatabase(path);
      try {
        const ledger = sqlite
          .query<{ id: string }, []>('SELECT ledger_id AS id FROM runtime_ledger')
          .get();
        if (ledger === null) throw new Error('Missing fixture ledger');
        ids.add(ledger.id);
        expect(() => sqlite.run("UPDATE runtime_ledger SET ledger_id='changed'")).toThrow(
          'immutable',
        );
        if (path === second) {
          expect(
            sqlite.query<{ at: number }, []>('SELECT MIN(created_at) AS at FROM access_role').get()
              ?.at,
          ).toBeGreaterThanOrEqual(since);
          const migrated = sqlite
            .query<{ at: string }, []>(
              "SELECT MIN(applied_at) AS at FROM __drizzle_migrations WHERE name<>'20261115130000_add_step_catalogue'",
            )
            .get();
          if (migrated === null) throw new Error('Missing migration clocks');
          expect(Date.parse(migrated.at)).toBeGreaterThanOrEqual(since);
        }
      } finally {
        sqlite.close();
      }
    }
    expect(ids.size).toBe(3);
    const normalized = (path: string) => {
      const state = readRecoveryState(path);
      for (const { name, rows } of state.tables) {
        for (const entry of rows) {
          const row = entry as Record<string, unknown>;
          if (name === 'runtime_ledger') delete row['ledger_id'];
          if (name === 'access_role') delete row['created_at'];
          if (
            name === '__drizzle_migrations' &&
            row['name'] !== '20261115130000_add_step_catalogue'
          )
            delete row['applied_at'];
        }
      }
      return state;
    };
    deepStrictEqual(normalized(first), normalized(native));
    deepStrictEqual(normalized(second), normalized(native));

    const changed = database.openDatabase(first);
    try {
      changed.run('CREATE TABLE only_first (id INTEGER PRIMARY KEY)');
    } finally {
      changed.close();
    }
    const third = create(current);
    deepStrictEqual(normalized(third), normalized(second));

    const bytes = readFileSync(first);
    expect(() => {
      createCurrentCatalogueDatabase(first, custody);
    }).toThrow('EEXIST');
    expect(readFileSync(first)).toEqual(bytes);
  } finally {
    if (!custody.hasUnknownOwner) rmSync(root, { recursive: true, force: true });
  }
});

test('a refused private seed and uncertain native close retain both failures and the fixture namespace', () => {
  const root = mkdtempSync(join(tmpdir(), 'wbs-catalogue-custody-'));
  const path = join(root, 'failed.db');
  const custody = { hasUnknownOwner: false };
  const primary = new Error('fixture seed refused');
  const cleanup = new Error('fixture close reported uncertainty');
  const open = database.openDatabase;
  const disposed = new Set<string>();
  const fault = spyOn(database, 'openDatabase').mockImplementation((selected) => {
    const sqlite = open(selected);
    if (selected === path) {
      const run = sqlite.run.bind(sqlite);
      const close = sqlite.close.bind(sqlite);
      spyOn(sqlite, 'run').mockImplementation((...args) => {
        if (args[0].startsWith('INSERT INTO runtime_ledger')) throw primary;
        return run(...args);
      });
      spyOn(sqlite, 'close').mockImplementation((...args) => {
        close(...args);
        disposed.add(path);
        throw cleanup;
      });
    }
    return sqlite;
  });
  try {
    let observed: unknown;
    try {
      createCurrentCatalogueDatabase(path, custody);
    } catch (cause: unknown) {
      observed = cause;
    }
    expect(observed).toBeInstanceOf(AggregateError);
    if (!(observed instanceof AggregateError)) throw new Error('Missing paired fixture failure');
    expect(observed.errors).toEqual([primary, cleanup]);
    expect(custody.hasUnknownOwner).toBe(true);
    expect(existsSync(path)).toBe(true);
  } finally {
    fault.mockRestore();
    if (disposed.has(path) || !custody.hasUnknownOwner)
      rmSync(root, { recursive: true, force: true });
  }
});
