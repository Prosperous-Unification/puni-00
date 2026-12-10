import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test } from 'bun:test';

import { readOutsideReferences } from './outside-path-literals';

test('a historical reader keeps both occurrences of the same outside path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'path inventory-'));
  try {
    const reader = 'apps/sample/src/read#contract.test.ts';
    await mkdir(join(root, 'apps/sample/src'), { recursive: true });
    await writeFile(
      join(root, reader),
      [
        "readFile('../../../specs/contract.json');",
        "readFile('../../../specs/contract.json');",
        "expect(paths).toEqual(['../../../unread.json']);",
        "readFile('../../../../outside.json');",
      ].join('\n'),
    );
    const refs = await readOutsideReferences(pathToFileURL(root + sep), 'apps/sample');
    expect(refs).toEqual([
      { reader, target: 'specs/contract.json' },
      { reader, target: 'specs/contract.json' },
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
