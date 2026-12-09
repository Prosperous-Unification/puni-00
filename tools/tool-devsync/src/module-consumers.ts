import { readFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));

async function listSources(project: string, include: (path: string) => boolean): Promise<string[]> {
  const sources: string[] = [];
  for await (const path of new Bun.Glob('src/**/*.{ts,tsx}').scan({
    cwd: join(WORKSPACE, project),
  })) {
    if (include(path)) {
      sources.push(`${project}/${path}`);
    }
  }
  return sources.sort();
}

function readCompilerOptions(project: string, filename: string): ts.CompilerOptions {
  const directory = join(WORKSPACE, project);
  const config = join(directory, filename);
  const read = ts.readConfigFile(config, (path) => ts.sys.readFile(path));
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, directory, {}, config);
  const error = parsed.errors.at(0);
  if (error !== undefined) {
    throw new Error(`${config}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`);
  }
  return parsed.options;
}

/**
 * The workspace-relative files one source imports, through static, type-only, re-export and
 * literal dynamic imports. Unresolved specifiers are outside this file-based comparison.
 */
async function readImportedFiles(
  source: string,
  options: ts.CompilerOptions,
): Promise<readonly string[]> {
  const containing = join(WORKSPACE, source);
  const text = await readFile(containing, 'utf8');
  return ts
    .preProcessFile(text, true, true)
    .importedFiles.map(
      ({ fileName }) =>
        ts.resolveModuleName(fileName, containing, options, ts.sys).resolvedModule
          ?.resolvedFileName,
    )
    .filter((resolved) => resolved !== undefined)
    .map((resolved) => relative(WORKSPACE, resolved).split(sep).join('/'));
}

/**
 * Each module's production importers outside its own directory: the module graph's edges into
 * it. A runtime that installs a module, a sibling that builds on it and a delivery file that
 * reads it are all edges of the same kind here.
 */
export async function readImporters(
  directory: string,
  modules: readonly string[],
  projects: readonly (readonly [string, string])[],
  include: (path: string) => boolean,
): Promise<{ sources: ReadonlySet<string>; importers: ReadonlyMap<string, readonly string[]> }> {
  const sources = new Set<string>();
  const importers = new Map(modules.map((name) => [name, new Set<string>()]));
  const prefix = directory + '/';
  for (const [project, config] of projects) {
    const options = readCompilerOptions(project, config);
    for (const source of await listSources(project, include)) {
      sources.add(source);
      for (const imported of await readImportedFiles(source, options)) {
        if (!imported.startsWith(prefix)) continue;
        const target = imported.slice(prefix.length).split('/')[0];
        if (source.startsWith(prefix + target + '/')) continue;
        importers.get(target)?.add(source);
      }
    }
  }
  return {
    sources,
    importers: new Map([...importers].map(([name, files]) => [name, [...files].sort()])),
  };
}

/**
 * The production importers a module's README index declares under `externalConsumers`.
 *
 * @throws When the README holds no single `module-index` line, or the block declares its
 *   consumers in any form but a `declared` list of paths.
 */
export async function readDeclaredConsumers(
  directory: string,
  name: string,
  scope?: ReadonlySet<string>,
): Promise<readonly string[]> {
  const source = await readFile(join(WORKSPACE, directory, name, 'README.md'), 'utf8');
  const blocks = source
    .split('\n')
    .map((line) => /^<!-- module-index (\{.*\}) -->$/.exec(line)?.[1])
    .filter((block) => block !== undefined);
  if (blocks.length !== 1) {
    throw new Error(
      `${directory}/${name}/README.md holds ${String(blocks.length)} module-index lines`,
    );
  }
  // Burokrat validates the full candidate schema. Check the projection this command uses below.
  const block = JSON.parse(blocks[0] ?? '') as ConsumerRecord;
  return consumerPaths(block, `${directory}/${name}/README.md`, scope);
}

interface ConsumerRecord {
  externalConsumers: {
    kind: string;
    memberships?: { kind: string; path?: string; prefix?: string; exclusions?: string[] }[];
  };
}

