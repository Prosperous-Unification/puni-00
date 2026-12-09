import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type } from 'arktype';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';

import { archivedHeadings, missingHeadings } from './refactoring-spec-inventory';

test('the Test Axes overlay inventory regenerates the 28 original Git identities', () => {
  const repository = new URL('../../../', import.meta.url);
  const journal = 'openspec/changes/test-axes/verify.md';
  const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
  const original = execFileSync('git', ['cat-file', 'blob', `${revision}:${journal}`], {
    cwd: repository,
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
  });
  const start = '### Task 2.2a active operation inventory';
  const end = '### Task 2.2a bounded source reconciliation';
  const [, tail] = original.split(start);
  const [section] = tail.split(end);
  const oldRows = section
    .split('\n')
    .filter((line) => /^\| (?:missing predecessor|overlap \d+)/.test(line))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/^`|`$/g, '')),
    );
  expect(oldRows).toHaveLength(28);

  const command = 'experiments/instruction-audit/historical-test-axes-overlays.mjs';
  const operation = type({
    capability: 'string',
    title: 'string',
    kind: "'ADDED' | 'MODIFIED'",
    path: 'string',
    digest: /^[0-9a-f]{64}$/,
  });
  const shape = type({
    revision: /^[0-9a-f]{40}$/,
    sourceCounts: {
      files: 'number.integer',
      canonical: 'number.integer',
      operations: 'number.integer',
    },
    missingPredecessors: operation.and({ renameSources: 'string[]' }).array(),
    overlaps: operation.array().array(),
  });
  const inventory = shape.assert(
    JSON.parse(
      execFileSync(process.execPath, [command], {
        cwd: repository,
        encoding: 'utf8',
      }),
    ),
  );
  expect(inventory.revision).toBe('21c2cf8a0a6cd81b0ba646753c9df97ffb4d6fc4');
  expect(inventory.sourceCounts).toEqual({ files: 224, canonical: 89, operations: 834 });
  expect(inventory.missingPredecessors).toHaveLength(12);
  expect(inventory.overlaps).toHaveLength(8);
  for (const group of inventory.overlaps) expect(group).toHaveLength(2);
  const rowIdentity = ({ capability, title, kind, path, digest }: typeof operation.infer) =>
    JSON.stringify([capability, title, kind, path, digest]);
  const expected = new Map<string, string[]>();
  for (const [finding, capability, title, kind, path, digest] of oldRows) {
    const rows = expected.get(finding) ?? [];
    rows.push(JSON.stringify([capability, title, kind, path, digest]));
    expected.set(finding, rows);
  }
  const historicalMissing = expected.get('missing predecessor');
  if (historicalMissing === undefined) throw new Error('Historical predecessor rows are missing');
  // Proof: inventing a fragment digest or admitting mixed ADDED/MODIFIED into this list failed.
  expect(inventory.missingPredecessors.map(rowIdentity).sort()).toEqual(historicalMissing.sort());
  const groups = (input: string[][]) => input.map((group) => JSON.stringify(group.sort())).sort();
  // Proof: swapping the second operation between two groups preserved every row and failed here.
  expect(groups(inventory.overlaps.map((group) => group.map(rowIdentity)))).toEqual(
    groups([...expected].filter(([label]) => label.startsWith('overlap ')).map(([, rows]) => rows)),
  );
  // Proof: suppressing rename sources made the calendar rename disappear from the inventory.
  const renames = inventory.missingPredecessors.filter(({ renameSources }) => renameSources.length);
  expect(renames.map(({ title, renameSources }) => [title, renameSources])).toEqual([
    ['The calendar day is the SVG unit', ['The workday is the SVG unit']],
  ]);
  expect(
    inventory.overlaps.filter((group) => group.some(({ kind }) => kind === 'ADDED')),
  ).toHaveLength(6);
  const reports = [journal, 'openspec/changes/archive/????-??-??-test-axes/verify.md'].flatMap(
    (pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: fileURLToPath(repository) })],
  );
  expect(reports).toHaveLength(1);
  const current = readFileSync(new URL(reports[0], repository), 'utf8')
    .split(start)[1]
    .split(end)[0];
  const fences = fromMarkdown(current).children.flatMap((node) =>
    node.type === 'code' && node.lang === 'sh' ? [node.value] : [],
  );
  expect(fences).toEqual([`bun ${command}`]);
  expect(current).not.toContain('Fragment SHA-256');
});

