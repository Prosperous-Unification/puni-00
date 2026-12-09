import console from 'node:console';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { readCandidate } from '../../apps/twilight-structure/twilight-burokrat/cli/src/inventory/read-candidate.ts';
import { measureSizes } from '../../apps/twilight-structure/twilight-burokrat/cli/src/rules/size-ratchet.ts';
import { join } from 'node:path';
import { ESLint } from 'eslint';

const root = join(import.meta.dir, '../..');
const prefix = 'apps/wbs/fe-01/src/components/wbs/';
const modules = {
  'column-resize-size': ['column-resize.tsx', 'use-plan-layout.tsx'],
  'estimate-presentation': ['plan-columns/estimates.tsx', 'plan-columns/estimate-presentation.tsx'],
  'hover-card-placement': ['hover-card.tsx', 'hover-card-placement.ts'],
  'keyboard-state': ['use-plan-keyboard.ts', 'use-plan-keyboard-state.ts'],
  'plan-export-size': ['plan-export.ts', 'plan-export-model.ts'],
  'reference-set-presentation': [
    'reference-set-contract.ts',
    'reference-set-field.tsx',
    'reference-set-presentation.tsx',
  ],
};
const lint = new ESLint({ cwd: root });
const limit = 'max-lines';
for (const [change, sources] of Object.entries(modules)) {
  for (const name of sources) {
    const filePath = prefix + name;
    const config = await lint.calculateConfigForFile(filePath);
    assert.deepEqual(config.rules[limit], [2, 799], name);
    const options = { filePath };
    const issues = async (text) =>
      (await lint.lintText(text, options))[0].messages.filter(
        (message) => message.ruleId === limit,
      );
    const actual = readFileSync(join(root, filePath), 'utf8');
    assert.deepEqual(await issues(actual), [], name);
    const sample = '// boundary\n'.repeat(798) + 'export {};\n';
    assert.deepEqual(await issues(sample), [], name);
    const failures = await issues(sample + '\n');
    assert.equal(failures.length, 1, name);
    assert.equal(failures[0].severity, 2, name);
    console.log(change, name, actual.split('\n').length - 1);
  }
}
assert.equal(
  (await lint.calculateConfigForFile(prefix + 'plan-mermaid.ts')).rules[limit],
  undefined,
);

// Compare the product's strict promises with the existing evaluator at the boundary.
const sampleRepo = mkdtempSync(join(tmpdir(), 'frontend-f7-'));
try {
  const git = (...args) => execFileSync('git', args, { cwd: sampleRepo });
  git('init', '-q');
  const names = [799, 800, 801].map((lines) => {
    const name = 'lines-' + lines + '.ts';
    writeFileSync(join(sampleRepo, name), '// test\n'.repeat(lines));
    return name;
  });
  git('add', '--', ...names);
  git(
    '-c',
    'user.email=audit@example.invalid',
    '-c',
    'user.name=Audit',
    'commit',
    '-qm',
    'Boundary fixture',
  );
  const { entries } = readCandidate(sampleRepo, { kind: 'committed', revision: 'HEAD' });
  const measured = measureSizes(sampleRepo, entries, { ceiling: 800, roots: names, pinned: [] });
  assert.equal(measured.ok, true);
  assert.deepEqual(
    measured.report.map((finding) => finding.path),
    [names[2]],
  );
} finally {
  rmSync(sampleRepo, { recursive: true, force: true });
}