function within(path: string, directory: string): boolean {
  return path === directory || path.startsWith(directory + '/');
}

function consumerPaths(
  record: ConsumerRecord,
  owner: string,
  scope?: ReadonlySet<string>,
): string[] {
  const consumers = record.externalConsumers;
  if (scope && (consumers.kind === 'none' || consumers.kind === 'none-known')) return [];
  if (consumers.kind !== 'declared' || !Array.isArray(consumers.memberships)) {
    throw new Error(`${owner} declares no externalConsumers list`);
  }
  const paths: string[] = [];
  for (const member of consumers.memberships) {
    if (member.kind === 'path' && typeof member.path === 'string') {
      if (!scope || scope.has(member.path)) paths.push(member.path);
      continue;
    }
    if (
      scope &&
      member.kind === 'directory-prefix' &&
      typeof member.prefix === 'string' &&
      Array.isArray(member.exclusions)
    ) {
      for (const path of scope) {
        if (
          within(path, member.prefix) &&
          !member.exclusions.some((excluded) => within(path, excluded))
        )
          paths.push(path);
      }
      continue;
    }
    throw new Error(`${owner} has an unsupported consumer selector`);
  }
  // The wiki resolves overlapping memberships to a union. The frontend's exact-path check also catches duplicates.
  return scope ? [...new Set(paths)].sort() : paths.sort();
}

const CORE = 'libs/wbs/application/core';
const RESOURCE_MODULES = `${CORE}/src/module`;
if (import.meta.main) {
  const manifest = 'docs/wiki-policy/modules.json';
  // The policy owns the full mapping schema. Only registered core module indexes enter this scan.
  const mapping = JSON.parse(await readFile(join(WORKSPACE, manifest), 'utf8')) as {
    modules: (ConsumerRecord & { indexPath: string })[];
  };
  const registered = new Map<string, ConsumerRecord>();
  for (const entry of mapping.modules) {
    const directory = dirname(entry.indexPath);
    if (dirname(directory) !== RESOURCE_MODULES || basename(entry.indexPath) !== 'README.md')
      continue;
    const name = basename(directory);
    if (registered.has(name)) throw new Error(`Duplicate registered module: ${name}`);
    registered.set(name, entry);
  }
  for await (const index of new Bun.Glob('*/README.md').scan({
    cwd: join(WORKSPACE, RESOURCE_MODULES),
  })) {
    const name = dirname(index);
    if (!registered.has(name)) {
      const contents = await readFile(join(WORKSPACE, RESOURCE_MODULES, index), 'utf8');
      if (contents.includes('<!-- module-index '))
        throw new Error(`Unregistered WBS core module index: ${index}`);
    }
  }
  if (!registered.size) throw new Error('No registered WBS core module indexes');
  const { sources, importers } = await readImporters(
    RESOURCE_MODULES,
    [...registered.keys()],
    [
      [CORE, 'tsconfig.lib.json'],
      ['apps/wbs/be-01', 'tsconfig.lib.json'],
    ],
    (path) => !/\.(?:test|spec)\.[jt]sx?$/.test(path),
  );
  const differences: string[] = [];
  for (const [name, entry] of registered) {
    const found = importers.get(name);
    if (!found) throw new Error(`No scan for ${name}`);
    const declared = await readDeclaredConsumers(RESOURCE_MODULES, name, sources);
    // Proof: removing a real type importer, or adding a new one, makes the direct CI command fail.
    for (const path of found) {
      if (!declared.includes(path)) differences.push(`${name}: undeclared importer ${path}`);
    }
    for (const path of declared) {
      if (!found.includes(path)) differences.push(`${name}: no direct import in ${path}`);
    }
    if (JSON.stringify(declared) !== JSON.stringify(consumerPaths(entry, manifest, sources))) {
      differences.push(`${name}: consumer paths disagree with ${manifest}`);
    }
  }
  if (differences.length) throw new Error(differences.join('\n'));
  process.stdout.write(
    `Verified direct consumer indexes for ${String(importers.size)} WBS core modules\n`,
  );
}
