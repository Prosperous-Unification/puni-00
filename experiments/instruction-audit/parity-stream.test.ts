import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import {
  journalCommandBlocks,
  journalExcerpts,
  journalPath,
  revision,
} from '../../tools/tool-devsync/src/parity-journal';

test('restoring a journal through stdout delivers every original byte', async () => {
  const root = join(import.meta.dir, '../..');
  const original = execFileSync('git', ['cat-file', 'blob', revision + ':' + journalPath], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const lines = original.split('\n');
  const blocks = [
    ...journalExcerpts(original),
    ...journalCommandBlocks(original).map((block) => ({ ...block, label: 'Recorded commands' })),
  ].sort((a, b) => b.first - a.first);
  for (const { first, last, label, url } of blocks)
    lines.splice(first - 1, last - first + 1, `[${label}](${url})`);
  const folder = mkdtempSync(join(tmpdir(), 'parity-stream-'));
  try {
    const compact = join(folder, 'verify.md');
    writeFileSync(compact, lines.join('\n'));
    const child = Bun.spawn(
      ['bun', join(import.meta.dir, 'parity-report.mjs'), '--restore-excerpts', compact],
      {
        cwd: root,
        stdout: 'pipe',
        stderr: 'inherit',
      },
    );
    const bytes = await new Response(child.stdout).bytes();
    expect(await child.exited).toBe(0);
    expect(bytes.length).toBe(Buffer.byteLength(original));
    expect(Buffer.from(bytes).equals(Buffer.from(original))).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
