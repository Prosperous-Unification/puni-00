import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';
import { DiBag } from 'di-bag';

const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));

/**
 * The directories whose subdirectories are modules, and the default identifier segment each
 * location implies: a library module carries its ring, a module under an app its runtime word. The
 * frontend's runtimes under `apps/wbs/fe-01/src/runtime` own lifetimes rather than modules and
 * carry no index block, so they are not a root.
 */
const MODULE_ROOTS = [
  { root: 'libs/wbs/application/core/src/module', segment: 'application' },
  { root: 'apps/wbs/be-01/src/module', segment: 'backend' },
  { root: 'apps/wbs/fe-01/src/modules', segment: 'frontend' },
] as const;

/**
 * The frontend modules composed by plain functions instead of sealed as a DI Bag module, so they
 * carry no `module.ts` and no `moduleLabel`. Each must also import no `di-bag` outside its tests:
 * a composition that starts building a bag has to seal and leave this list, rather than pass as
 * a labelled module it is not.
 */
const UNSEALED: readonly string[] = [
  'module.frontend.calendar-markers',
  // Proof (2026-10-22): omitting dependency-lookup failed sealing with its missing module.ts.
  'module.frontend.dependency-lookup',
  'module.frontend.directory',
  'module.frontend.plan-commands',
  'module.frontend.plan-feed',
  'module.frontend.plan-writer',
  'module.frontend.project',
  // Proof (2026-09-27, integration round 5): without this entry the merged tree failed the sealing
  // test with `apps/wbs/fe-01/src/modules/saved-plans: has no module.ts and is not declared unsealed`.
  'module.frontend.saved-plans',
];

/** The project a `kinds.json` shim row lives in, and the segment of the modules it may name. */
const PROJECTS = [
  { prefix: 'libs/wbs/application/core/', segment: 'application' },
  { prefix: 'apps/wbs/be-01/', segment: 'backend' },
] as const;

/** How a `kinds.json` shim row names the module that owns what it re-exports. */
const SHIM_OWNER =
  /^re-export shim; delete when importers use (?:@wbs\/core or )?the ([a-z0-9-]+) module directly$/;

/**
 * The other shim dispositions `kinds.json` uses, which forward a be-01 file to a library rather
 * than to a module; the capture is the core service file a `@wbs/core/service/<file>` row names.
 * Any row mentioning a shim that is neither this, on a be-01 path, nor {@link SHIM_OWNER} is
 * refused, and a named core service file must exist.
 *
 * Known limit: a be-01 owner row rewritten into the `@wbs/core directly` or
 * `@wbs/runtime-portable directly` form is skipped, until forwarding rows are compared by identity
 * against the library's index. The kind rules own the wording.
 */
const SHIM_FORWARD =
  /^re-export shim; delete when importers use @wbs\/(?:core(?:\/service\/([a-z0-9.-]+))?|runtime-portable) directly$/;

/** Where a `@wbs/core/service/<file>` forwarding row's file lives. */
const CORE_SERVICES = 'libs/wbs/application/core/src/service';

/** One current module directory, its stable wiki identity and its location-derived DI label. */
interface ModuleDirectory {
  readonly directory: string;
  readonly moduleId: string;
  readonly label: string;
}

/**
 * Every module directory under {@link MODULE_ROOTS}, sorted within each root. `stat` follows a
 * symbolic link, so a linked module directory is read rather than skipped.
 *
 * @throws When a root is unreadable or holds no directory: a moved root would otherwise read as
 *   "no module disagrees".
 */
async function discoverModuleDirectories(): Promise<readonly ModuleDirectory[]> {
  const modules: ModuleDirectory[] = [];
  for (const { root, segment } of MODULE_ROOTS) {
    const names: string[] = [];
    // Proof (2026-09-24): pointing the backend root at a missing `src/modules` failed all five
    // tests with `ENOENT: no such file or directory, scandir` (0 pass, 5 fail).
    for (const entry of await readdir(join(WORKSPACE, root))) {
      if ((await stat(join(WORKSPACE, root, entry))).isDirectory()) names.push(entry);
    }
    names.sort();
    // Proof (2026-09-24): keeping files instead of directories failed all five tests with
    // `libs/wbs/application/core/src/module holds no module directory` (0 pass, 5 fail).
    if (names.length === 0) throw new Error(`${root} holds no module directory`);
    for (const name of names) {
      // Published wiki identities survive these two WBS directory moves; DI labels follow location.
      const moduleId =
        root === 'libs/wbs/application/core/src/module' && name === 'work-package'
          ? 'module.application.project'
          : root === 'apps/wbs/fe-01/src/modules' && name === 'work-package'
            ? 'module.frontend.project'
            : `module.${segment}.${name}`;
      modules.push({
        directory: `${root}/${name}`,
        moduleId,
        label: `${segment}.${name}`,
      });
    }
  }
  return modules;
}

