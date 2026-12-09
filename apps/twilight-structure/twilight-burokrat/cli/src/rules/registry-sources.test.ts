import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test } from 'bun:test';

import { markdownAnchors } from '../indexes/read-indexes';
import { registeredRules } from './registry';
import { loadRulePolicyWithIdentity } from './rule-policy';

const root = resolve(import.meta.dir, '../../../../../..');

test('registered rules have unique IDs, policy modes and resolvable source references', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'puni-rule-source-policy-'));
  try {
    const selected = join(scratch, 'rule-policy.json');
    copyFileSync(join(root, 'docs/code-organization/rule-policy.json'), selected);
    const { policy } = loadRulePolicyWithIdentity(root, selected);
    const rules = registeredRules();
    const configured = policy.ruleModes.map(({ ruleId }) => ruleId).sort();
    expect(configured.length).toBeGreaterThan(0);
    // Proof: registering INV-CLASSIFY a second time failed the registry and policy comparison.
    expect(rules.map(({ id }) => id)).toEqual(configured);
    for (const { id, source } of rules) {
      const segments = source.split('#');
      const [path] = segments;
      const fragment = segments.at(1);
      const markdown = readFileSync(join(root, path), 'utf8');
      if (fragment !== undefined) {
        // Proof: renaming the module index requirement left its file readable and failed here.
        expect(markdownAnchors(markdown).has(fragment), id + ' source ' + source).toBe(true);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
