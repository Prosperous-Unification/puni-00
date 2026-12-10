import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { type } from 'arktype';
import { expect, test } from 'bun:test';

const repo = join(import.meta.dir, '../../..');
const manualPlan = 'docs/wbs/testing/2026-08-11-manual-ui-testing-plan.md';
const manualRevision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';

test('the published browser plan preserves its case order and generates its dated workday reference', () => {
  const original = execFileSync('git', ['show', manualRevision + ':' + manualPlan], {
    cwd: repo,
    encoding: 'utf8',
  });
  const published = readFileSync(join(repo, manualPlan), 'utf8');
  const cases = (markdown: string) =>
    Array.from(markdown.matchAll(/^## ([A-D]\d+) — ([^\n]+)$/gm), ([, id, title]) => [id, title]);
  expect(cases(original)).toHaveLength(49);
  expect(cases(published)).toEqual(cases(original));
  const table = original.slice(
    original.indexOf('### Workday ↔ date reference'),
    original.indexOf('### The two calendar rules'),
  );
  const dates = [...table.matchAll(/\|\s*(\d+)\s*\|\s*(\w{3}) (\d{4}-\d{2}-\d{2})/g)]
    .map(([, offset, weekday, date]) => ({ offset: Number(offset), weekday, date }))
    .sort((a, b) => a.offset - b.offset);
  expect(dates).toHaveLength(26);
  const argv = ['experiments/instruction-audit/manual-layout.mjs', '--calendar'];
  expect(published.includes('\n```sh\nbun ' + argv.join(' ') + '\n```\n')).toBe(true);
  const printed = execFileSync(process.execPath, argv, { cwd: repo, encoding: 'utf8' });
  // Proof: omitting the final date made the documented command's output fail the comparison.
  expect(printed.trimEnd().split('\n')).toEqual([
    '| Workday | Date |',
    '| ---: | --- |',
    ...dates.map(({ offset, weekday, date }) => `| ${String(offset)} | ${weekday} ${date} |`),
  ]);
});

test('the published calculator retains the original inline program', () => {
  const path = 'docs/twilight-structure/research/unit-economics/factory-unit-economics.html';
  const html = readFileSync(join(repo, path), 'utf8');
  const openingTags = html.match(/<script\b[^>]*>/gi);
  const script = /^<script>\n([\s\S]+?)^<\/script>$/m.exec(html)?.[1];
  expect(openingTags).toEqual(['<script>']);
  if (!script) throw new Error('Missing inline calculator program');
  // Proof: changing the Model tokens label passed the former whitespace-stripped digest.
  expect(createHash('sha256').update(script).digest('hex')).toBe(
    'e39fbc50d84c81d500cef816c023d1c03b09d43a46f97901c2781db6356e435f',
  );
});

const changes = join(import.meta.dir, '../../../openspec/changes');
const candidates = [
  '74ce3c8bf3a0070b7af73198d75cdcebae385f14',
  'a61ce440dcbe0880559bc6d97e584e055cf7e23d',
  'a478c109d13233ffb61df874adf90c23fc583e75',
];
const scopes = {
  '090': ['apps/wbs/be-01/', 'apps/wbs/gw-01/', 'apps/wbs/mcp-01/', 'libs/wbs/', 'libs/shared/'],
  '100': ['apps/wbs/fe-01/', 'libs/wbs/domain/', 'libs/shared/'],
};
const finding = type({ ruleId: 'string', path: 'string', message: 'string', effect: "'debt'" });
const refusal = type({ ruleId: 'string', reason: 'string' });
const verdict = type({
  candidate: 'string',
  ruleIds: 'string[]',
  allowed: 'boolean',
  certifies: 'false',
  findings: finding.array(),
  unevaluated: refusal.array(),
});
const command = type({ argv: 'string[]', environment: 'object', exitCode: 'number' });
const inventory = type({
  ruleInventory: 'unknown[]',
  counts: 'object',
  unimplementedObligations: type({
    obligationId: 'string',
    status: "'unimplemented-obligation'",
    reason: 'string',
  }).array(),
});

function countKinds(kinds: string[]) {
  const counts: Record<string, number> = {};
  for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}

for (const sha of candidates) {
  test(`recorded WBS survey ${sha.slice(0, 8)} preserves global refusals and exact scoped findings`, () => {
    const captures = new Bun.Glob(
      '**/*wbs-burokrat-evaluation/evidence/candidate-' + sha.slice(0, 8) + '/full.stdout.txt',
    );
    const files = [...captures.scanSync({ cwd: changes, absolute: true })];
    expect(files).toHaveLength(1);
    const dir = dirname(files[0]);
    const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'));
    const full = verdict.assert(read('full.stdout.txt'));
    const policySha256 = createHash('sha256')
      .update(readFileSync(join(dir, 'diagnostic-policy.json.txt')))
      .digest('hex');
    const identity = { candidateSha: sha, candidateDigest: full.candidate, policySha256 };
    expect(read('identity.json')).toMatchObject({
      candidateSha: sha,
      toolSha: sha,
      sha256: { diagnosticPolicy: policySha256 },
    });
    expect(full.allowed).toBe(false);
    expect(full.ruleIds).toHaveLength(14);
    expect(full.unevaluated).toHaveLength(10);
    expect(full.findings).toHaveLength(42);
    const fullCommand = command.assert(read('full.command.json'));
    expect(fullCommand.argv.at(-2)).toBe(sha);
    expect(fullCommand.exitCode).toBe(1);
    for (const rule of [
      'F7',
      'INV-CLASSIFY',
      'MOD-DIRECT-ENTRIES',
      'MOD-INDEX',
      'MOD-LAYOUT',
      'PERF-THRESHOLD',
      'REL-EXTRACT',
      'SPEC-SCENARIOS',
    ]) {
      const invocation = command.assert(read(`rule-${rule}.command.json`));
      expect(invocation.argv).toEqual([...fullCommand.argv, '--rule', rule]);
      expect(invocation.environment).toEqual(fullCommand.environment);
      const selected = verdict.assert(read(`rule-${rule}.stdout.txt`));
      const findings = full.findings.filter((row) => row.ruleId === rule);
      const unevaluated = full.unevaluated.filter((row) => row.ruleId === rule);
      expect(selected.ruleIds).toEqual([rule]);
      expect(selected.candidate).toBe(full.candidate);
      expect(selected.findings).toEqual(findings);
      expect(selected.unevaluated).toEqual(unevaluated);
      expect(selected.allowed).toBe(unevaluated.length === 0);
      expect(invocation.exitCode).toBe(selected.allowed ? 0 : 1);
    }
    const ruleInventory = full.ruleIds.map((ruleId) => {
      const findings = full.findings.filter((row) => row.ruleId === ruleId);
      const refused = full.unevaluated.find((row) => row.ruleId === ruleId);
      return {
        ruleId,
        status: refused ? 'unevaluated' : findings.length ? 'evaluated-debt' : 'evaluated-clean',
        prerequisiteStatus: refused ? 'refused' : 'evaluated',
        reason: refused?.reason ?? null,
        refusalEffectCount: 0,
        findings,
      };
    });
    const survey = read('inventory.json');
    const {
      counts,
      ruleInventory: reportedRules,
      unimplementedObligations,
    } = inventory.assert(survey);
    expect(survey).toMatchObject({ ...identity, allowed: false, certifies: false });
    expect(counts).toEqual(countKinds(ruleInventory.map((row) => row.status)));
    expect(reportedRules).toEqual(ruleInventory);
    const globalRuleInventory = ruleInventory.map(({ findings: _findings, ...reading }) => reading);
    for (const [wbs, prefixes] of Object.entries(scopes)) {
      const projectedFindings = full.findings.filter((row) =>
        prefixes.some((prefix) => row.path.startsWith(prefix)),
      );
      const projection = type({
        projectedFindings: 'unknown[]',
        projectedFindingCounts: 'object',
        globalUnevaluated: 'unknown[]',
        globalRuleInventory: 'unknown[]',
        unimplementedObligations: 'unknown[]',
        prefixes: 'string[]',
      }).assert(read(`wbs-${wbs}.json`));
      expect(projection).toMatchObject({
        ...identity,
        wbs,
        allowed: false,
        certifies: false,
        independentScopedVerdict: false,
      });
      // Proof: allowing a denied projection or dropping, duplicating or importing a finding failed this survey.
      expect(projection.prefixes).toEqual(prefixes);
      expect(projection.globalRuleInventory).toEqual(globalRuleInventory);
      expect(projection.globalUnevaluated).toEqual(full.unevaluated);
      expect(projection.unimplementedObligations).toEqual(unimplementedObligations);
      expect(projection.projectedFindings).toEqual(projectedFindings);
      expect(projection.projectedFindingCounts).toEqual(
        countKinds(projectedFindings.map((row) => row.ruleId)),
      );
    }
  });
}

const extractions = [
  [
    'plan-export-size',
    'hosted-full-survey',
    'full-base.json.txt',
    'full-final.json.txt',
    null,
    'plan-export.ts',
    14,
  ],
  [
    'column-resize-size',
    'hosted-recovery',
    'f7-base.json',
    'f7-candidate.json',
    'f7-fault.json',
    'use-plan-layout.tsx',
    1,
  ],
  [
    'estimate-presentation',
    'recovery-2026-10-19',
    'installed-base.stdout.txt',
    'installed-candidate.stdout.txt',
    'installed-fault.stdout.txt',
    'plan-columns/estimates.tsx',
    1,
  ],
  [
    'reference-set-presentation',
    'recovery-2026-10-19',
    'installed-base-external.stdout.txt',
    'installed-candidate.stdout.txt',
    'installed-fault.stdout.txt',
    'reference-set-field.tsx',
    1,
  ],
] as const;

for (const [change, folder, before, after, restored, name, ruleCount] of extractions) {
  test(`the recorded ${change} comparison removes exactly its selected finding`, () => {
    const matches = [
      ...new Bun.Glob(`**/*wbs-${change}-boundary/evidence/${folder}/${before}`).scanSync({
        cwd: changes,
        absolute: true,
      }),
    ];
    expect(matches).toHaveLength(1);
    const read = (file: string) => {
      const observed = verdict.assert(
        JSON.parse(readFileSync(join(dirname(matches[0]), file), 'utf8')),
      );
      const originalPath = `openspec/changes/wbs-${change}-boundary/evidence/${folder}/${file}`;
      const archived = execFileSync(
        'git',
        ['cat-file', 'blob', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + originalPath],
        { cwd: changes, encoding: 'utf8' },
      );
      const identity = type({ candidate: 'string', allowed: 'boolean' }).assert(
        JSON.parse(archived),
      );
      expect(observed.candidate).toBe(identity.candidate);
      expect(observed.allowed).toBe(identity.allowed);
      return observed;
    };
    const base = read(before);
    const final = read(after);
    expect(base.ruleIds).toHaveLength(ruleCount);
    expect(base.ruleIds).toContain('F7');
    expect(final.ruleIds).toEqual(base.ruleIds);
    expect(final.candidate).not.toBe(base.candidate);
    const selected = base.findings.filter(
      (finding) =>
        finding.ruleId === 'F7' && finding.path === 'apps/wbs/fe-01/src/components/wbs/' + name,
    );
    expect(selected).toHaveLength(1);
    // Proof: dropping an unrelated finding, changing unevaluated rules, or substituting the clean run for the restored file failed this comparison.
    expect(final.findings).toEqual(base.findings.filter((finding) => finding !== selected[0]));
    expect(final.unevaluated).toEqual(base.unevaluated);
    if (restored) {
      const fault = read(restored);
      expect(fault.candidate).not.toBe(final.candidate);
      expect(fault.ruleIds).toEqual(base.ruleIds);
      expect(fault.findings).toEqual(base.findings);
      expect(fault.unevaluated).toEqual(base.unevaluated);
    }
  });
}
