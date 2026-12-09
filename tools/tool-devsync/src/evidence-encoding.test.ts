import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { expect, test } from 'bun:test';

const root = resolve(import.meta.dir, '../../..');
const change = 'cross-project-dependencies';
const captures = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/evidence-capture-revisions.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));

function normalizeDisplay(bytes: Buffer): Buffer {
  // Latin-1 preserves each byte while the historical formatter strips line-end whitespace.
  return Buffer.from(
    bytes
      .toString('latin1')
      .replace(/[ \t\r]+(?=\n|$)/g, '')
      .replace(/\n*$/, '\n'),
    'latin1',
  );
}

function checksum(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

test('all historical checksum manifests have a capture revision', () => {
  const prefix = `openspec/changes/${change}/evidence/`;
  const paths = execFileSync(
    'git',
    ['ls-tree', '-r', '--name-only', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1', '--', prefix],
    { cwd: root },
  )
    .toString()
    .trimEnd()
    .split('\n');
  expect(captures.map(([packet]) => packet)).toEqual(
    paths
      .filter((path) => path.endsWith('/SHA256SUMS'))
      .map((path) => path.slice(prefix.length, -'/SHA256SUMS'.length))
      .sort(),
  );
});

for (const [packet, revision] of captures) {
  test(`stored checksums and readable evidence reproduce the ${packet} capture`, () => {
    const relative = `openspec/changes/${change}/evidence/${packet}`;
    const captured = (name: string) =>
      execFileSync('git', ['cat-file', 'blob', revision + ':' + relative + '/' + name], {
        cwd: root,
        maxBuffer: 8 * 1024 * 1024,
      });
    const rows = captured('SHA256SUMS')
      .toString()
      .trimEnd()
      .split('\n')
      .map((line) => {
        const match = /^([a-f0-9]{64}) {2}([^/\\\r\n]+)$/.exec(line);
        if (!match) throw new Error('Invalid checksum in ' + packet);
        return { name: match[2], digest: match[1] };
      });
    const locations = [change, `archive/????-??-??-${change}`].flatMap((folder) =>
      [
        ...new Bun.Glob(`openspec/changes/${folder}/proposal.md`).scanSync({
          cwd: root,
        }),
      ].map((path) => dirname(path)),
    );
    expect(locations.length).toBeGreaterThan(0);
    for (const location of locations) {
      const directory = join(root, location, 'evidence', packet);
      const entries = readdirSync(directory, { withFileTypes: true });
      expect(entries.every((entry) => entry.isFile())).toBe(true);
      const names = rows.map((row) => row.name);
      const extra =
        packet === 'external-command-parity' ? ['README.md', 'independent-review.md'] : [];
      expect(entries.map((entry) => entry.name).sort()).toEqual(
        [...names, 'SHA256SUMS', ...extra].sort(),
      );
      const current = [];
      for (const { name, digest } of rows) {
        const stored = readFileSync(join(directory, name));
        const actual = checksum(stored);
        current.push(actual + '  ' + name);
        // Proof: a rehashed fabricated display and a rehashed substitute raw file both passed sha256sum and failed here.
        if (name !== 'ENCODING.md' && actual !== digest) {
          const original = captured(name);
          expect(checksum(original), name).toBe(digest);
          expect(stored.equals(normalizeDisplay(original)), name).toBe(true);
        }
        const suffix = '.raw.base64.txt';
        if (name.endsWith(suffix)) {
          const encoded = stored.toString('ascii').replace(/\s/g, '');
          const raw = Buffer.from(encoded, 'base64');
          expect(raw.toString('base64') === encoded, name).toBe(true);
          const display = readFileSync(join(directory, name.slice(0, -suffix.length)));
          const escaped = Buffer.from(raw.toString('latin1').replaceAll('\0', '\\u0000'), 'latin1');
          expect(display.equals(escaped) || display.equals(normalizeDisplay(escaped)), name).toBe(
            true,
          );
        }
      }
      // Proof: sha256sum accepted a missing row. Comparing the complete ordered manifest rejected it.
      expect(readFileSync(join(directory, 'SHA256SUMS'), 'utf8')).toBe(current.join('\n') + '\n');
    }
  });
}
