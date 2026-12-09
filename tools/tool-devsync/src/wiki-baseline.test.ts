import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { expect, test } from 'bun:test';

const repository = resolve(import.meta.dir, '../../..');
const inventory = 'docs/experiment-evidence/baseline-inventory.v1.json';
const revision = '7851161bf96312750d07b933ca5d42b75ce575c7';

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: repository });
}

function hashBlob(object: string): string {
  return createHash('sha256')
    .update(git('cat-file', 'blob', object))
    .digest('hex');
}

test('the wiki baseline records every original Git tuple and the adopted schema bytes', () => {
  const listing = git('ls-tree', '-r', '-z', revision).toString('utf8');
  const entries = listing.split('\0');
  expect(entries.pop()).toBe('');
  const tuples = entries.map((entry) => {
    const tab = entry.indexOf('\t');
    const [mode, , blob] = entry.slice(0, tab).split(' ');
    return { path: entry.slice(tab + 1), mode, blob };
  });
  const stored: unknown = JSON.parse(readFileSync(join(repository, inventory), 'utf8'));
  // Proof: substituting a tuple blob, mode, tree or either schema digest passed CLI validation
  // and failed this comparison. Restoring the archived inventory passed both.
  expect(stored).toEqual({
    schemaVersion: 1,
    inventoryId: 'inventory.baseline.7851161b',
    selection: {
      kind: 'committed',
      revision,
      tree: git('rev-parse', revision + '^{tree}')
        .toString('utf8')
        .trim(),
    },
    entries: tuples,
    untracked: [],
    protocol: {
      protocolId: 'inventory.v1',
      blob: hashBlob(
        'cb151d10ad3d72466bb09c26cbdea4147635339f:tools/tool-wiki/src/contracts/records.ts',
      ),
    },
    classificationPolicy: {
      policyId: 'classification.baseline.v1',
      blob: hashBlob(
        '5d34605a1d76fa658346cc9a67579dbac6ea3614:tools/tool-wiki/src/contracts/fixtures/classification-policy.v1.json',
      ),
    },
  });
});