/** Every runtime value a file exports, in export order. */
async function exportedValues(path: string): Promise<readonly unknown[]> {
  const namespace: unknown = await import(join(WORKSPACE, path));
  if (typeof namespace !== 'object' || namespace === null) {
    throw new Error(`${path} did not load as a module namespace`);
  }
  const values: readonly unknown[] = Object.values(namespace);
  return values;
}

/**
 * The exact label on the sealed module exported by `module.ts`. Installing it makes DI Bag
 * validate that the single runtime export really is a module; no provider is acquired.
 *
 * `moduleLabel` is the sealing value, including when every binding is exported or the module
 * installs a labelled child. Binding-label strings cannot establish either fact.
 *
 * @throws When `module.ts` exports anything but exactly one value, or when DI Bag refuses it as a
 *   module.
 */
async function sealedModuleLabel(directory: string): Promise<unknown> {
  const values = await exportedValues(`${directory}/module.ts`);
  // Proof (2026-09-24): appending `export const decoy = capacityModule;` to Capacity's module.ts
  // failed "seals every module under the label its location implies" with `…/capacity/module.ts
  // exports 2 values, expected 1` (4 pass, 1 fail).
  if (values.length !== 1) {
    throw new Error(`${directory}/module.ts exports ${String(values.length)} values, expected 1`);
  }
  // The host supplies none of the module's requirements, which the type checker refuses;
  // the runtime still builds the graph without resolving any service.
  const builder = DiBag.createBuilder() as unknown as {
    withInstalledModules: (modules: readonly unknown[]) => { buildContainer: () => unknown };
  };
  builder.withInstalledModules([values[0]]).buildContainer();
  const module = values[0];
  if (typeof module !== 'object' || module === null || !('moduleLabel' in module)) {
    throw new Error(`${directory}/module.ts has no moduleLabel getter`);
  }
  return module.moduleLabel;
}

/**
 * The non-test sources under a module directory that import `di-bag`, including hidden paths and
 * those reached through a symbolic link.
 * @throws When a symbolic link under the directory is broken.
 */
