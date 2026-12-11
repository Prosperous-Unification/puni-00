import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Glob } from 'bun';

/** Locate the indexed report when OpenSpec archives a change or its name is reused. */
export function readIndexedJournal(root: string, change: string, marker: string) {
  const folders = [change, `archive/????-??-??-${change}`];
  const reports = folders.flatMap((folder) =>
    [...new Glob(`openspec/changes/${folder}/verify.md`).scanSync({ cwd: root })].map((path) => ({
      path,
      body: readFileSync(join(root, path), 'utf8'),
    })),
  );
  const indexed =
    reports.length === 1 ? reports : reports.filter(({ body }) => body.includes(marker));
  if (indexed.length !== 1) {
    throw new Error(`Expected one indexed verification journal for ${change}`);
  }
  return indexed[0];
}
