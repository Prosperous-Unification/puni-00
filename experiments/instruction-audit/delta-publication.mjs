import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';

import {
  buildUpdatedSpec,
  findSpecUpdates,
} from '../../node_modules/@fission-ai/openspec/dist/core/specs-apply.js';

const root = resolve(process.argv[2] ?? join(import.meta.dir, '../..'));
const changes = join(root, 'openspec/changes');
const specs = join(root, 'openspec/specs');
const attempts = [];
for (const directory of readdirSync(changes, { withFileTypes: true })) {
  if (!directory.isDirectory() || directory.name === 'archive') continue;
  for (const update of await findSpecUpdates(join(changes, directory.name), specs)) {
    attempts.push({ change: directory.name, update });
  }
}
attempts.sort((left, right) => left.update.source.localeCompare(right.update.source, 'en'));
if (!attempts.length) throw Error('No active spec files');

async function apply(update, change) {
  try {
    return await buildUpdatedSpec(update, change, { silent: true });
  } catch (error) {
    if (!(error instanceof Error) || 'code' in error) throw error;
    return { error: error.message };
  }
}

const projections = [];
for (const { change, update } of attempts) projections.push(await apply(update, change));
const scratch = mkdtempSync(join(tmpdir(), 'spec-publication-'));
try {
  for (const [index, { change, update }] of attempts.entries()) {
    const projection = projections[index];
    const row = { path: relative(root, update.source) };
    if ('error' in projection) {
      row.error = projection.error;
      row.singlePredecessors = [];
      const target = join(scratch, update.id, 'spec.md');
      mkdirSync(dirname(target), { recursive: true });
      for (const [prior, candidate] of attempts.entries()) {
        if (candidate.update.id !== update.id || candidate.change === change) continue;
        const first = projections[prior];
        if ('error' in first || first.noRequirementBlocks) continue;
        writeFileSync(target, first.rebuilt);
        const second = await apply(
          { ...update, targetRoot: scratch, target, exists: true },
          change,
        );
        if (!('error' in second)) row.singlePredecessors.push(candidate.change);
      }
    } else {
      row.counts = projection.counts;
      row.identical = update.exists && readFileSync(update.target, 'utf8') === projection.rebuilt;
      row.warnings = projection.warnings;
    }
    process.stdout.write(JSON.stringify(row) + '\n');
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
