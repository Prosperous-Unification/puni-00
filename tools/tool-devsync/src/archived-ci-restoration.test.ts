import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

const root = resolve(import.meta.dir, '../../..');
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const change = 'openspec/changes/ci-remote-capacity';
const evidence = 'evidence/source-restoration-ci-20261030';
const manifestName = 'manifest.json';
const sha = /^[a-f0-9]{64}$/;
const count = 'number.integer >= 0';
const manifestShape = type({
  actualAuditSHA256: sha,
  entries: type({
    originalPath: 'string',
    carrier: /^\d{4}\.txt$/,
    originalMode: count,
    bytes: count,
    testedSHA256: sha,
  }).array(),
});
const actualShape = type({
  ownerJoin: { session: count, chunk: 'string', exit: '0' },
  counts: { pairs: count, phases: count, outputs: count },
  controlsRestored: count,
  artifacts: type({ path: 'string', mode: count, bytes: count, sha256: sha }).array(),
});
const packetShape = type({
  driverSHA256: sha,
  recipesSHA256: sha,
  runnerSHA256: sha,
  controls: type({ path: 'string', absolute: 'boolean', sha256: sha, mode: count }).array(),
});
const recipesShape = type({
  index: count,
  id: /^[a-z-]+$/,
  outcomeName: /\S/,
  testfile: /^[\w./-]+\.test\.ts$/,
  witnesses: type(/\S/).array().atLeastLength(1),
}).array();
const custodyShape = type({
  pid: 'number.integer > 0',
  exit: '0 | 1',
  signal: 'null',
  stdoutEOF: 'true',
  stderrEOF: 'true',
  stdoutSHA256: sha,
  stderrSHA256: sha,
});
const originalShape = custodyShape.and({ argv: 'string[]' });
const mutationIdentity = type({ source: /\S/, mode: count, device: count, inode: count });
const mutationShape = mutationIdentity.and({ originalSHA256: sha, mutantSHA256: sha });
const inverseShape = mutationIdentity.and({ restoredSHA256: sha });
const localShape = type({
  fault: { original: originalShape, wrapper: custodyShape },
  restored: { original: originalShape, wrapper: custodyShape },
});

function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

