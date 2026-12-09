import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { type } from 'arktype';

const status = type({
  planningHome: { root: 'string' },
  changeRoot: 'string',
  artifactPaths: { 'specs?': { existingOutputPaths: 'string[]' } },
});

/** Map the CLI's exact selection to main specifications in the selected planning home. */
function syncPaths(
  { planningHome, changeRoot, artifactPaths }: typeof status.infer,
  args: string[],
) {
  if (!isAbsolute(planningHome.root) || !isAbsolute(changeRoot))
    throw new Error('Expected absolute OpenSpec planning and change roots');
  const available = artifactPaths.specs?.existingOutputPaths ?? [];
  const [mode, ...requested] = args;
  if (mode !== undefined && mode !== '--only')
    throw new Error('Expected no arguments or --only followed by exact delta paths');
  for (const path of requested)
    if (!available.includes(path)) throw new Error('Unlisted delta: ' + path);
  // Proof: widening a named selection synced other capabilities and failed the nested-delta test.
  const selected = mode === '--only' ? new Set(requested) : new Set(available);
  const directory = join(changeRoot, 'specs');
  return available
    .filter((delta) => selected.has(delta))
    .map((delta) => {
      // Proof: flattening the shared events basename produced the wrong main spec for two areas.
      const location = relative(directory, delta);
      if (
        resolve(delta) !== delta ||
        location.startsWith('..' + sep) ||
        isAbsolute(location) ||
        basename(location) !== 'spec.md' ||
        dirname(location) === '.'
      )
        throw new Error('Expected a capability spec below the selected change: ' + delta);
      return { delta, main: join(planningHome.root, 'openspec', 'specs', location) };
    });
}

const selectedStatus = status.and({ changeName: 'string > 0' });

function batchCapabilities(files: string[]) {
  if (!files.length) throw new Error('Expected at least one selected status file');
  const names = new Set<string>();
  const owners = new Map<string, string[]>();
  let root: string | undefined;
  const changes = files.map((file) => {
    const selected = selectedStatus.assert(JSON.parse(readFileSync(file, 'utf8')));
    const { changeName, planningHome } = selected;
    if (names.has(changeName)) throw new Error('Duplicate selected change: ' + changeName);
    // Proof: dropping the root check admitted two different stores in the batch CLI test.
    if (root !== undefined && root !== planningHome.root) throw new Error('Selected stores differ');
    names.add(changeName);
    root = planningHome.root;
    const mainSpecs = join(root, 'openspec', 'specs');
    // Proof: using basename merged billing/events with identity/events in the native nested fixture.
    const capabilities = syncPaths(selected, [])
      .map(({ main }) => relative(mainSpecs, dirname(main)).split(sep).join('/'))
      .sort();
    if (new Set(capabilities).size !== capabilities.length)
      throw new Error('Duplicate delta in ' + changeName);
    for (const capability of capabilities) {
      const group = owners.get(capability);
      if (group) group.push(changeName);
      else owners.set(capability, [changeName]);
    }
    return { change: changeName, capabilities };
  });
  const conflicts = [...owners]
    .filter(([, group]) => group.length > 1)
    .map(([capability, group]) => ({ capability, changes: group }));
  return { changes, conflicts };
}

try {
  const args = process.argv.slice(2);
  const output =
    args[0] === '--batch'
      ? batchCapabilities(args.slice(1))
      : syncPaths(status.assert(JSON.parse(readFileSync(0, 'utf8'))), args);
  writeFileSync(1, JSON.stringify(output) + '\n');
} catch (error) {
  writeFileSync(
    2,
    'Invalid OpenSpec sync inputs: ' +
      (error instanceof Error ? error.message : String(error)) +
      '\n',
  );
  process.exitCode = 1;
}
