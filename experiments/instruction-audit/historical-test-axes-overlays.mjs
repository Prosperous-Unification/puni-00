import process from 'node:process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { inspectSpecSources } from '../../apps/twilight-structure/twilight-burokrat/cli/src/evidence/spec-sources';

const checkpoints = new Map([
  [undefined, '21c2cf8a0a6cd81b0ba646753c9df97ffb4d6fc4'],
  ['--name-review', '6043639bc832fa7e68ad8fddbcf724c033d30cc8'],
  ['--main-checkpoint', 'b773e5f64d9b8eeb1bffcd9ceda099425f14297a'],
]);
const [checkpoint, ...extra] = process.argv.slice(2);
const revision = checkpoints.get(checkpoint);
if (revision === undefined || extra.length)
  throw new Error('Expected no arguments, --name-review or --main-checkpoint');
const repository = resolve(import.meta.dir, '../..');
const observation = inspectSpecSources(repository, revision);
const { inputs, requirements, operations, candidate, observationDigest, certifies } = observation;
const keyOf = ({ capability, title }) => JSON.stringify([capability, title]);
const canonical = new Set(requirements.map(keyOf));
const sourceDigests = new Map(inputs.map(({ path, digest }) => [path, digest]));

const byRequirement = new Map();
for (const operation of operations) {
  if (operation.kind !== 'ADDED' && operation.kind !== 'MODIFIED') continue;
  const key = keyOf(operation);
  const siblings = byRequirement.get(key) ?? [];
  siblings.push(operation);
  byRequirement.set(key, siblings);
}

function identity({ capability, title, kind, source, fragmentDigest }) {
  const sourceDigest = sourceDigests.get(source);
  if (sourceDigest === undefined)
    throw new Error('Operation source was not inventoried: ' + source);
  return {
    capability,
    title,
    kind,
    path: source,
    sourceDigest,
    digest: fragmentDigest,
  };
}

const overlaps = [];
const missingPredecessors = [];
for (const [key, siblings] of byRequirement) {
  if (new Set(siblings.map(({ source }) => source)).size > 1) overlaps.push(siblings.map(identity));
  if (canonical.has(key) || siblings.some(({ kind }) => kind === 'ADDED')) continue;
  for (const operation of siblings) {
    const row = identity(operation);
    const renames = operations.filter(
      (rename) =>
        rename.kind === 'RENAMED' &&
        rename.from !== undefined &&
        rename.source === row.path &&
        keyOf(rename) === key &&
        canonical.has(keyOf({ capability: row.capability, title: rename.from })),
    );
    missingPredecessors.push({ ...row, renameSources: renames.map(({ from }) => from) });
  }
}

const namePaths =
  checkpoint === '--name-review'
    ? new Set([
        'openspec/changes/column-widths-drag/specs/wbs-domain/spec.md',
        'openspec/changes/name-column-drag/specs/wbs-domain/spec.md',
      ])
    : new Set();

writeFileSync(
  process.stdout.fd,
  JSON.stringify(
    {
      revision,
      candidate,
      observationDigest,
      certifies,
      sourceCounts: {
        files: inputs.length,
        canonical: canonical.size,
        operations: operations.length,
      },
      missingPredecessors,
      overlaps,
      nameSources: inputs.filter(({ path }) => namePaths.has(path)),
      nameOperations: operations
        .filter(({ source }) => namePaths.has(source))
        .map((operation) => ({
          ...identity(operation),
          scenarioCount: operation.scenarios.length,
        })),
    },
    null,
    2,
  ) + '\n',
);