function json(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

test('archived CI source restoration accounts for all seven fault and restoration pairs', () => {
  const packets = [change, 'openspec/changes/archive/*-ci-remote-capacity'].flatMap((pattern) => [
    ...new Bun.Glob(pattern).scanSync({ cwd: root, onlyFiles: false }),
  ]);
  expect(packets).toHaveLength(1);
  for (const packet of packets) {
    const journal = readFileSync(join(root, packet, 'verify.md'), 'utf8');
    const links = new Set<string>();
    visit(fromMarkdown(journal), 'link', (link) => {
      links.add(link.url);
    });
    const folder = join(root, packet, evidence);
    const read = (name: string) => readFileSync(join(folder, name));
    const manifestBytes = read(manifestName);
    const manifest = manifestShape.assert(json(manifestBytes));
    expect(links.has(`${evidence}/${manifestName}`)).toBe(true);
    expect(links.has(`${evidence}/0092.txt`)).toBe(true);
    const entries = new Map(manifest.entries.map((entry) => [entry.originalPath, entry]));
    expect(entries.size).toBe(manifest.entries.length);
    expect(entries.size).toBe(165);
    const carriers = new Set(manifest.entries.map((entry) => entry.carrier));
    expect(carriers.size).toBe(111);
    expect(readdirSync(folder).sort()).toEqual([manifestName, ...carriers].sort());
    for (const entry of manifest.entries) {
      const bytes = read(entry.carrier);
      // Proof: appending a line to the archived stderr failed the byte binding.
      expect(bytes.length).toBe(entry.bytes);
      expect(digest(bytes)).toBe(entry.testedSHA256);
    }

    const originalFile = (path: string) => {
      const entry = entries.get(path);
      if (entry === undefined) throw new Error(`Missing archived CI receipt ${path}`);
      return read(entry.carrier);
    };
    const recordedSourceRoot = '/home/df/.codex/worktrees/f7f1/puni-00/';
    const proofRoot = '/tmp/puni-source-restoration-ci-20261030/proof-v1/';
    const archived = (name: string) => originalFile(proofRoot + name);
    const originalPacket = packetShape.assert(json(archived('packet.json')));
    expect(originalPacket.driverSHA256).toBe(digest(archived('driver.py')));
    expect(originalPacket.runnerSHA256).toBe(
      digest(originalFile('/tmp/puni-source-restoration-ci-20261030/run.py')),
    );
    const recipesBytes = archived('recipes.json');
    expect(originalPacket.recipesSHA256).toBe(digest(recipesBytes));
    const recipes = recipesShape.assert(json(recipesBytes));
    expect(recipes.map(({ id }) => id)).toEqual([
      'membership',
      'required-parent',
      'required-target',
      'rest-exclusion',
      'runtime-mapping',
      'matrix',
      'node-condition',
    ]);
    const audit = '/tmp/puni-source-restoration-ci-seven-independent-actual-audit-20261030.md';
    expect(manifest.actualAuditSHA256).toBe(digest(originalFile(audit)));
    const actual = actualShape.assert(json(archived('actual-manifest.json')));
    expect(actual.ownerJoin).toEqual({ session: 80561, chunk: '683a7f', exit: 0 });
    expect(actual.counts).toEqual({ pairs: 7, phases: 14, outputs: 105 });
    expect(actual.artifacts).toHaveLength(133);
    const actualByPath = new Map(actual.artifacts.map((artifact) => [artifact.path, artifact]));
    expect(actualByPath.size).toBe(actual.artifacts.length);
    for (const artifact of actual.artifacts) {
      const entry = entries.get(artifact.path);
      expect(entry?.testedSHA256).toBe(artifact.sha256);
      expect(entry?.bytes).toBe(artifact.bytes);
      expect(entry?.originalMode).toBe(artifact.mode);
    }
    expect(originalPacket.controls).toHaveLength(27);
    expect(actual.controlsRestored).toBe(originalPacket.controls.length);
    const expectedArtifacts = new Set([proofRoot + 'packet.json']);
    for (const control of originalPacket.controls) {
      const originalPath = control.absolute ? control.path : recordedSourceRoot + control.path;
      expectedArtifacts.add(originalPath);
      const entry = entries.get(originalPath);
      expect(entry?.testedSHA256).toBe(control.sha256);
      expect(entry?.originalMode).toBe(control.mode);
    }

    const pids = new Set<number>();
    for (const [position, recipe] of recipes.entries()) {
      expect(recipe.index).toBe(position);
      const prefix = `${String(position).padStart(2, '0')}-${recipe.id}`;
      for (const suffix of ['mutation', 'inverse', 'local']) {
        expectedArtifacts.add(`${proofRoot}${prefix}-${suffix}.json`);
      }
      const mutation = mutationShape.assert(json(archived(`${prefix}-mutation.json`)));
      const inverse = inverseShape.assert(json(archived(`${prefix}-inverse.json`)));
      const source = entries.get(recordedSourceRoot + mutation.source);
      expect(source?.testedSHA256).toBe(mutation.originalSHA256);
      expect(source?.originalMode).toBe(mutation.mode);
      expect(mutation.mutantSHA256).not.toBe(mutation.originalSHA256);
      // Proof: an altered restored mode failed even with updated carrier and manifest digests.
      expect(inverse).toEqual({
        source: mutation.source,
        mode: mutation.mode,
        device: mutation.device,
        inode: mutation.inode,
        restoredSHA256: mutation.originalSHA256,
      });

      const testSource = originalFile(recordedSourceRoot + recipe.testfile)
        .toString('utf8')
        .split('\n');
      const local = localShape.assert(json(archived(`${prefix}-local.json`)));
      for (const phase of ['fault', 'restored'] as const) {
        const stem = `${prefix}-${phase}`;
        for (const suffix of [
          'json',
          'wrapper.json',
          'stdout',
          'stderr',
          'driver.stdout',
          'driver.stderr',
        ]) {
          expectedArtifacts.add(`${proofRoot}${stem}.${suffix}`);
        }
        const original = originalShape.assert(json(archived(`${stem}.json`)));
        const wrapper = custodyShape.assert(json(archived(`${stem}.wrapper.json`)));
        expect(local[phase]).toEqual({ original, wrapper });
        expect(original.exit).toBe(phase === 'fault' ? 1 : 0);
        expect(wrapper.exit).toBe(original.exit);
        expect(original.argv).toEqual(local.restored.original.argv);
        expect(pids.has(original.pid)).toBe(false);
        pids.add(original.pid);
        expect(original.stdoutSHA256).toBe(digest(archived(`${stem}.stdout`)));
        const stderr = archived(`${stem}.stderr`);
        expect(original.stderrSHA256).toBe(digest(stderr));
        expect(wrapper.stdoutSHA256).toBe(digest(archived(`${stem}.driver.stdout`)));
        expect(wrapper.stderrSHA256).toBe(digest(archived(`${stem}.driver.stderr`)));
        const text = stderr.toString('utf8');
        const outcomes = [...text.matchAll(/^\((pass|fail)\) (.+) \[[\d.]+m?s\]$/gm)];
        // Proof: a rewritten passing case failed after its receipt digest chain was updated.
        expect(outcomes.map((match) => [match[1], match[2]])).toEqual([
          [phase === 'fault' ? 'fail' : 'pass', recipe.outcomeName],
        ]);
        const totals = [...text.matchAll(/^ +(\d+) (pass|fail)$/gm)];
        expect(totals.map((match) => [match[1], match[2]])).toEqual([
          [phase === 'fault' ? '0' : '1', 'pass'],
          [phase === 'fault' ? '1' : '0', 'fail'],
        ]);
        expect(text.split('\n')).toContain(`${recipe.testfile}:`);
        if (phase === 'fault') {
          for (const witness of recipe.witnesses) expect(text).toContain(witness);
          const frame = [...text.matchAll(/^(\d+) \| (.*)$/gm)];
          expect(frame.length).toBeGreaterThan(0);
          for (const [, line, excerpt] of frame) {
            // Proof: a changed source excerpt failed after its receipt digest chain was updated.
            expect(testSource[Number(line) - 1]).toBe(excerpt);
          }
        }
      }
    }

    expect(new Set(actualByPath.keys())).toEqual(expectedArtifacts);
    const originalManifest = execFileSync(
      'git',
      ['show', `${baseline}:${change}/${evidence}/${manifestName}`],
      { cwd: root },
    );
    // Proof: reformatting the manifest alone failed the original Git byte pin.
    expect(manifestBytes.equals(originalManifest)).toBe(true);
  }
});
