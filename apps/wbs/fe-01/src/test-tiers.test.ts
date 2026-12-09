import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { NODE_SUITES } from '../vitest.node-suites';

const SELF = 'src/test-tiers.test.ts';
const APP = process.cwd();
const SUITE_NAME = /\.(?:test|spec)\.tsx?$/;

function everySuite(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
      const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (path === SELF) continue;
      if (SUITE_NAME.test(entry.name)) found.push(path);
    }
  };
  walk('src');
  for (const entry of readdirSync(APP, { withFileTypes: true })) {
    if (entry.isFile() && SUITE_NAME.test(entry.name)) found.push(entry.name);
  }
  return found.sort();
}

const DOM_EVIDENCE =
  /@testing-library|\bdocument\b|\bwindow\b|\blocation\b|WebSocket|localStorage|matchMedia|getComputedStyle|HTMLElement|\bnavigator\b|jsdom/;

const FULL_RUN_SUITES = new Set([
  // These paths reach location through browserClient or websocketUrl.
  'src/lib/api.test.ts',
  'src/components/auth/auth-methods.test.ts',
  // The actual undo/redo client reads location.origin before sending its protected request.
  'src/modules/plan-writer/plan-writer.test.ts',
  // Bundler probes run with their own Node directive in the full target.
  'browser-packages.test.ts',
  'vite-config.test.ts',
  'src/styles.test.ts',
]);

const printer = ts.createPrinter({ removeComments: true });
function hasBrowserEvidence(source: string): boolean {
  // Vitest reads this directive before compiling the file, including in comments.
  const environment = /@(?:vitest|jest)-environment\s+([\w-]+)\b/.exec(source)?.[1];
  if (environment !== undefined && environment !== 'node') return true;
  if (!DOM_EVIDENCE.test(source)) return false;
  const parsed = ts.createSourceFile(
    'suite.ts',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  return DOM_EVIDENCE.test(printer.printFile(parsed));
}

const isZoned = (suite: string): boolean =>
  suite.startsWith('src/') && /\.zoned\.test\.tsx?$/.test(suite);
const needsFullRun = (suite: string): boolean =>
  suite.endsWith('.tsx') ||
  FULL_RUN_SUITES.has(suite) ||
  hasBrowserEvidence(readFileSync(join(APP, suite), 'utf8'));

describe('fe-01’s test tiers', () => {
  it('distinguishes browser code and environment directives from explanatory comments', () => {
    expect(hasBrowserEvidence('// Read the OpenAPI document.\nconst count = 1;')).toBe(false);
    expect(hasBrowserEvidence('/* window */ const title = document.title;')).toBe(true);
    expect(hasBrowserEvidence("vi.stubGlobal('location', origin);")).toBe(true);
    expect(hasBrowserEvidence('// @vitest-' + 'environment jsdom\nconst count = 1;')).toBe(true);
  });

  it('lists exactly the suites selected for the fast tier', () => {
    // Proof: adding document.title to a fast suite or omitting a newly discovered .spec.ts file fails this comparison.
    const fastSuites = [
      ...everySuite().filter((suite) => !needsFullRun(suite) && !isZoned(suite)),
      SELF,
    ].sort();

    expect([...NODE_SUITES].sort()).toEqual(fastSuites);
  });

  it('partitions the suite — every file is in exactly one tier', () => {
    // be-01's own arithmetic: the two tiers add up to the whole, so nothing is
    // counted twice and nothing is dropped. A list is the one mechanism where
    // "dropped" is silent.
    const all = [...everySuite(), SELF];
    const zonedTier = all.filter(isZoned);
    const fullTier = all.filter(
      (suite) => suite !== SELF && !isZoned(suite) && needsFullRun(suite),
    );

    expect(NODE_SUITES.length + fullTier.length + zonedTier.length).toBe(all.length);
    expect(new Set(NODE_SUITES).size).toBe(NODE_SUITES.length);
  });

  it('names files that exist', () => {
    // A path typed wrong is a suite silently not run by the fast tier —
    // vitest's include patterns match nothing and say nothing.
    for (const suite of NODE_SUITES) {
      expect(() => readFileSync(join(APP, suite), 'utf8'), suite).not.toThrow();
    }
  });
});

/** The lint inputs are explicit paths, so each new root source needs an entry. */
describe('fe-01 lint inputs', () => {
  it('preserves the complete literal lint scope and fast cache command', () => {
    const project = JSON.parse(readFileSync(join(APP, 'project.json'), 'utf8')) as {
      targets: Record<string, { options: { command: string } }>;
    };
    const full = project.targets['lint'].options.command.split(/\s+/);
    const fast = project.targets['lint:fast'].options.command.split(/\s+/);
    expect(fast.slice(0, 2)).toEqual(['bunx', 'eslint']);
    expect(fast.slice(-3)).toEqual(['--cache', '--cache-location', '.nx/eslintcache-wbs-fe-01']);
    const operands = fast.slice(2, -3);
    expect(operands.slice(0, 3)).toEqual([
      'apps/wbs/fe-01/src',
      'apps/wbs/fe-01/e2e',
      'apps/wbs/fe-01/e2e-packaged',
    ]);
    expect(full).toEqual(['node', 'apps/wbs/fe-01/tools/owner-lint.mjs', ...operands, '--']);
  });

  it.each(['lint', 'lint:fast'])('includes every root TypeScript source in %s', (target) => {
    // Proof: leaving vitest.zoned.config.ts out of both production commands
    // failed these cases on expected ['apps/wbs/fe-01/vitest.zoned.config.ts']
    // to deeply equal [], before either input list was repaired.
    // Proof: omitting moved `vite.config.ts` made the real `wbs-fe-01:lint`
    // target pass with a deliberate unused variable still in that file, while
    // this case failed naming exactly `apps/wbs/fe-01/vite.config.ts`
    // (2026-09-14).
    const project = JSON.parse(readFileSync(join(APP, 'project.json'), 'utf8')) as {
      targets: Record<string, { options: { command: string } }>;
    };
    const inputs = new Set(project.targets[target].options.command.split(/\s+/));
    const missing = readdirSync(APP, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => `apps/wbs/fe-01/${entry.name}`)
      .filter((path) => !inputs.has(path));
    expect(missing).toEqual([]);
  });
});

describe('fe-01’s gated test target', () => {
  it('runs the node tier before the jsdom one', () => {
    // Proof: with `dependsOn` removed from `test` (2026-09-27), this failed on
    // `expected undefined to deeply equal [ 'test:unit' ]`.
    const project = JSON.parse(readFileSync(join(APP, 'project.json'), 'utf8')) as {
      targets: { test: { dependsOn?: unknown } };
    };
    expect(project.targets.test.dependsOn).toEqual(['test:unit']);
  });
});
