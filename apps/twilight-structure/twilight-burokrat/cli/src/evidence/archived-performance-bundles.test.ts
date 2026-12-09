import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  decodePerformanceCases,
  decodePerformanceEvidence,
  decodePlaywrightReport,
  digestPerformanceDeclaration,
} from '@shared/test-evidence';
import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { SaxesParser } from 'saxes';
import { visit } from 'unist-util-visit';

import { readCandidate } from '../inventory/read-candidate';
import { hashBytes, hashCanonical } from './content-manifest';
import { evaluatePerformanceRun } from './performance';

const root = resolve(import.meta.dir, '../../../../../..');
const archivePin = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const originalEvidence = 'openspec/changes/test-axes/evidence';
const fullmount = 'performance-fullmount-fault';
const baseline = 'performance-viewport-baseline';
const runs = [
  { folder: fullmount, cells: 1500, passed: false },
  { folder: baseline, cells: 1230, passed: false },
  { folder: 'performance-viewport-paired', cells: 1260, passed: false },
  { folder: 'performance-viewport-diagnostic', cells: 1260, passed: false },
  { folder: 'performance-viewport-asymmetric-1', cells: 915, passed: true },
  { folder: 'performance-viewport-asymmetric-2', cells: 915, passed: true },
];

const sha256 = /^[a-f0-9]{64}$/;
const binding = type({ path: 'string', digest: sha256 }).onUndeclaredKey('reject');
const manifestShape = type({
  schemaVersion: '1',
  certifies: 'false',
  invocationId: /^[a-f0-9-]{36}$/,
  revision: /^[a-f0-9]{40}$/,
  candidate: sha256,
  policyDigest: sha256,
  declarationDigest: sha256,
  configDigest: sha256,
  selection: 'object',
  collected: type({ caseId: 'string', fixture: 'string', titlePath: 'string[]' }).array(),
  discovery: binding,
  run: binding,
  evidence: binding,
  report: binding,
}).onUndeclaredKey('reject');
const historicalPolicy = type({
  performance: {
    acceptedDeclarationSchema: '1',
    declarationPath: 'string',
    config: 'string',
    configDigest: sha256,
    project: 'string',
    runnerVersion: 'string',
    reviewedCases: type({ caseId: 'string', caseDigest: sha256 }).array(),
  },
});
const reportConfig = type({ config: { configFile: 'string' } });

function committed(revision: string, path: string) {
  return execFileSync('git', ['show', `${revision}:${path}`], { cwd: root });
}

function json(bytes: Uint8Array) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

