import type { Buffer } from 'node:buffer';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

import { inspectBunTestReports } from './bun-test-reports';
import { hashBytes, hashCanonical } from './content-manifest';

const root = resolve(import.meta.dir, '../../../../../..');
const reports = [
  {
    folder: 'shared-failures-unit-2026-10-17',
    observation: 'shared-failures-inspector.log',
    count: 20,
    digest: '91fdd924db042f439e8aa1bfccb0c4775f18b8bdfd75ed8200dcaaa8ec5400ba',
  },
  {
    folder: 'shared-test-levels-unit-2026-10-17',
    observation: 'shared-test-levels-inspector.log',
    count: 5,
    digest: '0a8decd8c42302cb7fada052ab6f1f9adbaa40cb140f54052a6a1353be77aa62',
  },
  {
    folder: 'shared-test-evidence-unit-2026-10-19',
    observation: 'observation.json',
    count: 12,
    digest: '1372dc64a4f9963da2b2677706dca165d5b1480653779296c11bf0c23400a6be',
  },
];
const files = type({ path: 'string', bytes: 'number', sha256: /^[a-f0-9]{64}$/ }).array();
const inventory = type({ artifacts: files }).or({ files });
const authorityInput = type({
  revision: /^[a-f0-9]{40}$/,
  junit: { path: 'string', digest: /^[a-f0-9]{64}$/ },
});
const observationInput = type({
  authority: { path: 'string', digest: /^[a-f0-9]{64}$/ },
  junit: { path: 'string', digest: /^[a-f0-9]{64}$/ },
  observationDigest: /^[a-f0-9]{64}$/,
});

function replayArchivedObservation(
  report: Buffer,
  authorityBytes: Buffer,
  observation: string,
  digest: string,
) {
  const authority = authorityInput.assert(JSON.parse(authorityBytes.toString('utf8')));
  const original = observationInput.assert(JSON.parse(observation));
  const { observationDigest, ...historical } = original;
  expect(observationDigest).toBe(digest);
  // Proof: changing a case title and rehashing the observation's manifest entry failed here.
  expect(hashCanonical(historical)).toBe(digest);
  expect(historical.authority.digest).toBe(hashBytes(authorityBytes));
  expect(historical.junit).toEqual(authority.junit);
  // Proof: renamed XML with a matching new manifest digest failed the original authority pin.
  expect(hashBytes(report)).toBe(authority.junit.digest);
  const scratch = mkdtempSync(join(tmpdir(), 'archived-shared-unit-'));
  try {
    const junitPath = join(scratch, 'report.xml');
    const authorityPath = join(scratch, 'authority.json');
    writeFileSync(junitPath, report);
    writeFileSync(
      authorityPath,
      JSON.stringify({ ...authority, junit: { ...authority.junit, path: junitPath } }),
    );
    const current = inspectBunTestReports(root, authority.revision, authorityPath);
    expect(current.certifies).toBe(false);
    expect(current.authentication).toEqual({ kind: 'absent' });
    const { observationDigest: replayDigest, ...replayed } = current;
    expect(hashCanonical(replayed)).toBe(replayDigest);
    // Proof: having the inspector turn every failed case into a passing one changed this digest.
    expect(
      hashCanonical({ ...replayed, authority: historical.authority, junit: historical.junit }),
    ).toBe(digest);
    return current;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function testAxesJournals() {
  const journals = [
    'openspec/changes/test-axes/verify.md',
    'openspec/changes/archive/*-test-axes/verify.md',
  ].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: root })]);
  expect(journals.length).toBeGreaterThan(0);
  return journals;
}

test('archived shared Unit observations replay against their original Git revisions', () => {
  for (const journal of testAxesJournals()) {
    const links: string[] = [];
    visit(fromMarkdown(readFileSync(join(root, journal), 'utf8')), 'link', (link) => {
      const label = link.children.at(0);
      if (label?.type === 'text' && label.value === 'Committed Unit report evidence')
        links.push(link.url);
    });
    expect(links).toEqual(reports.map(({ folder }) => 'evidence/' + folder + '/'));
    for (const { folder, observation, count, digest } of reports) {
      const directory = join(root, dirname(journal), 'evidence', folder);
      const manifest = inventory.assert(
        JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')),
      );
      const entries = 'artifacts' in manifest ? manifest.artifacts : manifest.files;
      const read = (name: string) => {
        const bytes = readFileSync(join(directory, name));
        expect(entries.filter(({ path }) => path === name)).toEqual([
          { path: name, bytes: bytes.length, sha256: hashBytes(bytes) },
        ]);
        return bytes;
      };
      const report = read('report.xml');
      const authorityBytes = read('authority.json');
      const replayed = replayArchivedObservation(
        report,
        authorityBytes,
        read(observation).toString('utf8'),
        digest,
      );
      expect(replayed.cases).toHaveLength(count);
      expect(replayed.cases.every(({ status }) => status === 'passed')).toBe(true);
    }
  }
});

