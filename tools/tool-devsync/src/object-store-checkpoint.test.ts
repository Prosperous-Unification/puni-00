import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

const root = resolve(import.meta.dir, '../../..');
const change = 'openspec/changes/observability-environment-parity';
const checkpoint = 'evidence/object-store-archive-checkpoint.json';
const count = 'number.integer>=0';
const sha256 = /^[a-f0-9]{64}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const location = type({ path: /^\//, mode: /^0[0-7]{3}$/ }).onUndeclaredKey('reject');
const layer = type({
  digest,
  compressedBytes: count,
  decodedBytes: count,
  logicalFileBytes: count,
  entries: count,
  regularFiles: count,
  directories: count,
  hardlinks: count,
  symlinks: count,
  whiteouts: count,
}).onUndeclaredKey('reject');
const checkpointShape = type({
  schemaVersion: '1',
  qualification: "'historical-journal'",
  archive: {
    image: 'string>=1',
    platform: "'linux/amd64'",
    manifest: digest,
    config: digest,
    sha256,
    bytes: count,
    original: location,
    retained: location,
    receipt: type({
      name: "'archive.json'",
      mode: /^0[0-7]{3}$/,
      bytes: count,
      sha256,
    }).onUndeclaredKey('reject'),
  },
  firstCapture: { bufferBytes: count, metadataBytes: count, processPeakRssKiB: count },
  layers: layer.array().atLeastLength(1),
}).onUndeclaredKey('reject');
const toolchainShape = type({
  runtimeImages: { objectStore: { role: "'object-store'", name: 'string>=1', digest } },
});
const counts = [
  'compressedBytes',
  'decodedBytes',
  'logicalFileBytes',
  'entries',
  'regularFiles',
  'directories',
  'hardlinks',
  'symlinks',
  'whiteouts',
] as const;

function gitText(revision: string, path: string): string {
  return execFileSync('git', ['show', `${revision}:${path}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
}

function tablesIn(markdown: string, heading: string): string[][][] {
  const start = markdown.indexOf(`\n### ${heading}\n`);
  if (start === -1) throw new Error(`Missing archive section ${heading}`);
  const body = markdown.slice(start + 1).split(/\n#{1,5} /, 2)[0];
  return Array.from(body.matchAll(/^(?:\|[^\n]+\|\n)+/gm), ([table]) =>
    table
      .trimEnd()
      .split('\n')
      .slice(2)
      .map((row) =>
        row
          .slice(1, -1)
          .split('|')
          .map((cell) => cell.trim().replaceAll('`', '')),
      ),
  );
}

test('the OCI checkpoint preserves the recorded layers and keeps the archived accounting consistent', () => {
  const prior = gitText('646f8bdd175eeb6d70ae7931bf122c8c55404ec1', `${change}/verify.md`);
  const captureTables = tablesIn(prior, 'Actual existing archive control');
  const measuredTables = tablesIn(prior, 'Single actual retained-archive positive');
  const regressionTables = tablesIn(prior, 'Authorized retained-archive regression control');
  expect([captureTables.length, measuredTables.length, regressionTables.length]).toEqual([1, 2, 1]);

  const reports = [
    `${change}/verify.md`,
    'openspec/changes/archive/*-observability-environment-parity/verify.md',
  ].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: root })]);
  expect(reports).toHaveLength(1);
  const format = new Intl.NumberFormat('en-US');
  for (const report of reports) {
    const current = fromMarkdown(readFileSync(join(root, report), 'utf8'));
    const links: string[] = [];
    visit(current, 'link', (link) => {
      if (link.url === checkpoint) links.push(link.url);
    });
    expect(links).toHaveLength(3);

    const { archive, firstCapture, layers } = checkpointShape.assert(
      JSON.parse(readFileSync(join(root, dirname(report), checkpoint), 'utf8')),
    );
    const lock = toolchainShape.assert(
      JSON.parse(
        gitText('1ade5dd85590f08da42641bc5d1d52be43ff9f39', 'infra/versions/toolchain.json'),
      ),
    ).runtimeImages.objectStore;
    // Proof: a validly shaped but changed manifest failed the committed lock comparison.
    expect([archive.image, archive.manifest]).toEqual([lock.name, lock.digest]);
    expect(firstCapture.bufferBytes).toBe(archive.bytes + 1);
    expect(new Set(layers.map((member) => member.digest)).size).toBe(layers.length);
    for (const member of layers) {
      // Proof: altering the entry count failed the per-kind accounting check.
      expect(member.entries).toBe(
        member.regularFiles +
          member.directories +
          member.hardlinks +
          member.symlinks +
          member.whiteouts,
      );
      expect(member.logicalFileBytes + member.entries * 512).toBeLessThan(member.decodedBytes);
    }
    const total = (key: (typeof counts)[number]) =>
      layers.reduce((sum, member) => sum + member[key], 0);
    expect(total('compressedBytes') + firstCapture.metadataBytes).toBeLessThan(archive.bytes);

    // Proof: reordering the layers preserved the totals and failed the original table order.
    expect(captureTables[0]).toEqual([
      ['Archive bytes', format.format(archive.bytes)],
      ['Archive SHA256', archive.sha256],
      ['Locked manifest', archive.manifest],
      ['Config', archive.config],
      ...layers.map((member, i) => [
        `Layer ${String(i + 1)}`,
        `${member.digest}, ${format.format(member.compressedBytes)} bytes`,
      ]),
      ['Platform', archive.platform],
      [
        'Per read/import archive buffer',
        `${format.format(firstCapture.bufferBytes)} bytes (including size-change sentinel)`,
      ],
      ['Parsed metadata bytes', format.format(firstCapture.metadataBytes)],
      [
        'Combined control process observed maximum RSS',
        `${format.format(firstCapture.processPeakRssKiB)} KiB; includes Bun, validation and repeated full-file controls, **not** an admission bound`,
      ],
    ]);
    expect(measuredTables[0]).toEqual([
      ['Whole archive SHA256', archive.sha256],
      ['Whole archive bytes', format.format(archive.bytes)],
      ['Image', archive.image],
      ['Manifest', archive.manifest],
      ['Config', archive.config],
      ['Retained image path/mode', `${archive.retained.path}, ${archive.retained.mode}`],
      [
        'Retained receipt path/mode',
        `Sibling ${archive.receipt.name}, ${archive.receipt.mode}, ${format.format(archive.receipt.bytes)} bytes`,
      ],
      ['Retained receipt SHA256', archive.receipt.sha256],
      ['Original archive path/mode', `${archive.original.path}, ${archive.original.mode}`],
      [
        'Before/after preservation',
        'Both archives and the receipt have identical size, hash and mode before/after',
      ],
    ]);
    expect(measuredTables[1]).toEqual([
      ...layers.map((member) => [
        member.digest,
        ...counts.map((field) => format.format(member[field])),
      ]),
      ['Total', ...counts.map((field) => format.format(total(field)))],
    ]);
    expect(regressionTables[0]).toEqual([
      [
        'Compressed bytes',
        ...layers.map((member) => format.format(member.compressedBytes)),
        format.format(total('compressedBytes')),
      ],
      [
        'Decoded tar bytes',
        ...layers.map((member) => format.format(member.decodedBytes)),
        format.format(total('decodedBytes')),
      ],
      [
        'Logical regular payload',
        ...layers.map((member) => format.format(member.logicalFileBytes)),
        format.format(total('logicalFileBytes')),
      ],
      [
        'Entries',
        ...layers.map((member) => format.format(member.entries)),
        format.format(total('entries')),
      ],
    ]);
  }
});
