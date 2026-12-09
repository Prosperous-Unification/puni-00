import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import ts from 'typescript';
import { visit } from 'unist-util-visit';

const root = resolve(import.meta.dir, '../../..');
const change = 'openspec/changes/cross-project-dependencies';
const archive = 'evidence/task-6-fast-proofs';
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const foundation = '3a58f3d730031993b9d0cb15d97780362c266a9a';
const correction = '734d5191d1cee4353227dba1da6d926fe72b9bb5';
const manifestNames = [
  'puni-connected-fast-calendar-manifest.json',
  'puni-connected-fast-calendar-round1-manifest.json',
];
const rosterNames = [
  'puni-connected-fast-mutations.json',
  'puni-connected-fast-review-mutations.json',
];
const mutationRoster = type({
  fault: /^[a-z][a-z-]+$/,
  exit: '1',
  failures: type(/^\(fail\) .+ \[[\d.]+m?s\]$/)
    .array()
    .atLeastLength(1),
}).array();
const digestMap = type({ '[string]': /^[a-f0-9]{64}$/ });
const originalPatch = '/tmp/puni-connected-fast-live-wrapper.patch';
const slicesPath = 'libs/wbs/application/core/src/service/schedule-slices.ts';

const gitBlob = (revision: string, path: string) =>
  execFileSync('git', ['cat-file', 'blob', `${revision}:${path}`], { cwd: root });
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function printedSlices(bytes: Buffer) {
  const file = ts.createSourceFile(
    slicesPath,
    bytes.toString('utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = file.statements.find(
    (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'slicesOf',
  );
  if (declaration === undefined) throw new Error('Missing scheduler slice function');
  return ts
    .createPrinter({ removeComments: true })
    .printNode(ts.EmitHint.Unspecified, declaration, file);
}

test('the connected Fast proof rounds preserve named failures, test summaries and source manifests', () => {
  const packets = [change, 'openspec/changes/archive/*-cross-project-dependencies'].flatMap(
    (pattern) => [...new Bun.Glob(`${pattern}/evidence/task-6-fast.md`).scanSync({ cwd: root })],
  );
  expect(packets).toHaveLength(1);
  const historicalReports = ['task-6-fast.md', 'task-6-fast-round1.md'];
  for (const report of packets) {
    const folder = join(root, dirname(report), 'task-6-fast-proofs');
    const checkOriginal = new Set<string>();
    const read = (name: string) => {
      checkOriginal.add(name);
      return readFileSync(join(folder, name), 'utf8');
    };
    for (const [index, name] of manifestNames.entries()) {
      const manifest = digestMap.assert(JSON.parse(read(name)));
      const pins = Object.entries(manifest);
      expect(pins).toHaveLength(index === 0 ? 7 : 10);
      expect(pins.filter(([path]) => path.startsWith('/')).map(([path]) => path)).toEqual(
        index === 0 ? [originalPatch] : [],
      );
      for (const [path, digest] of pins) {
        if (path === originalPatch) continue; // The retained manifest records a hash for the unavailable patch.
        // Proof: replacing a source digest with zeroes failed against the committed file.
        expect(hash(gitBlob(index === 0 ? foundation : correction, path)), path).toBe(digest);
      }
      const links = new Set<string>();
      const document = readFileSync(join(root, dirname(report), historicalReports[index]), 'utf8');
      visit(fromMarkdown(document), 'link', (link) => {
        links.add(link.url);
      });
      expect(links.has(`task-6-fast-proofs/${name}`)).toBe(true);
      if (index === 0) {
        for (const roster of rosterNames)
          expect(links.has(`task-6-fast-proofs/${roster}`)).toBe(true);
      }
    }

    const baseCases = mutationRoster.assert(JSON.parse(read(rosterNames[0])));
    const reviewCases = mutationRoster.assert(JSON.parse(read(rosterNames[1])));
    expect(baseCases).toHaveLength(21);
    expect(new Set(baseCases.map(({ fault }) => fault)).size).toBe(21);
    expect(reviewCases.map(({ fault }) => fault)).toEqual(baseCases.map(({ fault }) => fault));
    for (const { prefix, rows } of [
      { prefix: 'connected-fast-proof-', rows: baseCases },
      { prefix: 'connected-fast-review-proof-', rows: reviewCases },
    ]) {
      let outcomes = 0;
      for (const row of rows) {
        const stdout = read(prefix + row.fault + '.log');
        const recap = /^(\d+) tests? failed:$/m.exec(stdout);
        if (recap === null) throw new Error(`Missing failure recap for ${row.fault}`);
        const failures = (text: string) =>
          text.split('\n').filter((line) => line.startsWith('(fail) '));
        const observed = failures(stdout.slice(0, recap.index));
        // Proof: removing the only observed failure still failed with its recap intact.
        expect(observed.length).toBeGreaterThan(0);
        expect(observed).toHaveLength(Number(recap[1]));
        expect(failures(stdout.slice(recap.index))).toEqual(observed);
        expect([...observed, ...observed]).toEqual(row.failures);
        expect(stdout.match(/^ +\d+ fail$/gm)).toEqual([` ${String(observed.length)} fail`]);
        expect(stdout.match(/^\S.*\.test\.ts:$/gm)).toEqual([
          'libs/wbs/application/core/src/service/connected-plan.test.ts:',
        ]);
        outcomes += observed.length;
      }
      expect(outcomes).toBe(28);
    }

    for (const [name, passed, assertions, files] of [
      ['connected-fast-focused.log', '45', '118', '2'],
      ['connected-fast-core.log', '1195', '4307', '107'],
      ['connected-fast-domain.log', '151', '15510', '10'],
      ['connected-fast-calendar-regressions.log', '134', '2874', '8'],
      ['puni-connected-fast-calendar-round1-live-saved.log', '220', '1093', '6'],
      ['puni-connected-fast-calendar-round1-equivalence.log', '1', '192', '1'],
    ]) {
      const text = stripVTControlCharacters(read(name));
      expect(
        [...text.matchAll(/^ +(\d+) (?:pass|fail|expect\(\) calls)$/gm)].map((m) => m[1]),
        name,
      ).toEqual([passed, '0', assertions]);
      expect(
        [...text.matchAll(/^Ran (\d+) tests? across (\d+) files?\./gm)].map((m) => m.slice(1)),
        name,
      ).toEqual([[passed, files]]);
    }
    const focused = read('connected-fast-focused.log');
    const suites = [...focused.matchAll(/^\S.*\.test\.ts:$/gm)];
    expect(
      suites.map(
        (suite, index) =>
          Array.from(focused.slice(suite.index, suites[index + 1]?.index).matchAll(/^\(pass\) /gm))
            .length,
      ),
    ).toEqual([27, 18]);
    expect(read('connected-fast-core.log')).toContain(
      'Successfully ran target test for project wbs-core',
    );
    expect(read('connected-fast-nx-typecheck-final.log')).toContain('0/2 hit (0%)');
    expect(read('puni-connected-fast-calendar-round1-types.log')).toContain(
      'Skipped (--skip-nx-cache)',
    );
    expect(read('puni-connected-fast-calendar-round1-slices-proof.log')).toContain(
      'Unchanged slicesOf function syntax confirmed',
    );
    // Proof: a reviewer log paired with updated roster entries still failed the archive pin.
    for (const name of checkOriginal) {
      expect(
        readFileSync(join(folder, name)).equals(gitBlob(baseline, `${change}/${archive}/${name}`)),
        name,
      ).toBe(true);
    }
  }
});

test('schedule slice extraction preserved the function and keeps runtime dependencies in the domain', () => {
  const prior = gitBlob(
    foundation,
    'libs/wbs/application/core/src/module/work-item/work-item.resource.ts',
  );
  expect(printedSlices(gitBlob(correction, slicesPath))).toBe(printedSlices(prior));

  const { outputText } = ts.transpileModule(readFileSync(join(root, slicesPath), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  });
  const dependencies = ts.preProcessFile(outputText, true, true).importedFiles;
  // Proof: an emitted side-effect import of the WorkItem port failed this dependency check.
  expect(dependencies.map(({ fileName }) => fileName)).toEqual(['@wbs/domain']);
});
