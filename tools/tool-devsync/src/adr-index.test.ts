import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scratchAsync } from '@tools/test-scratch';
import { expect, it } from 'bun:test';

import { createDocumentChecks } from './current-documents';

const CHECKOUT = fileURLToPath(new URL('../../../', import.meta.url));
const SKILL = join(CHECKOUT, '.agents/skills/domain-modeling');
const COMMAND = join(SKILL, 'scripts/adr.py');

async function invoke(args: string[], markdown = '') {
  const process = Bun.spawn(['python3', COMMAND, ...args], {
    stdin: new Blob([markdown]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

it('ADR numbers are unique and contiguous from 0001', async () => {
  const directories = new Set([join(CHECKOUT, 'docs/adr')]);
  for (const path of createDocumentChecks(CHECKOUT).candidatePaths()) {
    if (/(?:^|\/)docs\/adr\/[^/]+\.md$/.test(path)) directories.add(join(CHECKOUT, dirname(path)));
  }
  // Proof: the root-only filename filter passed an unnumbered decision and a scoped 0002 with no 0001.
  const checked = await invoke(['check', ...directories]);
  expect(checked.code, checked.stderr).toBe(0);
});

it('the published ADR command assigns concurrent authors distinct complete files and refuses retries', async () => {
  const guide = await readFile(join(SKILL, 'ADR-FORMAT.md'), 'utf8');
  const published = /^python3 (\S+) new docs\/adr /m.exec(guide);
  expect(published && resolve(CHECKOUT, published[1])).toBe(COMMAND);
  const repository = await scratchAsync('adr-authoring-');
  const directory = join(repository, 'docs/adr');
  const empty = await invoke(['new', directory, 'empty']);
  expect(empty.code).not.toBe(0);
  expect(await readdir(repository)).toEqual([]);

  const drafts = ['calendar', 'routing', 'storage', 'identity'].map((slug) => ({
    slug,
    body: '# ' + slug + '\n\nDecision and rationale.\n',
  }));
  const publishedPaths = await Promise.all(
    drafts.map(async ({ slug, body }) => {
      const created = await invoke(['new', directory, slug], body);
      expect(created.code, created.stderr).toBe(0);
      expect(await readFile(created.stdout, 'utf8')).toBe(body);
      return created.stdout;
    }),
  );
  const names = await readdir(directory);
  expect(names.sort().map((name) => name.slice(0, 4))).toEqual(['0001', '0002', '0003', '0004']);

  const retry = await invoke(['new', directory, 'calendar'], '# A different decision\n');
  expect(retry.code).not.toBe(0);
  expect(retry.stderr).toContain('already exists');
  expect(await readFile(publishedPaths[0], 'utf8')).toBe(drafts[0].body);
  await writeFile(join(directory, '0007-gap.md'), '# Stranded\n');
  const broken = await invoke(['new', directory, 'other'], '# Another decision\n');
  expect(broken.code).not.toBe(0);
  expect(broken.stderr).toContain('expected ADR number 0005');
  expect(await readdir(directory)).toHaveLength(5);
});