async function findDiBagImporters(directory: string): Promise<readonly string[]> {
  const importers: string[] = [];
  const sources = new Bun.Glob('**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}').scan({
    cwd: join(WORKSPACE, directory),
    dot: true,
    followSymlinks: true,
    throwErrorOnBrokenSymlink: true,
  });
  // Proof (2026-09-27): with Bun's default scan options, a `.internal/bag.ts` importing `di-bag`
  // under Project passed the sealing test; with these options it failed with
  // `…/project/.internal/bag.ts: imports di-bag in a module declared unsealed`.
  // Proof (2026-09-27): a broken `.internal/broken.ts` link under Project failed the sealing test
  // with `ENOENT: no such file or directory, open '.internal/broken.ts'`.
  for await (const path of sources) {
    if (/\.test\.[cm]?[jt]sx?$/.test(path)) continue;
    const source = await readFile(join(WORKSPACE, directory, path), 'utf8');
    if (/['"]di-bag['"]/.test(source)) importers.push(`${directory}/${path}`);
  }
  return importers.sort();
}

/**
 * The `moduleId` of the one `module-index` block in a module's README.
 *
 * The wiki reads any HTML comment containing `module-index`, however spaced, across lines, and
 * never inside a code fence. Rather than reimplement that grammar, the README may hold exactly one
 * `<!--` at all, in prose, a code span or a fence alike, on a line in the one spelling written
 * here, with no code fence opening above it. So the check and the wiki read the same identifier or
 * the check refuses: a block inside a fence is refused, and a block the wiki reads across several
 * lines is refused as not a module-index line.
 *
 * @throws When the README is unreadable, holds any other HTML comment or none, its one comment is
 *   not that line, a code fence opens above it, or the block is not JSON carrying a string
 *   `moduleId`.
 */
async function indexedModuleId(directory: string): Promise<string> {
  const source = await readFile(join(WORKSPACE, directory, 'README.md'), 'utf8');
  const comments = source.split('<!--').length - 1;
  // Proof (2026-09-24): repeating Capacity's index line at the end of its README, and appending
  // it inside a Markdown code fence instead, each failed "indexes every module under the
  // identifier its location implies" with `…/capacity/README.md holds 2 HTML comments, expected
  // 1` (4 pass, 1 fail each).
  if (comments !== 1) {
    throw new Error(`${directory}/README.md holds ${String(comments)} HTML comments, expected 1`);
  }
  const blocks = source
    .split('\n')
    .map((line) => /^<!-- module-index (\{.*\}) -->$/.exec(line)?.[1])
    .filter((block) => block !== undefined);
  // Proof (2026-09-24): respelling Capacity's block `<!--module-index {`, which the wiki still
  // reads, failed the same test with `…/capacity/README.md's one HTML comment is not a
  // module-index line` (4 pass, 1 fail).
  if (blocks.length !== 1) {
    throw new Error(`${directory}/README.md's one HTML comment is not a module-index line`);
  }
  const lines = source.split('\n');
  const at = lines.findIndex((line) => line.startsWith('<!-- module-index '));
  // Proof (2026-09-24): wrapping Plan document's index line in a Markdown code fence, which the
  // wiki then ignores, failed the same test with `…/plan-document/README.md's module-index line
  // follows a code fence` (4 pass, 1 fail).
  if (lines.slice(0, at).some((line) => /^ {0,3}(```|~~~)/.test(line))) {
    throw new Error(`${directory}/README.md's module-index line follows a code fence`);
  }
  const parsed: unknown = JSON.parse(blocks[0]);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('moduleId' in parsed) ||
    typeof parsed.moduleId !== 'string'
  ) {
    throw new Error(`${directory}/README.md's module-index block names no moduleId`);
  }
  return parsed.moduleId;
}

/** One JSON record: the fields this check reads, each checked where it is read. */
type JsonRecord = Readonly<Record<string, unknown>>;

/** A JSON file's array under one top-level key, each element an object. */
async function recordsOf(path: string, key: string): Promise<readonly JsonRecord[]> {
  const parsed: unknown = JSON.parse(await readFile(join(WORKSPACE, path), 'utf8'));
  const records: unknown =
    typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, key) : undefined;
  if (!Array.isArray(records)) throw new Error(`${path} has no ${key} array`);
  return records.map((record: unknown, index) => {
    if (typeof record !== 'object' || record === null) {
      throw new Error(`${path} ${key}[${String(index)}] is not an object`);
    }
    return Object.fromEntries(Object.entries(record));
  });
}

/** One string field of a record, or `undefined` when the record carries none. */
function textOf(record: JsonRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/** The module directory a path lies in, when it lies under one of {@link MODULE_ROOTS}. */
function moduleDirectoryOf(path: string): string | undefined {
  for (const { root } of MODULE_ROOTS) {
    if (path.startsWith(`${root}/`)) return `${root}/${path.slice(root.length + 1).split('/')[0]}`;
  }
  return undefined;
}

test('discovers the modules of every root', async () => {
  const identifiers = (await discoverModuleDirectories()).map(({ moduleId }) => moduleId);

  expect(identifiers).toContain('module.application.plan-history');
  expect(identifiers).toContain('module.backend.optimization');
  // Proof (2026-09-27): dropping the frontend root failed this test at this line and the sealing
  // test with `module.frontend.calendar-markers: declared unsealed, yet no such module directory`.
  expect(identifiers).toContain('module.frontend.preferences');
});

test('seals every module under the label its location implies', async () => {
  const modules = await discoverModuleDirectories();
  const mismatches: string[] = [];
  for (const { directory, label, moduleId } of modules) {
    const hasModuleFile = await Bun.file(join(WORKSPACE, directory, 'module.ts')).exists();
    if (UNSEALED.includes(moduleId)) {
      // Proof (2026-09-27): adding a `module.ts` to Project failed this test with
      // `…/modules/project: declared unsealed, yet has module.ts` (4 pass, 1 fail).
      if (hasModuleFile) mismatches.push(`${directory}: declared unsealed, yet has module.ts`);
      // Proof (2026-09-27): importing `DiBag` into Project's composition.ts failed this test with
      // `…/project/composition.ts: imports di-bag in a module declared unsealed` (4 pass, 1 fail).
      for (const importer of await findDiBagImporters(directory)) {
        mismatches.push(`${importer}: imports di-bag in a module declared unsealed`);
      }
      continue;
    }
    // Proof (2026-09-27): renaming Preferences' module.ts failed this test with
    // `…/modules/preferences: has no module.ts and is not declared unsealed` (4 pass, 1 fail).
    if (!hasModuleFile) {
      mismatches.push(`${directory}: has no module.ts and is not declared unsealed`);
      continue;
    }
    const actual = await sealedModuleLabel(directory);
    // Proof (2026-09-26): a forged Capacity private key and a labelled inner module under an
    // unlabelled Capacity wrapper each failed this test with `moduleLabel undefined, expected
    // application.capacity`; disabling this comparison made each planted module pass.
    // Proof (2026-09-27): Preferences' label respelled `frontend.preference` failed this test with
    // `…/modules/preferences: moduleLabel frontend.preference, expected frontend.preferences`.
    if (actual !== label) {
      mismatches.push(`${directory}: moduleLabel ${String(actual)}, expected ${label}`);
    }
  }
  for (const moduleId of UNSEALED) {
    // Proof (2026-09-27): declaring a `module.frontend.gone` unsealed failed this test with
    // `module.frontend.gone: declared unsealed, yet no such module directory` (4 pass, 1 fail).
    if (!modules.some((module) => module.moduleId === moduleId)) {
      mismatches.push(`${moduleId}: declared unsealed, yet no such module directory`);
    }
  }

  expect(mismatches).toEqual([]);
});

test('indexes every module under its stable identifier', async () => {
  const mismatches: string[] = [];
  for (const { directory, moduleId } of await discoverModuleDirectories()) {
    const indexed = await indexedModuleId(directory);
    // Proof (2026-09-24): Capacity's README naming `module.application.capacities` failed this
    // test with `…/capacity: README names module.application.capacities` (4 pass, 1 fail).
    // Proof (2026-09-27): Plan feed's README naming `module.frontend.plan-feeds` failed it with
    // `…/modules/plan-feed: README names module.frontend.plan-feeds`, and deleting its index
    // line with `…/plan-feed/README.md holds 0 HTML comments, expected 1` (4 pass, 1 fail each).
    // Proof (2026-10-22): the missing dependency-lookup README failed this read with ENOENT.
    if (indexed !== moduleId) mismatches.push(`${directory}: README names ${indexed}`);
  }

  expect(mismatches).toEqual([]);
});

function selectsDirectory(selector: unknown, directory: string): boolean {
  return (
    typeof selector === 'object' &&
    selector !== null &&
    'kind' in selector &&
    selector.kind === 'prefix' &&
    'value' in selector &&
    selector.value === directory
  );
}

function pilotRegistrationMismatches(
  modules: readonly ModuleDirectory[],
  rows: readonly JsonRecord[],
  boundaries: readonly JsonRecord[],
): string[] {
  const mismatches: string[] = [];
  const unregistered: string[] = [];
  for (const { directory, moduleId } of modules) {
    const boundaryId = `boundary.${moduleId.slice('module.'.length)}`;
    const row = rows.filter((candidate) => textOf(candidate, 'moduleId') === moduleId);
    const boundary = boundaries.filter(
      (candidate) =>
        textOf(candidate, 'boundaryId') === boundaryId ||
        selectsDirectory(candidate['selector'], directory),
    );
    if (row.length === 0 && boundary.length === 0) {
      unregistered.push(moduleId);
      continue;
    }
    // Proof (2026-09-24): Capacity's `modules.json` row renamed `module.application.capacities`
    // failed "registers every module in the pilot under that identifier" with
    // `…/capacity: modules.json does not index it once as module.application.capacity` and the
    // reverse clause's line (4 pass, 1 fail).
    if (row.length !== 1 || textOf(row[0], 'indexPath') !== `${directory}/README.md`) {
      mismatches.push(`${directory}: modules.json does not index it once as ${moduleId}`);
    }
    // Proof (2026-09-24): Capacity's boundary renamed `boundary.application.capacities`, then its
    // selector pointed at the Step directory, each failed the same test with `…/capacity:
    // policy.json does not select it once as boundary.application.capacity` (4 pass, 1 fail).
    if (
      boundary.length !== 1 ||
      textOf(boundary[0], 'boundaryId') !== boundaryId ||
      !selectsDirectory(boundary[0]['selector'], directory)
    ) {
      mismatches.push(`${directory}: policy.json does not select it once as ${boundaryId}`);
    }
  }
  for (const row of rows) {
    const directory = moduleDirectoryOf(textOf(row, 'indexPath') ?? '');
    const owner = modules.find((candidate) => candidate.directory === directory);
    // Proof (2026-09-27): Plan feed's row indexing Project's README failed the same test with
    // `modules.json: module.frontend.plan-feed indexes apps/wbs/fe-01/src/modules/project`.
    // Proof (2026-09-24): the Memory source row's index path moved to Plan document's README
    // failed the same test with `modules.json: module.adapter.store-memory indexes
    // …/plan-document` alone (4 pass, 1 fail).
    if (directory !== undefined && owner?.moduleId !== textOf(row, 'moduleId')) {
      mismatches.push(`modules.json: ${String(textOf(row, 'moduleId'))} indexes ${directory}`);
    }
  }

  return [...mismatches, ...unregistered];
}

test('registers every module in the pilot under that identifier', async () => {
  const modules = await discoverModuleDirectories();
  const rows = await recordsOf('docs/wiki-policy/modules.json', 'modules');
  const boundaries = await recordsOf('docs/wiki-policy/policy.json', 'boundaries');
  expect(pilotRegistrationMismatches(modules, rows, boundaries)).toEqual([]);
});

test('refuses a second boundary under a different identifier for the same module', () => {
  const directory = 'libs/wbs/application/core/src/module/plan-document';
  const modules = [
    { directory, moduleId: 'module.application.plan-document', label: 'application.plan-document' },
  ];
  const rows = [
    { moduleId: 'module.application.plan-document', indexPath: `${directory}/README.md` },
  ];
  const selector = { kind: 'prefix', value: directory };
  const boundary = { boundaryId: 'boundary.application.plan-document', selector };
  expect(pilotRegistrationMismatches(modules, rows, [boundary])).toEqual([]);
  expect(
    pilotRegistrationMismatches(modules, rows, [
      boundary,
      { boundaryId: 'boundary.application.document-alias', selector },
    ]),
  ).toEqual([
    `${directory}: policy.json does not select it once as boundary.application.plan-document`,
  ]);
});

/** What {@link shimRowMismatches} found: the rows naming a module, and every row it refuses. */
interface ShimRowAudit {
  readonly named: number;
  readonly mismatches: readonly string[];
}

/**
 * Check every `kinds.json` row that mentions a shim: a row naming a module must name the sealed
 * module whose files export every value the shim exports, and any other shim row must use a
 * be-01 forwarding form whose named core service file exists.
 */
async function shimRowMismatches(entries: readonly JsonRecord[]): Promise<ShimRowAudit> {
  const modules = await discoverModuleDirectories();
  const mismatches: string[] = [];
  let named = 0;
  for (const entry of entries) {
    const path = textOf(entry, 'path');
    const disposition = textOf(entry, 'disposition') ?? '';
    const owner = SHIM_OWNER.exec(disposition)?.[1];
    if (path === undefined) continue;
    if (owner === undefined) {
      // Proof (2026-09-24): Capacity's shim row starting `Re-export shim` failed "names in
      // kinds.json only the module that owns every export of the shim" with
      // `…/service/capacity.service.ts: re-export shim disposition matches no known form`
      // (4 pass, 1 fail).
      if (!/shim/i.test(disposition)) continue;
      const forward = path.startsWith('apps/wbs/be-01/') ? SHIM_FORWARD.exec(disposition) : null;
      const service = forward?.[1];
      // Proof (2026-09-24): Capacity's shim row reworded to end `the capacity module`, and
      // rewritten into the `@wbs/core directly` form only be-01 rows may use, each failed the same
      // test with `…/service/capacity.service.ts: re-export shim disposition matches no known
      // form` (4 pass, 1 fail each).
      if (forward === null) {
        mismatches.push(`${path}: re-export shim disposition matches no known form`);
      } else if (
        service !== undefined &&
        !(await Bun.file(join(WORKSPACE, CORE_SERVICES, `${service}.ts`)).exists())
      ) {
        // Proof (2026-09-24): the be-01 `assumed-assignee.ts` row forwarding to a missing
        // `assumed-assignee-missing` failed the same test with `…: forwards to a core service
        // that does not exist: assumed-assignee-missing` (4 pass, 1 fail).
        mismatches.push(`${path}: forwards to a core service that does not exist: ${service}`);
      }
      continue;
    }
    named += 1;
    const project = PROJECTS.find(({ prefix }) => path.startsWith(prefix));
    const module = modules.find(
      ({ moduleId }) => moduleId === `module.${String(project?.segment)}.${owner}`,
    );
    // Proof (2026-09-24): Capacity's shim row naming `the capacities module` failed the same test
    // with `…/service/capacity.service.ts: names no sealed module capacities` (4 pass, 1 fail).
    if (module === undefined) {
      mismatches.push(`${path}: names no sealed module ${owner}`);
      continue;
    }
    const files = (await readdir(join(WORKSPACE, module.directory))).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
    );
    const owned = new Set<unknown>();
    for (const file of files) {
      for (const value of await exportedValues(`${module.directory}/${file}`)) owned.add(value);
    }
    const shimmed = await exportedValues(path);
    // Proof (2026-09-24): Capacity's shim row naming `the step module` failed the same test with
    // `…/service/capacity.service.ts: re-exports what …/module/step does not export`
    // (4 pass, 1 fail).
    if (shimmed.length === 0 || shimmed.some((value) => !owned.has(value))) {
      mismatches.push(`${path}: re-exports what ${module.directory} does not export`);
    }
  }
  return { named, mismatches };
}

test('names in kinds.json only the module that owns every export of the shim', async () => {
  const entries = await recordsOf('docs/code-organization/kinds.json', 'entries');
  // Every re-export shim row was retired with its importers on 2026-09-29, so the real ledger may
  // name no module at all; the case below keeps the check reading rows that do.
  expect((await shimRowMismatches(entries)).mismatches).toEqual([]);
});

test('checks each shim row form against the files it names', async () => {
  const core = 'libs/wbs/application/core/src';
  const capacity = `${core}/module/capacity/capacity.resource.ts`;
  const namesCapacity =
    're-export shim; delete when importers use @wbs/core or the capacity module directly';
  // Proof (2026-09-24): a pattern expecting `modules directly` matched no row of the then-live
  // ledger and failed the former real-ledger assertion with `Expected: > 0`, `Received: 0`.
  // Proof (2026-09-29): the same `modules directly` fault in {@link SHIM_OWNER} failed this case
  // with `named` 0 against 2 and both module-naming rows refused as matching no known form
  // (5 pass, 1 fail).
  // Proof (2026-09-29): pointing {@link CORE_SERVICES} at a missing `src/services` failed this case
  // with the `present.ts` row refused as forwarding to a core service that does not exist:
  // auth.service (5 pass, 1 fail).
  const audit = await shimRowMismatches([
    { path: capacity, disposition: namesCapacity },
    { path: `${core}/service/directory-usage.ts`, disposition: namesCapacity },
    { path: `${core}/service/clean-name.ts`, disposition: 'Re-export shim of clean-name' },
    {
      path: 'apps/wbs/be-01/src/service/absent.ts',
      disposition: 're-export shim; delete when importers use @wbs/core/service/absent directly',
    },
    {
      path: 'apps/wbs/be-01/src/service/present.ts',
      disposition:
        're-export shim; delete when importers use @wbs/core/service/auth.service directly',
    },
    {
      path: `${core}/service/roll-up.ts`,
      disposition: 'pure domain code; move to the domain library',
    },
  ]);

  expect(audit).toEqual({
    named: 2,
    mismatches: [
      `${core}/service/directory-usage.ts: re-exports what ${core}/module/capacity does not export`,
      `${core}/service/clean-name.ts: re-export shim disposition matches no known form`,
      'apps/wbs/be-01/src/service/absent.ts: forwards to a core service that does not exist: absent',
    ],
  });
});
