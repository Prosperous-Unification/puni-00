import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { SqliteSource } from '@wbs/store-sqlite';
import * as sqlite from '@wbs/store-sqlite/db';
import { expect, spyOn, test } from 'bun:test';

import {
  copyOrganizationCatalogueFixture,
  migrateOrganizationCatalogueFixture,
} from './organization-catalogue-fixture';
import { OrganizationHarness } from './organization-harness';

for (const composed of [false, true])
  test(`default ${composed ? 'composed' : 'standalone'} organization fixture uses the actual current catalogue migration`, async () => {
    const harness = composed
      ? OrganizationHarness.openComposedWith({})
      : OrganizationHarness.open();
    try {
      expect(
        harness.sqlite
          .query("SELECT name FROM sqlite_master WHERE type='table' AND name='step'")
          .all(),
      ).toEqual([]);
      expect(harness.sqlite.query('SELECT id FROM step_definition').all()).toEqual([]);
      expect(harness.sqlite.query('SELECT id FROM step_binding').all()).toEqual([]);
      expect(
        harness.sqlite
          .query('SELECT name FROM __drizzle_migrations ORDER BY name DESC LIMIT 1')
          .all(),
      ).toEqual([{ name: '20261206120000_add_organization_audit_vocabulary' }]);
      expect(harness.sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      await harness.closeComposed();
    }
  });

test('copies the complete current catalogue into independent routine organization fixtures', async () => {
  const owned: OrganizationHarness[] = [];
  const own = (harness: OrganizationHarness) => {
    owned.push(harness);
    return harness;
  };
  const catalogue = (harness: OrganizationHarness) => ({
    ledger: harness.sqlite.query('SELECT name, hash FROM __drizzle_migrations ORDER BY name').all(),
    schema: harness.sqlite
      .query('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name')
      .all(),
    foreignKeyViolations: harness.sqlite.query('PRAGMA foreign_key_check').all(),
  });
  try {
    const real = own(OrganizationHarness.open({ migrate: migrateOrganizationCatalogueFixture }));
    const expected = catalogue(real);
    expect(existsSync(join(dirname(real.databasePath()), 'before-catalogue.db'))).toBe(true);
    const standalone = own(OrganizationHarness.open());
    const composed = own(OrganizationHarness.openComposedWith({}));
    for (const harness of [standalone, composed]) {
      expect(catalogue(harness)).toEqual(expected);
      expect(existsSync(join(dirname(harness.databasePath()), 'before-catalogue.db'))).toBe(false);
    }
    const path = standalone.databasePath();
    const bytes = readFileSync(path);
    expect(() => {
      copyOrganizationCatalogueFixture(path);
    }).toThrow('EEXIST');
    expect(readFileSync(path)).toEqual(bytes);
    standalone.sqlite.run('CREATE TABLE harness_isolation_probe (id INTEGER)');
    expect(catalogue(composed)).toEqual(expected);
    expect(catalogue(own(OrganizationHarness.open()))).toEqual(expected);
  } finally {
    for (const harness of owned.reverse()) await harness.closeComposed();
  }
});

test('current uncomposed organization fixture closes its actual application writer before removal', () => {
  const open = sqlite.openConnection;
  let writer: sqlite.Connection | undefined;
  const observed = spyOn(sqlite, 'openConnection').mockImplementation((...args) => {
    const connection = open(...args);
    writer = connection;
    return connection;
  });
  let harness: OrganizationHarness | undefined;
  let closed = false;
  try {
    harness = OrganizationHarness.open({ migrate: migrateOrganizationCatalogueFixture });
    if (writer === undefined) throw new Error('fixture application writer was not acquired');
    const actual = writer;
    expect(actual.db.all('SELECT 1 AS value')).toEqual([{ value: 1 }]);
    const directory = dirname(harness.databasePath());
    harness.close();
    closed = true;
    expect(() => actual.db.all('SELECT 1 AS value')).toThrow();
    expect(existsSync(directory)).toBe(false);
  } finally {
    observed.mockRestore();
    if (harness !== undefined && !closed) harness.close();
  }
});

test('current composed organization fixture retains its directory until actual Source close succeeds', async () => {
  const harness = OrganizationHarness.openComposedWith({
    migrate: migrateOrganizationCatalogueFixture,
  });
  // This test selects the actual private owner solely to inject its close failure.
  const source = (harness as unknown as { composedSource: SqliteSource }).composedSource;
  const directory = dirname(harness.databasePath());
  const failure = new Error('injected organization fixture Source close failure');
  const close = spyOn(source, 'close').mockRejectedValue(failure);
  let caught: unknown;
  try {
    try {
      await harness.closeOwned();
    } catch (cause: unknown) {
      caught = cause;
    }
    expect(caught).toBe(failure);
    expect(existsSync(directory)).toBe(true);
    expect(harness.sqlite.query('SELECT 1 AS value').all()).toEqual([{ value: 1 }]);
  } finally {
    close.mockRestore();
    await harness.closeOwned();
  }
  expect(existsSync(directory)).toBe(false);
});