test('later Test Axes checkpoints regenerate the original source and fragment digests', () => {
  const repository = new URL('../../../', import.meta.url);
  const journal = 'openspec/changes/test-axes/verify.md';
  const original = execFileSync(
    'git',
    ['cat-file', 'blob', `646f8bdd175eeb6d70ae7931bf122c8c55404ec1:${journal}`],
    { cwd: repository, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 },
  );
  const sha = /^[0-9a-f]{64}$/;
  const source = type({ path: 'string', digest: sha });
  const operation = type({
    capability: 'string',
    title: 'string',
    kind: "'ADDED' | 'MODIFIED'",
    path: 'string',
    sourceDigest: sha,
    digest: sha,
  });
  const parse = type({
    revision: /^[0-9a-f]{40}$/,
    candidate: sha,
    observationDigest: sha,
    // Proof: setting certifies to true failed the historical replay schema.
    certifies: 'false',
    sourceCounts: { files: 'number', canonical: 'number', operations: 'number' },
    overlaps: operation.array().array(),
    nameSources: source.array(),
    nameOperations: operation.and({ scenarioCount: 'number' }).array(),
  });
  const command = 'experiments/instruction-audit/historical-test-axes-overlays.mjs';
  const run = (flag: string) =>
    parse.assert(
      JSON.parse(
        execFileSync(process.execPath, [command, flag], {
          cwd: repository,
          encoding: 'utf8',
        }),
      ),
    );
  const cells = (line: string) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim().replace(/^`|`$/g, ''));
  const identities = (rows: string[][]) => rows.map((row) => JSON.stringify(row)).sort();

  const name = run('--name-review');
  expect(name.revision).toBe('6043639bc832fa7e68ad8fddbcf724c033d30cc8');
  expect(name.candidate).toBe('ff923deb521d4086a1eeb8400f5fb7bbb9640269b61876ee0f4988a2ce6abe08');
  expect(name.observationDigest).toBe(
    'b533a9a276fc9cca9b6e2fe05f0ce81a813d18cfc732895df92d674f53177555',
  );
  expect(name.sourceCounts).toEqual({ files: 277, canonical: 96, operations: 1018 });
  expect(name.overlaps).toHaveLength(7);
  const nameSection = original
    .split('### Exact active sources and ownership')[1]
    .split('### Recorded semantic decision')[0];
  const sourceRows = nameSection
    .split('\n')
    .filter((line) => line.startsWith('| ['))
    .map(cells);
  expect(sourceRows).toHaveLength(2);
  const nameRows = nameSection
    .split('\n')
    .filter((line) => line.startsWith('| `openspec/'))
    .map(cells);
  expect(nameRows).toHaveLength(3);
  expect(identities(name.nameSources.map(({ path, digest }) => [path, digest]))).toEqual(
    identities(
      sourceRows.map(([link, digest]) => [
        posix.join('openspec/changes/test-axes', link.slice(link.indexOf('](') + 2, -1)),
        digest,
      ]),
    ),
  );
  const nameScenarios = new Map(
    name.nameOperations.map(({ path, kind, title, digest, scenarioCount }) => [
      JSON.stringify([path, kind, title, digest]),
      scenarioCount,
    ]),
  );
  for (const row of identities(nameRows)) expect(nameScenarios.get(row)).toBe(6);

  const main = run('--main-checkpoint');
  expect(main.revision).toBe('b773e5f64d9b8eeb1bffcd9ceda099425f14297a');
  expect(main.candidate).toBe('2db40542285713e41c42296c8a20afbd033ca42b3e1ab5298268bbb6f4e63267');
  expect(main.observationDigest).toBe(
    '43f35f8fe5136ac1913f16d9c0169e8f44692810fd095bb24bf66f78c6a5a7e7',
  );
  expect(main.sourceCounts).toEqual({ files: 289, canonical: 96, operations: 1089 });
  // Proof: dropping the last two overlap groups failed this count.
  expect(main.overlaps).toHaveLength(9);
  expect(main.nameSources).toEqual([]);
  expect(main.nameOperations).toEqual([]);
  const mainSection = original
    .split('## WBS 080.39 — current-main source inventory checkpoint')[1]
    .split('## Task 4.1b.8')[0];
  const mainRows = mainSection
    .split('\n')
    .filter((line) => /^\| (?:wbs-|scheduler-optimization)/.test(line))
    .map(cells);
  expect(mainRows).toHaveLength(18);
  const groups = new Map<string, string[][]>();
  for (const row of mainRows) {
    const key = JSON.stringify(row.slice(0, 2));
    const members = groups.get(key) ?? [];
    members.push(row);
    groups.set(key, members);
  }
  // Proof: replacing whole-source digests with zeros failed without changing fragment digests.
  expect(
    main.overlaps
      .map((group) =>
        JSON.stringify(
          identities(
            group.map(({ capability, title, kind, path, sourceDigest, digest }) => [
              capability,
              title,
              kind,
              path,
              sourceDigest,
              digest,
            ]),
          ),
        ),
      )
      .sort(),
  ).toEqual([...groups.values()].map((group) => JSON.stringify(identities(group))).sort());
});