test('the archived SQLite API observation retains failed cases and verified compressed receipts', () => {
  const folder = 'evidence/bun-reports-2026-10-17/';
  const manifestShape = type({
    artifacts: type({
      source: 'string',
      artifact: /^[\w.-]+\.gz$/,
      rawBytes: 'number',
      rawSha256: /^[a-f0-9]{64}$/,
      gzipSha256: /^[a-f0-9]{64}$/,
      'rssReceipt?': 'object',
    }).array(),
    watchedFaults: type({ fault: 'string', observed: 'true', exit: '1', log: 'string' }).array(),
  });
  for (const journal of testAxesJournals()) {
    const directory = join(root, dirname(journal), folder);
    const links: string[] = [];
    visit(fromMarkdown(readFileSync(join(root, journal), 'utf8')), 'link', (link) => {
      const label = link.children.at(0);
      if (label?.type === 'text' && label.value === 'SQLite API report evidence')
        links.push(link.url);
    });
    expect(links).toEqual([folder + 'proof-manifest.json']);
    const manifestBytes = readFileSync(join(directory, 'proof-manifest.json'));
    expect(hashBytes(manifestBytes)).toBe(
      '0907b6a0347eb9d64f3d922b14044333dc5b1d8aa0c803f582ed56b6760ffc3e',
    );
    const { artifacts, watchedFaults } = manifestShape.assert(
      JSON.parse(manifestBytes.toString('utf8')),
    );
    expect(artifacts).toHaveLength(114);
    expect(new Set(artifacts.map(({ artifact }) => artifact)).size).toBe(114);
    const raw = new Map<string, Buffer>();
    for (const row of artifacts) {
      const packed = readFileSync(join(directory, row.artifact));
      // Proof: the overlapping inspector capture could not substitute for the serial capture.
      expect(hashBytes(packed), row.artifact).toBe(row.gzipSha256);
      const bytes = gunzipSync(packed);
      expect(bytes.length, row.artifact).toBe(row.rawBytes);
      expect(hashBytes(bytes), row.artifact).toBe(row.rawSha256);
      if (row.rssReceipt !== undefined) {
        const footer = bytes.toString('utf8').trimEnd().split('\n').at(-1);
        if (footer === undefined) throw new Error('Missing resource receipt: ' + row.artifact);
        expect(JSON.parse(footer), row.artifact).toEqual(row.rssReceipt);
      }
      raw.set(row.artifact, bytes);
    }
    const read = (name: string) => {
      const bytes = raw.get(name);
      if (bytes === undefined) throw new Error('Missing archived SQLite artifact: ' + name);
      return bytes;
    };
    expect(watchedFaults).toHaveLength(40);
    expect(new Set(watchedFaults.map(({ fault }) => fault)).size).toBe(40);
    const sources = new Map(artifacts.map((row) => [row.source, row]));
    for (const fault of watchedFaults) {
      const artifact = sources.get(fault.log);
      if (artifact === undefined)
        throw new Error('Missing watched transcript: ' + basename(fault.log));
      expect(artifact.rssReceipt).toMatchObject({ exitCode: 1 });
      const text = read(artifact.artifact).toString('utf8');
      expect(text, fault.fault).toMatch(/^\(fail\) /m);
      expect(text, fault.fault).toMatch(/^ +[1-9]\d* fail$/m);
    }
    const captured = read('bun-report-real-sqlite-inspect-final-oct17.log.gz')
      .toString('utf8')
      .trimEnd()
      .split('\n');
    expect(captured).toHaveLength(2);
    expect(JSON.parse(captured[1])).toMatchObject({ exitCode: 0, sampledPeakBytes: 627871744 });
    const target = read('bun-report-real-sqlite-target-final-oct17.log.gz')
      .toString('utf8')
      .trimEnd()
      .split('\n');
    expect(JSON.parse(target[target.length - 1])).toMatchObject({
      exitCode: 1,
      sampledPeakBytes: 1309556736,
    });
    const report = read('real-sqlite-report.xml.gz');
    const replayed = replayArchivedObservation(
      report,
      read('real-sqlite-authority.json.gz'),
      captured[0],
      'ce1759a9c4c3edcb196bc0d367c78ab951945a8eed63267137c00f09c3c03e92',
    );
    expect(replayed.cases).toHaveLength(1431);
    expect(new Set(replayed.cases.map(({ file }) => file)).size).toBe(104);
    expect(replayed.cases.filter(({ status }) => status === 'passed')).toHaveLength(1427);
    expect(replayed.cases.filter(({ status }) => status === 'failed')).toHaveLength(4);
    expect(
      report
        .toString('utf8')
        .match(/<failure type="Error" message="EPERM: operation not permitted, write">/g),
    ).toHaveLength(4);
  }
}, 60_000);