test('archived viewport bundles reproduce the four failures and two passing observations', () => {
  const journals = [
    'openspec/changes/test-axes/verify.md',
    'openspec/changes/archive/*-test-axes/verify.md',
  ].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: root })]);
  expect(journals).toHaveLength(1);
  for (const journal of journals) {
    const journalPath = join(root, journal);
    const links = new Set<string>();
    visit(fromMarkdown(readFileSync(journalPath, 'utf8')), 'link', (link) => {
      links.add(link.url);
    });
    const directory = join(dirname(journalPath), 'evidence');
    const read = (folder: string, name: string) => readFileSync(join(directory, folder, name));
    const policyBytes = read(fullmount, 'policy.json');
    expect(
      policyBytes.equals(committed(archivePin, `${originalEvidence}/${fullmount}/policy.json`)),
    ).toBe(true);
    const policy = historicalPolicy.assert(json(policyBytes));
    const policyDigest = hashBytes(policyBytes);
    const baselineManifest = manifestShape.assert(json(read(baseline, 'manifest.json')));
    const invocationIds = new Set<string>();
    const passingDiscoveries = new Set<string>();
    const passingExecutions = new Set<string>();

    for (const { folder, cells, passed } of runs) {
      expect(links.has(`evidence/${folder}/manifest.json`)).toBe(true);
      const manifestBytes = read(folder, 'manifest.json');
      const manifest = manifestShape.assert(json(manifestBytes));
      const artifact = (field: 'discovery' | 'run' | 'evidence' | 'report', name: string) => {
        const bytes = read(folder, name);
        expect(manifest[field]).toEqual({ path: name, digest: hashBytes(bytes) });
        return bytes;
      };
      const evidence = decodePerformanceEvidence(json(artifact('evidence', 'evidence.json')));
      expect(evidence.candidate).toBe(manifest.candidate);
      expect(manifest.selection).toEqual(evidence.selection);
      expect(evidence.policyDigest).toBe(policyDigest);
      expect(manifest.policyDigest).toBe(policyDigest);

      // The disposable full-mount commit is unavailable. Its declaration and config match
      // the byte identities of the baseline, which supplies those two inputs for replay.
      const revision = folder === fullmount ? baselineManifest.revision : manifest.revision;
      const declaration = decodePerformanceCases(
        json(committed(revision, evidence.selection.declarationPath)),
      );
      const configDigest = hashBytes(committed(revision, declaration.config));
      expect(manifest.configDigest).toBe(configDigest);
      expect(evidence.selection.configDigest).toBe(configDigest);
      expect(evidence.declarationDigest).toBe(digestPerformanceDeclaration(declaration));
      expect(manifest.declarationDigest).toBe(evidence.declarationDigest);
      if (folder !== fullmount) {
        const { selection, entries, untracked } = readCandidate(root, {
          kind: 'committed',
          revision,
        });
        expect(manifest.candidate).toBe(hashCanonical({ selection, entries, untracked }));
      }

      const discovery = json(artifact('discovery', 'discovery.json'));
      const execution = json(artifact('run', 'run.json'));
      const { configFile } = reportConfig.assert(discovery).config;
      expect(configFile.endsWith(`/${declaration.config}`)).toBe(true);
      expect(reportConfig.assert(execution).config.configFile).toBe(configFile);
      const checkout = configFile.slice(0, -declaration.config.length - 1);
      const listed = decodePlaywrightReport(discovery, checkout, declaration, 'list', 0);
      const executed = decodePlaywrightReport(
        execution,
        checkout,
        declaration,
        'run',
        evidence.run.exitCode,
      );
      expect(listed.version).toBe(evidence.selection.runnerVersion);
      expect(executed.version).toBe(listed.version);
      expect(
        listed.cases.map(({ caseId, fixture, titlePath }) => ({ caseId, fixture, titlePath })),
      ).toEqual(manifest.collected);
      expect(executed.execution).toEqual(evidence.run);

      const verdict = evaluatePerformanceRun(
        declaration,
        executed.execution,
        { policy, policyDigest },
        evidence.selection,
      );
      // Proof: bypassing the production threshold classified the archived 1,500-cell run as passing.
      expect(verdict.cases).toEqual([
        {
          caseId: 'wbs-folded-mounted-cells',
          fixture: 'apps/wbs/fe-01/e2e-performance/mounted-cells.perf.spec.ts',
          observed: cells,
          threshold: 1200,
          passed,
          status: 'passed',
        },
      ]);

      const parser = new SaxesParser();
      const suites: Record<string, string>[] = [];
      parser.on('opentag', (tag) => {
        if (tag.name === 'testsuite') suites.push(tag.attributes);
      });
      parser.write(artifact('report', 'report.xml').toString('utf8')).close();
      expect(suites).toEqual([
        {
          name: 'wbs-fe-01.performance',
          tests: '1',
          failures: passed ? '0' : '1',
          errors: '0',
          skipped: '0',
        },
      ]);
      if (passed) {
        expect(existsSync(join(directory, folder, 'failure.json'))).toBe(false);
        passingDiscoveries.add(manifest.discovery.digest);
        passingExecutions.add(manifest.run.digest);
      } else {
        const failure = read(folder, 'failure.json');
        expect(
          failure.equals(committed(archivePin, `${originalEvidence}/${folder}/failure.json`)),
        ).toBe(true);
        expect(json(failure)).toEqual({
          schemaVersion: 1,
          invocationId: manifest.invocationId,
          message: 'Error: Performance threshold failure: wbs-folded-mounted-cells',
          executionFailure: 'Error: Performance threshold failure: wbs-folded-mounted-cells',
          cleanupFailures: [],
        });
      }
      // Proof: substituting both later reports and updating their digests failed this pin.
      expect(
        manifestBytes.equals(committed(archivePin, `${originalEvidence}/${folder}/manifest.json`)),
      ).toBe(true);
      invocationIds.add(manifest.invocationId);
    }
    expect(invocationIds.size).toBe(runs.length);
    expect(passingDiscoveries.size).toBe(2);
    expect(passingExecutions.size).toBe(2);
  }
});