test('the nine archived changes reproduce the original 89 ownership records', () => {
  const records = archivedHeadings();
  expect(records).toHaveLength(89);
  expect(
    createHash('sha256')
      .update(records.map((parts) => parts.join('\t')).join('\n') + '\n')
      .digest('hex'),
  ).toBe('4f11cbb0bce354542907bf70e8057f2b8ab4f58d59b8ddab8bb917b79c8b36bd');
});

test('a moved scenario or a fenced copy cannot stand in for the original parent', () => {
  const expected = [
    ['change', 'authentication', 'First', ''],
    ['change', 'authentication', 'First', 'Same title'],
  ] as const;
  const header = '## Requirements\n\n### Requirement: First\n\n';
  const scenario = '#### Scenario: Same title';
  expect(missingHeadings(expected, () => header + scenario)).toEqual([]);
  expect(missingHeadings(expected, () => header + '### Requirement: Other\n\n' + scenario)).toEqual(
    [expected[1]],
  );
  expect(missingHeadings(expected, () => header + '```md\n' + scenario + '\n```')).toEqual([
    expected[1],
  ]);
});

test('dated refactoring entries link each original heading to its exact source lines', () => {
  const name = 'docs/2026-09-02-refactoring-plan.md';
  const revision = '153c830a6ed13794836404f2a3eda914a2ec796a';
  const target =
    'https://github.com/Prosperous-Unification/puni-00/blob/' + revision + '/' + name + '?plain=1';
  const markdown = readFileSync(new URL('../../../' + name, import.meta.url), 'utf8');
  const headings = fromMarkdown(markdown).children.filter((node) => node.type === 'heading');
  const first = headings.findIndex((node) => toString(node).startsWith('6 · Verify'));
  const following = headings.findIndex((node) =>
    toString(node).startsWith('67 · Review follow-up'),
  );
  expect(first).toBeGreaterThanOrEqual(0);
  expect(following - first).toBe(75);
  const references = headings.slice(first, following).map((heading) => {
    const [link] = heading.children;
    if (heading.children.length !== 1 || link.type !== 'link')
      throw new Error('Missing journal link at ' + toString(heading));
    const { hash } = new URL(link.url);
    expect(link.url).toBe(target + hash);
    const lines = /^#L(\d+)-L(\d+)$/.exec(hash);
    if (!lines) throw new Error('Invalid journal line range at ' + link.url);
    return [heading.depth, toString(heading), Number(lines[1]), Number(lines[2])];
  });
  // Proof: the old inventory tests passed a shifted line range, wrong revision, fenced heading and
  // duplicate entry. Each fault failed this check against the original Git headings and line positions.
  expect(createHash('sha256').update(JSON.stringify(references)).digest('hex')).toBe(
    '4c63c28e18321c379b1bbbea639f82f44a3db726c33cea9600bd0797ca149dfc',
  );
});
