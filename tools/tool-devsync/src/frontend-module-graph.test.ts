import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';

import { readDeclaredConsumers, readImporters } from './module-consumers';

const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));
const APPLICATION = 'apps/wbs/fe-01';
const MODULES = `${APPLICATION}/src/modules`;

const modules = (await readdir(join(WORKSPACE, MODULES), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const { importers } = await readImporters(
  MODULES,
  modules,
  [[APPLICATION, 'tsconfig.app.json']],
  (path) => !/\.test\.[cm]?[jt]sx?$/.test(path) && !path.startsWith('src/testing/'),
);

/**
 * The frontend module graph check (adopt-frontend-lifetimes task 12): every module's declared
 * consumers equal the production files that import it. The modules a runtime installs rather than
 * a sealed DI Bag graph have no `module.ts` to resolve, so this is the graph they are checked by;
 * the sealed ones are held to the same edges.
 */
describe('frontend module graph', () => {
  // Proof (2026-10-11): filtering every directory out of `modules` failed `has modules to check`
  // with `Expected: > 0, Received: 0`.
  test('has modules to check', () => {
    expect(modules.length).toBeGreaterThan(0);
  });

  // Proof (2026-10-11): deleting `runtime/project-runtime.ts` from calendar-markers' declared
  // consumers failed `calendar-markers is imported only by its declared consumers` with that file
  // as the one received extra importer; on the dispatch base the undeclared
  // `components/people/people-load-summary.tsx` failed directory-management the same way.
  // Answering empty compiler options failed all nine modules: `@/…` stopped resolving.
  // Proof (2026-10-12): omitting `components/wbs/use-attempt-actions.ts` from plan-commands'
  // declared consumers failed `plan-commands is imported only by its declared consumers` with
  // that production type importer as the one received extra path (9 pass, 1 fail).
  test.each(modules)('%s is imported only by its declared consumers', async (name) => {
    expect({ module: name, importers: importers.get(name) }).toEqual({
      module: name,
      importers: await readDeclaredConsumers(MODULES, name),
    });
  });
});
