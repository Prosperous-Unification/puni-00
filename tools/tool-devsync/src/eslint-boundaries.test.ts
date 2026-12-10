import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { clearCaches } from '@typescript-eslint/parser';
import { describe, expect, it } from 'bun:test';
import { ESLint } from 'eslint';
import ts from 'typescript';
import tseslint from 'typescript-eslint';

import { createPolicyWorkspace, runLint, writeProject } from './testing/lint-workspace';

const workspace = fileURLToPath(new URL('../../..', import.meta.url));
const lint = new ESLint({ cwd: workspace });

it('rejects an explicitly unobserved proof label in production source', async () => {
  const path = 'libs/wbs/domain/domain/src/workday.ts';
  const unobserved = [
    '// Proof (not yet watched): removing the guard would fail.',
    '/** Proof (expected but not yet watched): removing the guard would fail. */',
    '// Proof (injected fault, not yet watched in this change): predicted failure.',
    '// Proof: upper bound raised to 24; the hour test failed; watched 2026-11-DD.',
    '/** Proof: removing the guard failed the hour test.\n * Observed YYYY-MM-DD. */',
  ];
  const observed = [
    '// Proof: removing the guard failed the calendar bounds regression.',
    '// Proof: the invalid YYYY-MM-DD input failed the guard test; watched 2026-11-01.',
    '// Formatting example: watched YYYY-MM-DD.',
  ];
  for (const comment of [...unobserved, ...observed]) {
    const [report] = await lint.lintText(comment + '\nexport {};', { filePath: path });
    expect(report.fatalErrorCount).toBe(0);
    const diagnoses = report.messages.filter(
      (message) => message.ruleId === 'evidence/observed-proof',
    );
    expect(diagnoses).toHaveLength(unobserved.includes(comment) ? 1 : 0);
  }
}, 30_000);

it('Dash format4 lifetime preload reaches only the scratch helper', async () => {
  const path =
    'apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-lifetime-preload.ts';
  const peer = 'apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-provider.ts';
  const source = await readFile(join(workspace, path), 'utf8');
  expect(importsAlias(source, '@tools/test-scratch')).toBe(true);
  const [admission] = await lint.lintText(source, { filePath: path });
  expect(admission.fatalErrorCount).toBe(0);
  expect(admission.messages.map((message) => message.ruleId)).not.toContain(
    '@nx/enforce-module-boundaries',
  );
  const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
  const peerOptions = boundaryOf(
    await lint.calculateConfigForFile(
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-execution.ts',
    ),
  )[1];
  if (!isRecord(options)) throw new Error('preload policy malformed');
  expect(options['allow']).toEqual(['^@tools/test-scratch$']);
  const constrainedOptions: unknown = { ...options, allow: [] };
  expect(constrainedOptions).toEqual(peerOptions);
  for (const [target, alias] of [
    [path, '@tools/fleet-plan'],
    [path, '@tools/test-clock-reads'],
    [peer, '@tools/test-scratch'],
    [path, '../../../../../../../tools/test/scratch/index.ts'],
  ]) {
    const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
      filePath: target,
    });
    expect(denial.fatalErrorCount).toBe(0);
    expect(denial.messages.map((message) => message.ruleId)).toContain(
      '@nx/enforce-module-boundaries',
    );
  }
}, 30_000);

/**
 * The only entries the root config's `allow` list may name, sorted. A bare `allow` entry is an
 * unanchored regular expression, so each is anchored and excuses its exact specifier alone. They
 * are WBS host tooling misfiled under `tools/`, and the exception dies with the relocation that
 * moves them: the case below fails once an entry stops being imported.
 */
const PENDING_INFRA_TO_PRODUCT_ALIASES = [
  '^@wbs/contracts/solver/supervisor-protocol$',
  '^@wbs/domain$',
] as const;

/** The specifier an anchored `allow` entry excuses, which is what the sources are scanned for. */
function specifierOf(entry: string): string {
  return entry.replace(/^\^/, '').replace(/\$$/, '');
}

async function ruleIds(path: string, source: string): Promise<readonly (string | null)[]> {
  const [report] = await lint.lintText(source, { filePath: path });
  return report.messages.map((message) => message.ruleId);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether `source` ends an import statement on `alias`. Matched on a whole line rather than
 * anywhere in the file, and never on a comment line, so that prose naming an alias — the Proof
 * below included — cannot keep a dead `allow` entry alive. The last line is what is tested
 * because the repository's imports of these aliases are multi-line.
 */
function importsAlias(source: string, alias: string): boolean {
  return source
    .split('\n')
    .some((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line) && line.endsWith(`from '${alias}';`));
}

function boundaryOf(config: unknown): readonly unknown[] {
  if (!isRecord(config) || !isRecord(config['rules'])) {
    throw new Error('ESLint returned a malformed effective configuration');
  }
  const boundary = config['rules']['@nx/enforce-module-boundaries'];
  if (!Array.isArray(boundary)) throw new Error('ESLint returned no module-boundary rule');
  return boundary;
}

describe('recovery evidence contract boundaries', () => {
  const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
  for (const name of ['recovery-records.ts', 'recovery-evidence.ts']) {
    it(
      name + ' admits its actual public contract import',
      async () => {
        const path = root + name;
        const source = await readFile(join(workspace, path), 'utf8');
        expect(importsAlias(source, '@wbs/contracts')).toBe(true);
        const [admission] = await lint.lintText(source, { filePath: path });
        expect(admission.fatalErrorCount).toBe(0);
        expect(admission.messages.map((message) => message.ruleId)).not.toContain(
          '@nx/enforce-module-boundaries',
        );
        const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
        const peerOptions = boundaryOf(
          await lint.calculateConfigForFile(root + 'plan-execution.ts'),
        )[1];
        if (!isRecord(options)) throw new Error('recovery policy malformed');
        expect(options['allow']).toEqual(['^@wbs/contracts$']);
        const constrainedOptions: unknown = { ...options, allow: [] };
        expect(constrainedOptions).toEqual(peerOptions);
      },
      30_000,
    );
    for (const [label, alias] of [
      ['sibling alias', '@wbs/store-memory'],
      ['contract subpath', '@wbs/contracts/solver/supervisor-protocol'],
      [
        'relative shortcut',
        relative(dirname(root + name), 'libs/wbs/domain/contracts/src/index.ts'),
      ],
    ]) {
      it(
        name + ' denies ' + label,
        async () => {
          const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
            filePath: root + name,
          });
          expect(denial.fatalErrorCount).toBe(0);
          expect(denial.messages.map((message) => message.ruleId)).toContain(
            '@nx/enforce-module-boundaries',
          );
        },
        30_000,
      );
    }
  }
  for (const name of ['plan-execution.ts', 'recovery-evidence.test.ts']) {
    it(
      name + ' remains unlisted',
      async () => {
        await readFile(join(workspace, root + name), 'utf8');
        const [denial] = await lint.lintText("await import('@wbs/contracts');", {
          filePath: root + name,
        });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      },
      30_000,
    );
  }
});

describe('the effective production and test boundaries', () => {
  // Proof: independent source/test allowance removals failed their actual import admissions;
  // broad alias, relative path and unlisted-peer allowances failed the matching denials
  // after zero-fatal parser assertions. Each exact restoration passed 36 assertions (2026-10-31).
  // Proof (Task2): independent facts-consumer removal, facts-only alias/relative
  // widening and coordinator-peer admission failed semantic policy assertions;
  // every restored configuration passed 56 assertions.
  it('Dash coordination topology consumes only the exact public WBS domain at its exact paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/runs/prepare-activity.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash coordination peer policy malformed');
    for (const name of ['topology.ts', 'topology.test.ts', 'run-facts.ts']) {
      const path = 'apps/twilight-structure/twilight-dash/cli/src/coordination/' + name;
      const [admission] = await lint.lintText("await import('@wbs/domain');", { filePath: path });
      expect(admission.fatalErrorCount, path).toBe(0);
      expect(
        admission.messages.map((message) => message.ruleId),
        path,
      ).not.toContain('@nx/enforce-module-boundaries');
      for (const alias of [
        '@wbs/domain/step-node',
        '@wbs/contracts',
        '@wbs/core',
        '@wbs/store-memory',
        relative(dirname(path), 'libs/wbs/domain/domain/src/index.ts'),
      ]) {
        const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
        expect(denial.fatalErrorCount, path + ' ' + alias).toBe(0);
        expect(
          denial.messages.map((message) => message.ruleId),
          path + ' ' + alias,
        ).toContain('@nx/enforce-module-boundaries');
      }
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      expect(options, path).toEqual({ ...peerOptions, allow: ['^@wbs/domain$'] });
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, '@wbs/domain'), path).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount, path).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
        path,
      ).toEqual([]);
    }
    for (const path of [
      peer,
      'apps/twilight-structure/twilight-dash/cli/src/coordination/run-coordinator.ts',
      'apps/twilight-structure/twilight-dash/cli/src/coordination/run-coordinator.test.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/dispatch-turn.test.ts',
    ]) {
      await readFile(join(workspace, path), 'utf8');
      const [denial] = await lint.lintText("await import('@wbs/domain');", { filePath: path });
      expect(denial.fatalErrorCount, path).toBe(0);
      expect(
        denial.messages.map((message) => message.ruleId),
        path,
      ).toContain('@nx/enforce-module-boundaries');
    }
  }, 30_000);

  // Proof: P1 removes the allowance and P2–P5 widen it; this policy test rejects each fault.
  it('Dash runtime-dispatch worker reaches only its exact public factories', async () => {
    const path =
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/runtime-dispatch-worker.ts';
    for (const alias of ['@wbs/contracts', '@twilight-burokrat/contracts']) {
      const [admission] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
        filePath: path,
      });
      expect(admission.fatalErrorCount).toBe(0);
      expect(admission.messages.map((message) => message.ruleId)).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, alias)).toBe(true);
      for (const peer of [
        'apps/twilight-structure/twilight-dash/cli/src/runs/testing/memory-stores.ts',
        'apps/twilight-structure/twilight-dash/cli/src/runs/dispatch-turn.ts',
      ]) {
        await readFile(join(workspace, peer), 'utf8');
        const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
          filePath: peer,
        });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
    }
    for (const alias of [
      '@wbs/store-memory',
      '@twilight-burokrat/judge',
      '@wbs/contracts/solver/supervisor-protocol',
      relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
    ]) {
      const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
        filePath: path,
      });
      expect(denial.fatalErrorCount).toBe(0);
      expect(denial.messages.map((message) => message.ruleId)).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
    const source = await readFile(join(workspace, path), 'utf8');
    const [actual] = await lint.lintText(source, { filePath: path });
    expect(actual.fatalErrorCount).toBe(0);
    expect(
      actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
    ).toEqual([]);
    const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
    if (!isRecord(options)) throw new Error('worker policy missing');
    expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$', '^@wbs/contracts$']);
  }, 30000);
  it('Dash runtime client admits only its two exact public consumers', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/runs/prepare-activity.ts';
    await readFile(join(workspace, peer), 'utf8');
    expect(await ruleIds(peer, "await import('@wbs/contracts');")).toContain(
      '@nx/enforce-module-boundaries',
    );
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash runtime client peer policy malformed');
    for (const name of ['runtime-client.ts', 'runtime-client.test.ts']) {
      const path = 'apps/twilight-structure/twilight-dash/cli/src/bridge/' + name;
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash runtime client policy malformed');
      // Functional assertions precede equality so valid policy faults show the actual edge.
      const [admission] = await lint.lintText("await import('@wbs/contracts');", {
        filePath: path,
      });
      expect(admission.fatalErrorCount, path).toBe(0);
      expect(
        admission.messages.map((message) => message.ruleId),
        path,
      ).not.toContain('@nx/enforce-module-boundaries');
      for (const alias of [
        '@wbs/store-memory',
        '@wbs/contracts/solver/supervisor-protocol',
        '@twilight-burokrat/contracts',
        '@twilight-burokrat/judge',
        relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
      ]) {
        const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
        expect(denial.fatalErrorCount, path + ' ' + alias).toBe(0);
        expect(
          denial.messages.map((message) => message.ruleId),
          path + ' ' + alias,
        ).toContain('@nx/enforce-module-boundaries');
      }
      expect(options['allow'], path).toEqual(['^@wbs/contracts$']);
      const withoutAllowance: unknown = { ...options, allow: [] };
      expect(withoutAllowance, path).toEqual(peerOptions);
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, '@wbs/contracts'), path).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount, path).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
        path,
      ).toEqual([]);
    }
  }, 30_000);

  it('Dash turn dispatch admits only its two exact public consumers', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/runs/prepare-activity.ts';
    await readFile(join(workspace, peer), 'utf8');
    expect(await ruleIds(peer, "await import('@wbs/contracts');")).toContain(
      '@nx/enforce-module-boundaries',
    );
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/runs/dispatch-turn.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/turn-dispatch-error.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/turn-dispatch-contract.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/dispatch-turn.test.ts',
    ])
      expect(await ruleIds(path, "await import('@wbs/contracts');")).toContain(
        '@nx/enforce-module-boundaries',
      );
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash turn dispatch peer policy malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/bridge/claim-client.ts',
      'apps/twilight-structure/twilight-dash/cli/src/bridge/claim-client.test.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash turn dispatch policy malformed');
      // Functional assertions precede equality so valid policy faults show the actual edge.
      const [admission] = await lint.lintText("await import('@wbs/contracts');", {
        filePath: path,
      });
      expect(admission.fatalErrorCount, path).toBe(0);
      expect(
        admission.messages.map((message) => message.ruleId),
        path,
      ).not.toContain('@nx/enforce-module-boundaries');
      for (const alias of [
        '@wbs/store-memory',
        '@wbs/contracts/solver/supervisor-protocol',
        '@twilight-burokrat/contracts',
        '@twilight-burokrat/judge',
        relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
      ]) {
        const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
        expect(denial.fatalErrorCount, path + ' ' + alias).toBe(0);
        expect(
          denial.messages.map((message) => message.ruleId),
          path + ' ' + alias,
        ).toContain('@nx/enforce-module-boundaries');
      }
      expect(options['allow'], path).toEqual(['^@wbs/contracts$']);
      const withoutAllowance: unknown = { ...options, allow: [] };
      expect(withoutAllowance, path).toEqual(peerOptions);
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, '@wbs/contracts'), path).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount, path).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
        path,
      ).toEqual([]);
    }
  }, 30_000);

  it('Dash progress and ledger reach exactly the contracts alias at their scoped paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/progress/record-progress.ts',
      'apps/twilight-structure/twilight-dash/cli/src/progress/record-progress.test.ts',
      'apps/twilight-structure/twilight-dash/cli/src/ledger/account-outcomes.ts',
      'apps/twilight-structure/twilight-dash/cli/src/ledger/rate-card.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash progress boundary options are malformed');
      expect(await ruleIds(path, "await import('@twilight-burokrat/contracts');")).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      for (const alias of [
        '@twilight-burokrat/judge',
        '../../../../twilight-burokrat/cli/src/contracts',
      ]) {
        expect(await ruleIds(path, `await import('${alias}');`)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
      expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$']);
      const withoutLocalAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutLocalAlias).toEqual(peerOptions);
    }
    for (const path of [
      peer,
      'apps/twilight-structure/twilight-dash/cli/src/clock.ts',
      'apps/twilight-structure/twilight-dash/cli/src/authority/claims.ts',
      'apps/twilight-structure/twilight-dash/cli/src/check-runs/run-activation-checks.ts',
    ])
      expect(await ruleIds(path, "await import('@twilight-burokrat/contracts');")).toContain(
        '@nx/enforce-module-boundaries',
      );
  }, 30_000);

  it('Dash runtime history consumes only the public WBS contract at seven exact paths', async () => {
    const publicAlias = '@wbs/contracts';
    const retainedStateAlias = '@wbs/contracts/runtime-state-history';
    const peers = [
      'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-runtime.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/runtime-store.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/memory-stores.ts',
    ];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peers[0]))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    const admissions = {
      'apps/twilight-structure/twilight-dash/cli/src/runs/runtime-records.ts': publicAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/runtime-codecs.ts': publicAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/runtime-receipt.ts': publicAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/runtime-scope-boundary.test.ts':
        publicAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/recovery-codecs.ts': retainedStateAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/runtime-history-contract.ts':
        publicAlias,
      'apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/runtime-rename.db.test.ts':
        publicAlias,
    };
    for (const [path, allowedAlias] of Object.entries(admissions)) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash runtime boundary options are malformed');
      const [admission] = await lint.lintText(`import '${allowedAlias}';`, { filePath: path });
      expect(admission.fatalErrorCount).toBe(0);
      expect(admission.messages.map((message) => message.ruleId)).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      for (const alias of [
        allowedAlias === publicAlias ? retainedStateAlias : publicAlias,
        '@wbs/store-memory',
        '@wbs/contracts/solver/supervisor-protocol',
        relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
        '@twilight-burokrat/judge',
      ]) {
        const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
      expect(options['allow']).toEqual([`^${allowedAlias}$`]);
      const withoutRuntimeAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutRuntimeAlias).toEqual(peerOptions);
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, allowedAlias)).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
      ).toEqual([]);
    }
    for (const path of peers) {
      for (const alias of [publicAlias, retainedStateAlias]) {
        expect(await ruleIds(path, `await import('${alias}');`)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
    }
  }, 30_000);

  it('Dash claim builder consumes only the exact public encoder at its source path', async () => {
    const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
    const path = root + 'build-claim-request.ts';
    const peer = root + 'prepare-activity.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('claim builder peer policy malformed');
    const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
    if (!isRecord(options)) throw new Error('claim builder policy malformed');
    const source = await readFile(join(workspace, path), 'utf8');
    expect(importsAlias(source, '@wbs/contracts')).toBe(true);
    expect(source).toContain("import { canonicalRuntimeRequest } from '@wbs/contracts';");
    const [actual] = await lint.lintText(source, { filePath: path });
    expect(actual.fatalErrorCount).toBe(0);
    expect(
      actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
    ).toEqual([]);
    for (const alias of [
      '@wbs/store-memory',
      '@wbs/contracts/solver/supervisor-protocol',
      '@twilight-burokrat/judge',
      relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
    ]) {
      const [denial] = await lint.lintText("await import('" + alias + "');", { filePath: path });
      expect(denial.fatalErrorCount).toBe(0);
      expect(
        denial.messages.map((message) => message.ruleId),
        alias,
      ).toContain('@nx/enforce-module-boundaries');
    }
    for (const denied of [root + 'build-claim-request.test.ts', peer]) {
      const [denial] = await lint.lintText("await import('@wbs/contracts');", { filePath: denied });
      expect(denial.fatalErrorCount).toBe(0);
      expect(
        denial.messages.map((message) => message.ruleId),
        denied,
      ).toContain('@nx/enforce-module-boundaries');
    }
    expect(options['allow']).toEqual(['^@wbs/contracts$']);
    const withoutAllowance: Readonly<Record<string, unknown>> = { ...options, allow: [] };
    expect(withoutAllowance).toEqual(peerOptions);
  }, 30_000);

  it('runtime state reader has exact WBS contract admission', async () => {
    const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
    const path = root + 'runtime-state.ts';
    const [admission] = await lint.lintText("await import('@wbs/contracts');", { filePath: path });
    expect(admission.fatalErrorCount, 'reader admission parses').toBe(0);
    expect(
      admission.messages.map((message) => message.ruleId),
      'reader WBS admission',
    ).not.toContain('@nx/enforce-module-boundaries');
    const source = await readFile(join(workspace, path), 'utf8');
    expect(importsAlias(source, '@wbs/contracts')).toBe(true);
    const [actual] = await lint.lintText(source, { filePath: path });
    expect(actual.fatalErrorCount, 'reader source parses').toBe(0);
    expect(
      actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
    ).toEqual([]);
    for (const name of ['plan-execution.ts', 'record-preparation.ts']) {
      const peer = root + name;
      await readFile(join(workspace, peer), 'utf8');
      const [denial] = await lint.lintText("await import('@wbs/contracts');", { filePath: peer });
      expect(denial.fatalErrorCount, name + ' parses').toBe(0);
      expect(
        denial.messages.map((message) => message.ruleId),
        name + ' denies WBS contracts',
      ).toContain('@nx/enforce-module-boundaries');
    }
  }, 30_000);

  it('Dash durable execution admits only exact public consumers and denies adjacent paths', async () => {
    const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
    const peerOptions = boundaryOf(
      await lint.calculateConfigForFile(root + 'plan-execution.ts'),
    )[1];
    if (!isRecord(peerOptions)) throw new Error('execution peer policy malformed');
    for (const [paths, aliases] of [
      [['claim-records.ts', 'testing/execution-contract.ts'], ['@wbs/contracts']],
      [
        ['claim-history.ts', 'execution-history.test.ts', 'record-preparation.ts'],
        ['@twilight-burokrat/contracts'],
      ],
      [['testing/fixtures.ts'], ['@twilight-burokrat/contracts', '@wbs/contracts']],
    ] as const) {
      for (const name of paths) {
        const path = root + name;
        const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
        if (!isRecord(options)) throw new Error('execution consumer policy malformed');
        expect(options['allow'], path).toEqual(aliases.map((alias) => '^' + alias + '$'));
        const withoutAllowance: unknown = { ...options, allow: [] };
        expect(withoutAllowance, path).toEqual(peerOptions);
        const source = await readFile(join(workspace, path), 'utf8');
        for (const alias of aliases) {
          const [admission] = await lint.lintText(`await import('${alias}');`, { filePath: path });
          expect(admission.fatalErrorCount, path).toBe(0);
          expect(
            admission.messages.map((message) => message.ruleId),
            path + ' ' + alias,
          ).not.toContain('@nx/enforce-module-boundaries');
          expect(importsAlias(source, alias), path + ' consumes ' + alias).toBe(true);
        }
        for (const alias of [
          '@twilight-burokrat/judge',
          '@wbs/store-memory',
          '@wbs/contracts/solver/supervisor-protocol',
          relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
          relative(
            dirname(path),
            'apps/twilight-structure/twilight-burokrat/cli/src/contracts/index.ts',
          ),
          ...(['@wbs/contracts', '@twilight-burokrat/contracts'] as const).filter(
            (alias) => !aliases.some((allowed) => allowed === alias),
          ),
        ]) {
          const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
          expect(denial.fatalErrorCount, path).toBe(0);
          expect(
            denial.messages.map((message) => message.ruleId),
            path + ' denies ' + alias,
          ).toContain('@nx/enforce-module-boundaries');
        }
        const [actual] = await lint.lintText(source, { filePath: path });
        expect(actual.fatalErrorCount).toBe(0);
        expect(
          actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
          path,
        ).toEqual([]);
      }
    }
    for (const name of [
      'plan-execution.ts',
      'plan-claims.ts',
      'execution-codecs.ts',
      'validate-history.ts',
      'runtime-history.ts',
      'sqlite/run-store.ts',
      'testing/memory-stores.ts',
      'run-store.test.ts',
    ]) {
      for (const alias of ['@wbs/contracts', '@twilight-burokrat/contracts'])
        expect(await ruleIds(root + name, `await import('${alias}');`), name).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
  }, 30_000);

  for (const [name, alias] of [
    ['claim-records.ts', '@wbs/contracts'],
    ['testing/execution-contract.ts', '@wbs/contracts'],
    ['claim-history.ts', '@twilight-burokrat/contracts'],
    ['execution-history.test.ts', '@twilight-burokrat/contracts'],
    ['record-preparation.ts', '@twilight-burokrat/contracts'],
    ['runtime-state.ts', '@wbs/contracts'],
    ['testing/fixtures.ts', '@twilight-burokrat/contracts'],
    ['testing/fixtures.ts', '@wbs/contracts'],
  ] as const) {
    it(
      'Dash durable execution functionally admits ' + name + ' ' + alias,
      async () => {
        const path = 'apps/twilight-structure/twilight-dash/cli/src/runs/' + name;
        const admissionReports = await lint.lintText("await import('" + alias + "');", {
          filePath: path,
        });
        const admission = admissionReports.at(0);
        if (admission === undefined) throw new Error('missing durable policy admission report');
        expect(admission.fatalErrorCount).toBe(0);
        expect(admission.messages.map((message) => message.ruleId)).not.toContain(
          '@nx/enforce-module-boundaries',
        );
      },
      30_000,
    );
  }
  it('Dash durable execution functionally denies claim helper judge', async () => {
    const denialReports = await lint.lintText("await import('@twilight-burokrat/judge');", {
      filePath: 'apps/twilight-structure/twilight-dash/cli/src/runs/claim-history.ts',
    });
    const denial = denialReports.at(0);
    if (denial === undefined) throw new Error('missing durable policy judge report');
    expect(denial.fatalErrorCount).toBe(0);
    expect(denial.messages.map((message) => message.ruleId)).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);
  it('Dash durable execution functionally denies adjacent test contracts', async () => {
    const denialReports = await lint.lintText("await import('@twilight-burokrat/contracts');", {
      filePath: 'apps/twilight-structure/twilight-dash/cli/src/runs/run-store.test.ts',
    });
    const denial = denialReports.at(0);
    if (denial === undefined) throw new Error('missing durable policy peer report');
    expect(denial.fatalErrorCount).toBe(0);
    expect(denial.messages.map((message) => message.ruleId)).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);

  it('Dash manifest binding consumes only the contracts alias at two exact paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/runs/manifest-binding.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/manifest-binding-contract.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options))
        throw new Error('Dash manifest binding boundary options are malformed');
      const [admission] = await lint.lintText("await import('@twilight-burokrat/contracts');", {
        filePath: path,
      });
      expect(admission.fatalErrorCount).toBe(0);
      expect(admission.messages.map((message) => message.ruleId)).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      for (const alias of [
        '@twilight-burokrat/judge',
        '@tools/fleet-plan',
        relative(
          dirname(path),
          'apps/twilight-structure/twilight-burokrat/cli/src/contracts/index.ts',
        ),
      ]) {
        const [denial] = await lint.lintText(`await import('${alias}');`, { filePath: path });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
      expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$']);
      const withoutRecoveryAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutRecoveryAlias).toEqual(peerOptions);
      const source = await readFile(join(workspace, path), 'utf8');
      expect(importsAlias(source, '@twilight-burokrat/contracts')).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
      ).toEqual([]);
    }
    for (const path of [
      peer,
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-ownership.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/testing/memory-stores.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/run-store.ts',
    ])
      expect(await ruleIds(path, "await import('@twilight-burokrat/contracts');")).toContain(
        '@nx/enforce-module-boundaries',
      );
  }, 30_000);

  it('Dash run storage reaches exactly the contracts alias at its two scoped paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/runs/record-codecs.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-admission.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash run storage boundary options are malformed');
      expect(await ruleIds(path, "await import('@twilight-burokrat/contracts');")).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      for (const alias of [
        '@twilight-burokrat/judge',
        '../../../../twilight-burokrat/cli/src/contracts',
      ]) {
        expect(
          await ruleIds(path, `await import('${alias}');`),
          `reject ${alias} from ${path}`,
        ).toContain('@nx/enforce-module-boundaries');
      }
      expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$']);
      const withoutLocalAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutLocalAlias).toEqual(peerOptions);
    }
    for (const path of [
      peer,
      'apps/twilight-structure/twilight-dash/cli/src/clock.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-ownership.ts',
      'apps/twilight-structure/twilight-dash/cli/src/authority/claims.ts',
      'apps/twilight-structure/twilight-dash/cli/src/check-runs/run-activation-checks.ts',
    ])
      expect(
        await ruleIds(path, "await import('@twilight-burokrat/contracts');"),
        `reject contracts alias from ${path}`,
      ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('Dash executor reaches exactly the contracts alias at its seven scoped paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    async function executorRuleIds(path: string, alias: string) {
      const [report] = await lint.lintText(`await import('${alias}');`, { filePath: path });
      expect(report.fatalErrorCount, `valid parser/config for ${path}`).toBe(0);
      return report.messages.map((message) => message.ruleId);
    }
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/agents/execution-records.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/activity-executor.test.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-settings.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-settings.test.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-turn.test.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-adapter.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-adapter.test.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash executor boundary options are malformed');
      expect(
        await executorRuleIds(path, '@twilight-burokrat/contracts'),
        `admit contracts from ${path}`,
      ).not.toContain('@nx/enforce-module-boundaries');
      for (const alias of [
        '@twilight-burokrat/judge',
        '@tools/fleet-plan',
        '../../../../twilight-burokrat/cli/src/contracts',
      ])
        expect(await executorRuleIds(path, alias), `reject ${alias} from ${path}`).toContain(
          '@nx/enforce-module-boundaries',
        );
      expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$']);
      const withoutLocalAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutLocalAlias).toEqual(peerOptions);
      const source = await readFile(join(workspace, path), 'utf8');
      expect(
        importsAlias(source, '@twilight-burokrat/contracts'),
        `live contracts consumer ${path}`,
      ).toBe(true);
      const [actual] = await lint.lintText(source, { filePath: path });
      expect(actual.fatalErrorCount).toBe(0);
      expect(
        actual.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries'),
      ).toEqual([]);
    }
    for (const path of [
      peer,
      'apps/twilight-structure/twilight-dash/cli/src/agents/activity-executor.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/execution-codecs.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/value-codecs.ts',
      'apps/twilight-structure/twilight-dash/cli/src/agents/api-model-turn.ts',
      'apps/twilight-structure/twilight-dash/cli/src/runs/plan-ownership.ts',
      'apps/twilight-structure/twilight-dash/cli/src/no-ambient-clock.test.ts',
    ])
      expect(
        await executorRuleIds(path, '@twilight-burokrat/contracts'),
        `reject contracts alias from unlisted peer ${path}`,
      ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('a UI kit reaches shared browser code and nothing of a product or of Bun', async () => {
    // The design system's kits are `product:shared ring:adapter runtime:browser`
    // (`openspec/changes/design-system-foundation`): a product may reach them, so
    // they may reach no product back, and a browser package may reach no Bun one.
    const path = 'libs/shared/adapters/ui-core-01/src/index.ts';
    expect(await ruleIds(path, "await import('@shared/validation');")).not.toContain(
      '@nx/enforce-module-boundaries',
    );
    // `@wbs/domain` is the product fence alone: it is `ring:domain runtime:isomorphic`, which
    // every other rule admits, so only `product:shared` refuses it. The rest trip the ring and
    // runtime fences as well and would pass a mistagged product.
    // Proof: with the lib tagged `product:wbs` instead and the project graph refreshed
    // (`nx show project shared-ui-core-01`; the in-process lint reads the cached graph, so a
    // tag edit alone changes nothing), `@wbs/domain` linted clean and this case failed on
    // `Expected to contain: "@nx/enforce-module-boundaries"` (2026-10-21).
    for (const alias of [
      '@wbs/domain',
      '@wbs/core',
      '@wbs/realtime',
      '@wbs/store-sqlite',
      '@tools/fleet-plan',
    ]) {
      expect(await ruleIds(path, `await import('${alias}');`), alias).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
  }, 30_000);

  it('keeps every root production boundary for the Dash planner except its exact local alias', async () => {
    const cliPath = 'apps/twilight-structure/twilight-dash/cli/src/cli.ts';
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const cliBoundary = boundaryOf(await lint.calculateConfigForFile(cliPath));
    const peerBoundary = boundaryOf(await lint.calculateConfigForFile(peerPath));
    const cliOptions = cliBoundary[1];
    const peerOptions = peerBoundary[1];
    if (!isRecord(cliOptions) || !isRecord(peerOptions)) {
      throw new Error('Dash production boundary options are malformed');
    }
    expect(cliBoundary[0]).toEqual(peerBoundary[0]);
    expect(cliOptions['allow']).toEqual(['^@tools/fleet-plan$', '^@twilight-burokrat/judge$']);
    const withoutLocalAlias: Readonly<Record<string, unknown>> = { ...cliOptions, allow: [] };
    expect(withoutLocalAlias).toEqual(peerOptions);

    expect(await ruleIds(cliPath, "await import('@tools/fleet-plan');")).not.toContain(
      '@nx/enforce-module-boundaries',
    );
    expect(await ruleIds(cliPath, "await import('@tools/deploy-contract');")).toContain(
      '@nx/enforce-module-boundaries',
    );
    expect(await ruleIds(peerPath, "await import('@tools/fleet-plan');")).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);

  it('lets Dash tests reach only the planner facade, scratch helper and clock-read detector', async () => {
    const testPath = 'apps/twilight-structure/twilight-dash/cli/src/cli.test.ts';
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const testOptions = boundaryOf(await lint.calculateConfigForFile(testPath))[1];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(testOptions) || !isRecord(peerOptions)) {
      throw new Error('Dash test boundary options are malformed');
    }
    expect(testOptions['allow']).toEqual([
      '^@tools/fleet-plan$',
      '^@tools/test-clock-reads$',
      '^@tools/test-scratch$',
      '^@twilight-burokrat/judge$',
    ]);
    const withoutLocalAliases: Readonly<Record<string, unknown>> = { ...testOptions, allow: [] };
    expect(withoutLocalAliases).toEqual(peerOptions);
    // Proof: widening the Dash test override to `['^@tools/']` failed this test at the exact
    // allow-list assertion (2026-10-11); the sibling import below keeps the remaining fences live.
    expect(await ruleIds(testPath, "await import('@tools/deploy-contract');")).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);

  it('lets Burokrat tests reach only the clock-read detector', async () => {
    const testPath = 'apps/twilight-structure/twilight-burokrat/cli/src/no-ambient-clock.test.ts';
    const peerPath = 'apps/twilight-structure/twilight-burokrat/cli/src/cli.ts';
    const testOptions = boundaryOf(await lint.calculateConfigForFile(testPath))[1];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(testOptions) || !isRecord(peerOptions)) {
      throw new Error('Burokrat test boundary options are malformed');
    }
    // Proof: widening the Burokrat test override to `['^@tools/']` failed this test at the exact
    // allow-list assertion (2026-10-12).
    expect(testOptions['allow']).toEqual(['^@tools/test-clock-reads$']);
    const withoutDetector: Readonly<Record<string, unknown>> = { ...testOptions, allow: [] };
    expect(withoutDetector).toEqual(peerOptions);
    expect(
      await ruleIds(testPath, "import { findClockReads } from '@tools/test-clock-reads';"),
    ).not.toContain('@nx/enforce-module-boundaries');
    expect(await ruleIds(testPath, "await import('@tools/test-scratch');")).toContain(
      '@nx/enforce-module-boundaries',
    );
    expect(
      await ruleIds(peerPath, "import { findClockReads } from '@tools/test-clock-reads';"),
    ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('Dash authority reaches only the judge alias', async () => {
    const authorityPath = 'apps/twilight-structure/twilight-dash/cli/src/authority/claims.ts';
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const authorityOptions = boundaryOf(await lint.calculateConfigForFile(authorityPath))[1];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(authorityOptions) || !isRecord(peerOptions)) {
      throw new Error('Dash authority boundary options are malformed');
    }
    // Proof: widening the authority override to `['^@twilight-burokrat/']` failed this test at
    // the exact allow-list assertion (2026-10-11).
    expect(authorityOptions['allow']).toEqual(['^@twilight-burokrat/judge$']);
    const withoutJudgeAlias: Readonly<Record<string, unknown>> = {
      ...authorityOptions,
      allow: [],
    };
    expect(withoutJudgeAlias).toEqual(peerOptions);
    expect(
      await ruleIds(authorityPath, "import { hashBytes } from '@twilight-burokrat/judge';"),
    ).not.toContain('@nx/enforce-module-boundaries');
    expect(
      await ruleIds(
        authorityPath,
        "import { decodeAdmissionPacket } from '../../../../twilight-burokrat/cli/src/admission-judge/packet-codec';",
      ),
    ).toContain('@nx/enforce-module-boundaries');
    expect(await ruleIds(authorityPath, "await import('@tools/fleet-plan');")).toContain(
      '@nx/enforce-module-boundaries',
    );
    expect(
      await ruleIds(peerPath, "import { hashBytes } from '@twilight-burokrat/judge';"),
    ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('Dash activation reaches only the judge alias', async () => {
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/activation/controller.ts',
      'apps/twilight-structure/twilight-dash/cli/src/activation/testing/observation-close-process.ts',
      'apps/twilight-structure/twilight-dash/cli/src/activation/units/render.ts',
      'apps/twilight-structure/twilight-dash/cli/src/check-runs/run-activation-checks.ts',
      'apps/twilight-structure/twilight-dash/cli/src/review/invoker.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error(`Dash boundary options are malformed: ${path}`);
      // Proof: widening the activation override to `['^@twilight-burokrat/']` failed this test at
      // the exact allow-list assertion (2026-10-12).
      expect(options['allow'], path).toEqual(['^@twilight-burokrat/judge$']);
      const withoutJudgeAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutJudgeAlias, path).toEqual(peerOptions);
      expect(
        await ruleIds(path, "import { hashBytes } from '@twilight-burokrat/judge';"),
        path,
      ).not.toContain('@nx/enforce-module-boundaries');
      const judgeModule = relative(
        dirname(path),
        'apps/twilight-structure/twilight-burokrat/cli/src/review/invocation-journal',
      );
      expect(
        await ruleIds(path, `import { readInvocationJournal } from '${judgeModule}';`),
        path,
      ).toContain('@nx/enforce-module-boundaries');
      expect(await ruleIds(path, "await import('@tools/fleet-plan');"), path).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
  }, 30_000);

  it('Dash resources reach only the WBS transport contract at their scoped paths', async () => {
    const peer = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peer))[1];
    if (!isRecord(peerOptions)) throw new Error('Dash peer boundary options are malformed');
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/resources/runtime.ts',
      'apps/twilight-structure/twilight-dash/cli/src/resources/runtime.test.ts',
    ]) {
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('Dash resources boundary options malformed');
      expect(options['allow']).toEqual(['^@wbs/contracts$']);
      const withoutWbsAlias: Readonly<Record<string, unknown>> = { ...options, allow: [] };
      expect(withoutWbsAlias).toEqual(peerOptions);
      expect(await ruleIds(path, "await import('@wbs/contracts');")).not.toContain(
        '@nx/enforce-module-boundaries',
      );
      for (const specifier of [
        '@wbs/core',
        '@wbs/contracts/ws-frames',
        '../../../../../../libs/wbs/domain/contracts/src/index',
      ])
        expect(await ruleIds(path, `await import('${specifier}');`)).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
    expect(await ruleIds(peer, "await import('@wbs/contracts');")).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30000);

  it('Dash compute reaches only the SSH transport facade', async () => {
    const computePath = 'apps/twilight-structure/twilight-dash/cli/src/compute/ssh-host.ts';
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const computeOptions = boundaryOf(await lint.calculateConfigForFile(computePath))[1];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(computeOptions) || !isRecord(peerOptions)) {
      throw new Error('Dash compute boundary options are malformed');
    }
    // Proof: widening the compute override to `['^@tools/fleet']`, and scoping it to a directory
    // that does not exist, each failed this test at the exact allow-list assertion (2026-10-22).
    expect(computeOptions['allow']).toEqual(['^@tools/fleet-ssh-transport$']);
    const computeOptionsWithoutAllowance: Readonly<Record<string, unknown>> = {
      ...computeOptions,
      allow: [],
    };
    expect(computeOptionsWithoutAllowance).toEqual(peerOptions);
    expect(
      await ruleIds(computePath, "import { readSshTransport } from '@tools/fleet-ssh-transport';"),
    ).not.toContain('@nx/enforce-module-boundaries');
    for (const specifier of [
      '@tools/fleet-plan',
      '@tools/deploy-contract',
      '../../../../../../tools/tool-fleet/src/ssh-transport',
    ]) {
      expect(await ruleIds(computePath, `await import('${specifier}');`), specifier).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
    expect(
      await ruleIds(peerPath, "import { readSshTransport } from '@tools/fleet-ssh-transport';"),
    ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('keeps Dash authority test helpers out of production modules', async () => {
    const helperImport = "import { openOrBootstrapAuthority } from './testing/open-or-bootstrap';";
    // Proof: removing Dash's production `@typescript-eslint/no-restricted-imports` override let
    // claims.ts import the fixture helper without a diagnostic (2026-10-11).
    for (const path of [
      'apps/twilight-structure/twilight-dash/cli/src/authority/claims.ts',
      'apps/twilight-structure/twilight-dash/cli/src/authority/testing/open-or-bootstrap.ts',
    ]) {
      expect(await ruleIds(path, helperImport), path).toContain(
        '@typescript-eslint/no-restricted-imports',
      );
    }
    expect(
      await ruleIds(
        'apps/twilight-structure/twilight-dash/cli/src/cli.ts',
        "import { openOrBootstrapAuthority } from './authority/testing/open-or-bootstrap';",
      ),
    ).toContain('@typescript-eslint/no-restricted-imports');
    expect(
      await ruleIds(
        'apps/twilight-structure/twilight-dash/cli/src/authority/claims.db.test.ts',
        helperImport,
      ),
    ).not.toContain('@typescript-eslint/no-restricted-imports');
  }, 30_000);

  it('lets Navigator reach exactly the Burokrat and WBS record contracts', async () => {
    const navigatorPath = 'apps/twilight-structure/twilight-navigator/cli/src/plan-reference.ts';
    const peerPath = 'apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts';
    const navigatorOptions = boundaryOf(await lint.calculateConfigForFile(navigatorPath))[1];
    const peerOptions = boundaryOf(await lint.calculateConfigForFile(peerPath))[1];
    if (!isRecord(navigatorOptions) || !isRecord(peerOptions)) {
      throw new Error('Navigator boundary options are malformed');
    }
    expect(navigatorOptions['allow']).toEqual([
      '^@twilight-burokrat/contracts$',
      '^@wbs/contracts$',
    ]);
    const withoutRecordAliases: Readonly<Record<string, unknown>> = {
      ...navigatorOptions,
      allow: [],
    };
    expect(withoutRecordAliases).toEqual(peerOptions);
    // Proof: widening the Navigator override's WBS entry to `^@wbs/` failed this test at the
    // exact allow-list assertion (2026-10-11); the sibling probes keep the remaining fences live.
    for (const sibling of ['@wbs/core', '@tools/fleet-plan', '@wbs/contracts/ws-frames']) {
      expect(await ruleIds(navigatorPath, `await import('${sibling}');`)).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
    expect(await ruleIds(peerPath, "await import('@twilight-burokrat/contracts');")).toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);

  it('rejects runtime packages and drivers from core and domain production', async () => {
    // Proof: before the core/domain production override existed, the Elysia
    // probe returned no `no-restricted-imports` diagnostic. Real uncached lint
    // targets then rejected Elysia, node:crypto, drizzle-orm and bun:sqlite at
    // their injected import lines (2026-09-10).
    for (const [path, source] of [
      ['libs/wbs/application/core/src/index.ts', "import 'elysia';"],
      ['libs/wbs/application/core/src/index.ts', "import 'drizzle-orm';"],
      ['libs/wbs/application/core/src/index.ts', "import 'bun:sqlite';"],
      ['libs/wbs/application/core/src/index.ts', "import 'jose';"],
      ['libs/wbs/domain/domain/src/index.ts', "import 'node:crypto';"],
    ] as const) {
      expect(await ruleIds(path, source), `${path}: ${source}`).toContain('no-restricted-imports');
    }
  }, 30_000);

  it('rejects ambient runtime defaults from core production', async () => {
    // Proof: before the global fence existed, `Bun.version` produced only
    // `no-unused-expressions`; this case failed because it did not contain
    // `no-restricted-globals` (2026-09-10).
    for (const source of [
      'Bun.version;',
      'process.cwd();',
      "fetch('https://example.invalid');",
      'setTimeout(() => undefined, 1);',
      'setInterval(() => undefined, 1);',
      "Buffer.from('x');",
    ]) {
      expect(await ruleIds('libs/wbs/application/core/src/index.ts', source), source).toContain(
        'no-restricted-globals',
      );
    }
  }, 30_000);

  it('rejects both spellings of globalThis fetch from core production', async () => {
    // Proof: before both selectors existed, the dot spelling produced only
    // `no-floating-promises`; the effective test failed on the absent
    // `no-restricted-syntax`. The computed spelling later failed the uncached
    // core lint target at column 24 (2026-09-10).
    for (const source of [
      "globalThis.fetch('https://example.invalid');",
      "globalThis['fetch']('https://example.invalid');",
    ]) {
      expect(await ruleIds('libs/wbs/application/core/src/index.ts', source), source).toContain(
        'no-restricted-syntax',
      );
    }
  }, 30_000);

  it('keeps browser adapters outside the application ring in production and tests', async () => {
    // Proof: without the combined browser-adapter constraint, the production
    // probe returned no boundary diagnostic. The same edge injected into the
    // tracked frontend test failed fe-01:lint with the combined-tag message,
    // proving the test override retains this runtime boundary (2026-09-10).
    for (const path of [
      'apps/wbs/fe-01/src/components/wbs/plan-completeness.ts',
      'apps/wbs/fe-01/src/components/wbs/plan-completeness.test.ts',
    ]) {
      expect(await ruleIds(path, "import '@wbs/core';"), path).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
  }, 30_000);

  it('rejects outer rings from domain production', async () => {
    // Proof: deleting the `ring:domain` constraint failed the effective-config
    // assertion on its exact missing object. Importing the non-circular,
    // isomorphic shared adapter supervisor protocol from tracked domain
    // production then failed the uncached domain lint target with “A project
    // tagged with \"ring:domain\" can only depend on libs tagged with
    // \"ring:domain\"” (2026-09-10).
    const config: unknown = await lint.calculateConfigForFile(
      'libs/wbs/domain/domain/src/index.ts',
    );
    const boundary = boundaryOf(config);
    const options = boundary[1];
    if (!isRecord(options) || !Array.isArray(options['depConstraints'])) {
      throw new Error('ESLint returned malformed domain boundary options');
    }
    expect(options['depConstraints']).toContainEqual({
      sourceTag: 'ring:domain',
      onlyDependOnLibsWithTags: ['ring:domain'],
    });
    expect(
      await ruleIds(
        'libs/wbs/domain/domain/src/index.ts',
        "import '@wbs/contracts/solver/supervisor-protocol';",
      ),
    ).toContain('@nx/enforce-module-boundaries');
  }, 30_000);

  it('rejects TypeBox across the repository', async () => {
    // Proof: deleting the repository-wide restriction made this tools/dev
    // production probe fail because `no-restricted-imports` was absent. The
    // same import in tracked tools/dev production failed its uncached lint
    // target with the ArkType diagnostic (2026-09-10).
    expect(
      await ruleIds('tools/dev/setup.ts', "import { Type } from '@sinclair/typebox'; void Type;"),
    ).toContain('no-restricted-imports');
  }, 30_000);

  it('permits bun:test only in core tests', async () => {
    // Proof: a temporary core test passed both core:lint and Bun (1 pass), then
    // its adjacent production sibling failed core:lint at the `bun:test`
    // import with `no-restricted-imports` (2026-09-10).
    expect(
      await ruleIds(
        'libs/wbs/application/core/src/ports/clock.test.ts',
        "import { describe } from 'bun:test'; describe('boundary', () => undefined);",
      ),
    ).not.toContain('no-restricted-imports');
    expect(await ruleIds('libs/wbs/application/core/src/index.ts', "import 'bun:test';")).toContain(
      'no-restricted-imports',
    );
  }, 30_000);

  it('applies the ring-only test exception to every tracked suffix and fixture', async () => {
    // Proof: before the runtime-only test override replaced the blanket `off`,
    // this case received severity 0 for `example.test.ts` instead of 2
    // (2026-09-10). With the scope constraints omitted from that replacement,
    // the new assertion failed because `scope:app` was absent. Importing
    // `@tools/compose` from config's tracked `define-config.test.ts` then
    // failed the uncached config lint target with “A project tagged with
    // \"scope:shared\" can only depend on libs tagged with \"scope:shared\"”.
    for (const path of [
      'libs/wbs/application/core/src/example.test.ts',
      'libs/wbs/application/core/src/example.test.tsx',
      'libs/wbs/application/core/src/example.spec.ts',
      'libs/wbs/application/core/src/example.property.test.ts',
      'libs/wbs/application/core/src/testing/example.ts',
    ]) {
      const config: unknown = await lint.calculateConfigForFile(path);
      const boundary = boundaryOf(config);
      expect(boundary[0], path).toBe(2);
      const options = boundary[1];
      if (!isRecord(options) || !Array.isArray(options['depConstraints'])) {
        throw new Error(`ESLint returned malformed boundary options for ${path}`);
      }
      expect(options['depConstraints'], path).toContainEqual({
        allSourceTags: ['ring:adapter', 'runtime:browser'],
        onlyDependOnLibsWithTags: ['ring:domain', 'runtime:browser'],
      });
      expect(options['depConstraints'], path).toContainEqual({
        sourceTag: 'scope:app',
        onlyDependOnLibsWithTags: ['scope:shared'],
      });
      expect(options['depConstraints'], path).toContainEqual({
        sourceTag: 'scope:shared',
        onlyDependOnLibsWithTags: ['scope:shared'],
      });
      expect(options['depConstraints'], path).not.toContainEqual(
        expect.objectContaining({ sourceTag: 'ring:application' }),
      );
    }
  });

  it('keeps generated product boundaries in production and every test override', async () => {
    for (const path of [
      'libs/wbs/application/core/src/index.ts',
      'libs/wbs/application/core/src/example.test.ts',
      'libs/wbs/application/core/src/testing/example.ts',
      'libs/wbs/adapters/store-memory/src/source.test.ts',
    ]) {
      const config: unknown = await lint.calculateConfigForFile(path);
      const boundary = boundaryOf(config);
      const options = boundary[1];
      if (!isRecord(options) || !Array.isArray(options['depConstraints'])) {
        throw new Error(`ESLint returned malformed boundary options for ${path}`);
      }
      expect(options['depConstraints'], path).toContainEqual({
        sourceTag: 'product:wbs',
        onlyDependOnLibsWithTags: ['product:wbs', 'product:shared'],
      });
      // The sole `scope:infra` rule is the generated one, at the production `nxRules` site
      // and in every test override alike: a product-less tool reaches infra and the shared
      // product, never another product's `scope:shared` library.
      // Proof: restoring the old `{ sourceTag: 'scope:infra', onlyDependOnLibsWithTags:
      // ['scope:shared', 'scope:infra'] }` entry in `scopeConstraints` failed this case on
      // `libs/wbs/application/core/src/index.ts` with `Expected - 0 · Received + 7`, the
      // second infra entry. While this check sat in the test-override case above, that
      // production path went unchecked and the duplicate passed (2026-09-15).
      expect(
        options['depConstraints'].filter(
          (constraint: unknown) =>
            isRecord(constraint) && constraint['sourceTag'] === 'scope:infra',
        ),
        path,
      ).toEqual([
        { sourceTag: 'scope:infra', onlyDependOnLibsWithTags: ['scope:infra', 'product:shared'] },
      ]);
    }
  });

  it('names exactly the two pending infra-to-product exceptions and each is still used', async () => {
    // Production and test alike: the generic test override carries its own `allow: []`, so the
    // tools block only reaches the supervisor tests while it follows that override.
    for (const path of [
      'tools/tool-remote-scripts/src/lib/docker.ts',
      'tools/tool-remote-scripts/src/lib/solver-supervisor-channel.test.ts',
    ]) {
      const config: unknown = await lint.calculateConfigForFile(join(workspace, path));
      const options = boundaryOf(config)[1];
      if (!isRecord(options) || !Array.isArray(options['allow'])) {
        throw new Error(`ESLint returned malformed boundary options for ${path}`);
      }
      const named = options['allow'].filter(
        (entry: unknown): entry is string => typeof entry === 'string',
      );
      // Proof: with the tools block's `allow` emptied, this case failed on
      // `Expected - 4 · Received + 1` — the two aliases against `[]`. Moving the block above the
      // generic test override left the `.test.ts` path with `[]` for the same failure
      // (2026-09-15).
      expect([...named].sort(), path).toEqual([...PENDING_INFRA_TO_PRODUCT_ALIASES]);
    }

    const tools = join(workspace, 'tools');
    const sources = await Promise.all(
      (await readdir(tools, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
        .map((entry) => readFile(join(entry.parentPath, entry.name), 'utf8')),
    );
    for (const entry of PENDING_INFRA_TO_PRODUCT_ALIASES) {
      const alias = specifierOf(entry);
      // Proof: an allow entry nobody imports is dead policy. Repointing the two tools/dev
      // corpus writers at a nonexistent alias failed this case by name —
      // `error: @wbs/domain · Expected: true · Received: false` (2026-09-15).
      expect(
        sources.some((source) => importsAlias(source, alias)),
        alias,
      ).toBe(true);
    }
  }, 30_000);

  it('excuses the named specifier alone and refuses its subpaths', async () => {
    // A bare `allow` entry is matched as an unanchored regular expression, so `@wbs/domain`
    // would excuse `@wbs/domain/workday` and every other subpath of it as well.
    // Proof: with the two entries in `eslint.config.js` spelled bare, the subpath import below
    // produced no boundary diagnostic and this case failed on `Expected to contain:
    // "@nx/enforce-module-boundaries" · Received: [ "@typescript-eslint/no-unused-vars",
    // "unused-imports/no-unused-imports" ]` (2026-09-16).
    const path = 'tools/tool-smoke/src/color.ts';
    expect(await ruleIds(path, "import { workday } from '@wbs/domain/workday';")).toContain(
      '@nx/enforce-module-boundaries',
    );
    expect(await ruleIds(path, "import { x } from '@wbs/domain';")).not.toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30_000);
});

describe('product lint policy discovery', () => {
  it('applies apps/<product>/eslint.product.mjs and refuses an unreadable one', async () => {
    const fixture = await createPolicyWorkspace();
    await writeFile(
      join(fixture, 'apps/probe/eslint.product.mjs'),
      "export default () => [{ files: ['apps/probe/**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: ['left-pad'] }] } }];\n",
    );
    await writeFile(join(fixture, 'apps/probe/app/src/main.ts'), "import 'left-pad';\n");
    const applied = await runLint(fixture, 'probe-app');
    // Proof: with `...productPolicies` dropped from the fixture's flat config — the state
    // before discovery existed — this uncached Nx lint exited 0 and failed here on
    // `Expected: 1 · Received: 0` (2026-09-15). The fixture calls the production
    // `readProductPolicies`, so every negative below runs the code the root config runs.
    expect(applied.code, applied.output).toBe(1);

    // Absent is the normal case, and the only failure discovery is allowed to pass over.
    await rm(join(fixture, 'apps/probe/eslint.product.mjs'));
    const absent = await runLint(fixture, 'probe-app');
    expect(absent.code, absent.output).toBe(0);

    await writeFile(join(fixture, 'apps/probe/eslint.product.mjs'), 'export default () => [];\n');
    await chmod(join(fixture, 'apps/probe/eslint.product.mjs'), 0o000);
    const unreadable = await runLint(fixture, 'probe-app');
    // Proof: replacing the rethrow in `product-policies.mjs` with an unconditional `continue` —
    // swallowing every import failure — made this same unreadable policy exit 0, failing on
    // `Expected: not 0 · Received: 0` (2026-09-15). Nx prefixes the child's streams onto its
    // own stdout, so the diagnostic is read from the merged output rather than from stderr.
    expect(unreadable.code, unreadable.output).not.toBe(0);
    // Pin the diagnostic, not merely the failure: any other way of breaking this lint would
    // otherwise keep the negative green with the rethrow gone.
    expect(unreadable.output, unreadable.output).toContain('cannot load product lint policy');
    expect(unreadable.output, unreadable.output).toContain('apps/probe/eslint.product.mjs');
  }, 90_000);

  it('applies a suite product policy at apps/<suite>/<product>/eslint.product.mjs', async () => {
    const fixture = await createPolicyWorkspace();
    await writeProject(fixture, 'apps/twilight-structure/probe/app', 'probe-suite-app', [
      'scope:app',
      'type:app',
      'runtime:bun',
      'ring:adapter',
      'product:probe',
    ]);
    await writeFile(
      join(fixture, 'apps/twilight-structure/probe/eslint.product.mjs'),
      "export default () => [{ files: ['apps/twilight-structure/probe/**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: ['left-pad'] }] } }];\n",
    );
    await writeFile(
      join(fixture, 'apps/twilight-structure/probe/app/src/main.ts'),
      "import 'left-pad';\n",
    );
    const applied = await runLint(fixture, 'probe-suite-app');
    expect(applied.code, applied.output).toBe(1);
    expect(applied.output, applied.output).toContain('no-restricted-imports');
  }, 90_000);

  it('refuses a policy in a suite directory itself', async () => {
    const fixture = await createPolicyWorkspace();
    const suitePolicy = join(fixture, 'apps/twilight-structure/eslint.product.mjs');
    await mkdir(dirname(suitePolicy), { recursive: true });
    await writeFile(suitePolicy, 'export default () => [];\n');
    const refused = await runLint(fixture, 'probe-app');
    expect(refused.code, refused.output).not.toBe(0);
    expect(refused.output, refused.output).toContain('sits in a suite directory');
    expect(refused.output, refused.output).toContain('apps/twilight-structure/eslint.product.mjs');
  }, 90_000);

  it('reads a libs directory named like a suite as a product', async () => {
    const fixture = await createPolicyWorkspace();
    await writeProject(fixture, 'libs/twilight-structure/probe', 'twilight-structure-probe', [
      'scope:shared',
      'ring:domain',
      'runtime:isomorphic',
      'product:twilight-structure',
    ]);
    await writeFile(
      join(fixture, 'libs/twilight-structure/eslint.product.mjs'),
      "export default () => [{ files: ['libs/twilight-structure/**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: ['left-pad'] }] } }];\n",
    );
    await writeFile(
      join(fixture, 'libs/twilight-structure/probe/src/index.ts'),
      "import 'left-pad';\n",
    );
    const applied = await runLint(fixture, 'twilight-structure-probe');
    expect(applied.code, applied.output).toBe(1);
    expect(applied.output, applied.output).toContain('no-restricted-imports');
    expect(applied.output, applied.output).not.toContain('sits in a suite directory');
  }, 90_000);

  it('refuses a policy that is not a function and one that returns no array', async () => {
    const fixture = await createPolicyWorkspace();
    const policy = join(fixture, 'apps/probe/eslint.product.mjs');

    // The shape Twilight Burokrat's `apps/twilight-structure/twilight-burokrat/eslint.product.mjs`
    // must not ship: the array a reader would reach for first, which the root config cannot hand
    // the shared constants to.
    await writeFile(policy, 'export default [];\n');
    const notAFunction = await runLint(fixture, 'probe-app');
    // Proof: with the `typeof loaded.default !== 'function'` check removed from
    // `product-policies.mjs`, this lint still failed but on `TypeError: loaded.default is not a
    // function`, so the `must default-export a function` assertion below failed instead
    // (2026-09-15).
    expect(notAFunction.code, notAFunction.output).not.toBe(0);
    expect(notAFunction.output, notAFunction.output).toContain(
      'must default-export a function of the shared constants',
    );
    expect(notAFunction.output, notAFunction.output).toContain('apps/probe/eslint.product.mjs');

    await writeFile(policy, 'export default () => ({ files: [] });\n');
    const notAnArray = await runLint(fixture, 'probe-app');
    // Proof: with the `Array.isArray(configs)` check removed from `product-policies.mjs`, this
    // lint failed on a raw `Spread syntax requires ...iterable[Symbol.iterator] to be a function`
    // instead, naming neither the contract nor the file, so both assertions below failed
    // (2026-09-15).
    expect(notAnArray.code, notAnArray.output).not.toBe(0);
    expect(notAnArray.output, notAnArray.output).toContain(
      'must return an array of flat-config objects',
    );
    expect(notAnArray.output, notAnArray.output).toContain('apps/probe/eslint.product.mjs');
  }, 90_000);

  it('refuses a policy whose function throws', async () => {
    const fixture = await createPolicyWorkspace();
    await writeFile(
      join(fixture, 'apps/probe/eslint.product.mjs'),
      "export default () => {\n  throw new Error('probe policy refuses to compose');\n};\n",
    );
    const throwing = await runLint(fixture, 'probe-app');
    // Proof: with `loaded.default(shared)` left unwrapped in `product-policies.mjs`, this lint
    // failed on the policy's own bare `Error: probe policy refuses to compose`, naming the file
    // only in a stack frame, so the assertion below failed on `Expected to contain: "cannot
    // evaluate product lint policy"` (2026-09-16).
    expect(throwing.code, throwing.output).not.toBe(0);
    expect(throwing.output, throwing.output).toContain('cannot evaluate product lint policy');
    expect(throwing.output, throwing.output).toContain('apps/probe/eslint.product.mjs');
  }, 90_000);

  it('refuses a policy whose own imports do not resolve', async () => {
    const fixture = await createPolicyWorkspace();
    await writeFile(
      join(fixture, 'apps/probe/eslint.product.mjs'),
      "import plugin from 'this-package-does-not-exist';\nexport default () => [plugin];\n",
    );
    const unresolved = await runLint(fixture, 'probe-app');
    // A present policy that names six plugin packages must not read as absent because one of
    // them is missing: absence is decided on the file, before the import.
    // Proof: with absence decided by `failure?.code === 'ERR_MODULE_NOT_FOUND'` from the import
    // instead of by `stat`, this lint exited 0 with every fence silently discarded, failing on
    // `Expected: not 0 · Received: 0` (2026-09-15).
    expect(unresolved.code, unresolved.output).not.toBe(0);
    expect(unresolved.output, unresolved.output).toContain('cannot load product lint policy');
    expect(unresolved.output, unresolved.output).toContain('apps/probe/eslint.product.mjs');
  }, 90_000);
});

const ACTIVATION_IMPORTS = [
  ['lib/edge-ownership.ts', ['@wbs/store-sqlite/backup', '@wbs/store-sqlite/sqlite-cleanup']],
  [
    'lib/dependency-activation-storage.ts',
    [
      '@wbs/contracts/dependency-runtime',
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/backup',
      '@wbs/store-sqlite/migration-set',
      '@wbs/store-sqlite/cross-work-package-dependency-activation',
    ],
  ],
  ['lib/complete-dependency-exclusion.ts', ['@wbs/contracts/dependency-runtime']],
  ['lib/dependency-activation-failure.ts', ['@wbs/contracts/dependency-runtime']],
  ['lib/dependency-activation-records.ts', ['@wbs/contracts/dependency-runtime']],
  ['lib/initial-handoff-graph.ts', ['@wbs/contracts/dependency-runtime']],
  [
    'lib/complete-dependency-exclusion.test.ts',
    ['@wbs/store-sqlite/db', '@wbs/store-sqlite/cross-work-package-dependency-activation'],
  ],
  [
    'lib/dependency-activation-storage.test.ts',
    [
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/cross-work-package-dependency-activation',
      '@wbs/store-sqlite/migration-set',
    ],
  ],
  [
    'fixtures/dependency-complete-activation.ts',
    ['@wbs/store-sqlite/migrate', '@wbs/store-sqlite/testing/catalogue-database'],
  ],
  [
    'lib/dependency-complete-fixture.test.ts',
    [
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/migrate-down',
      '@wbs/store-sqlite/testing/recovery-state',
    ],
  ],
] as const;

describe('source-bundled activation leaves', () => {
  async function readActivationMessages(path: string, source: string) {
    const boundary = boundaryOf(await lint.calculateConfigForFile(path));
    expect(boundary[0], `active Nx rule for ${path}`).toBe(2);
    const reports = await lint.lintText(source, { filePath: path });
    expect(reports, `one actual lint report for ${path}`).toHaveLength(1);
    const report = reports[0];
    expect(report.fatalErrorCount, `valid parser/config for ${path}`).toBe(0);
    expect(
      report.messages.filter((message) => message.fatal === true || message.ruleId === null),
      `no parser or setup diagnostics for ${path}`,
    ).toEqual([]);
    return report.messages.map((message) => message.ruleId);
  }

  for (const [alias, classifier] of [
    ['@wbs/store-sqlite/backup', 'isSnapshotCleanupUnknown'],
    ['@wbs/store-sqlite/sqlite-cleanup', 'isSqliteCleanupUnknown'],
  ]) {
    it(`owner admits only its exact ${alias} classifier import`, async () => {
      const path = 'tools/tool-remote-scripts/src/lib/edge-ownership.ts';
      const source = `import { ${classifier} } from '${alias}'; export { ${classifier} };`;
      expect(await readActivationMessages(path, source)).not.toContain(
        '@nx/enforce-module-boundaries',
      );
    }, 30000);

    it(`owner rejects broadened ${alias} classifier imports`, async () => {
      const path = 'tools/tool-remote-scripts/src/lib/edge-ownership.ts';
      for (const forbidden of [
        `${alias}/foreign`,
        `${alias}-extra`,
        `@wbs/store-sqlite/foreign${alias}`,
        relative(
          dirname(path),
          `libs/wbs/adapters/store-sqlite/src/${alias.slice('@wbs/store-sqlite/'.length)}.ts`,
        ),
        '@wbs/store-sqlite',
        '@wbs/store-sqlite/migrate',
      ]) {
        const source = `import * as Leaf from '${forbidden}'; export { Leaf };`;
        expect(await readActivationMessages(path, source), forbidden).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
      for (const foreign of [
        'tools/tool-remote-scripts/src/lib/docker.ts',
        'tools/tool-remote-scripts/src/lib/edge-ownership.test.ts',
        'tools/tool-remote-scripts/src/lib/complete-dependency-exclusion.ts',
        'tools/tool-smoke/src/color.ts',
      ]) {
        const source = `import { ${classifier} } from '${alias}'; export { ${classifier} };`;
        expect(await readActivationMessages(foreign, source), foreign).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
    }, 30000);
  }

  it('keeps every peer boundary option and only the exact needed activation edges', async () => {
    const peer = boundaryOf(
      await lint.calculateConfigForFile('tools/tool-remote-scripts/src/lib/docker.ts'),
    )[1];
    if (!isRecord(peer)) throw new Error('tools peer boundary options malformed');
    for (const [file, aliases] of ACTIVATION_IMPORTS) {
      const path = `tools/tool-remote-scripts/src/${file}`;
      const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
      if (!isRecord(options)) throw new Error('activation boundary options malformed');
      expect(options['allow'], file).toEqual([
        ...PENDING_INFRA_TO_PRODUCT_ALIASES,
        ...aliases.map((alias) => `^${alias}$`),
      ]);
      const retainedOptions: Readonly<Record<string, unknown>> = {
        ...options,
        allow: [...PENDING_INFRA_TO_PRODUCT_ALIASES],
      };
      expect(retainedOptions, file).toEqual(peer);
      const source = await readFile(join(workspace, path), 'utf8');
      if (file === 'lib/dependency-activation-storage.test.ts') {
        expect(
          await readActivationMessages(path, source),
          'actual owning storage test',
        ).not.toContain('@nx/enforce-module-boundaries');
        expect(
          await readActivationMessages(
            path,
            "import * as MigrationSet from '@wbs/store-sqlite/migration-set'; export { MigrationSet };",
          ),
          'actual runtime namespace import',
        ).not.toContain('@nx/enforce-module-boundaries');
      }
      for (const alias of aliases) {
        expect(importsAlias(source, alias), `${file} actually imports ${alias}`).toBe(true);
        expect(
          await ruleIds(path, `import type * as Leaf from '${alias}'; type Evidence = Leaf;`),
          `${file}:${alias}`,
        ).not.toContain('@nx/enforce-module-boundaries');
        expect(await ruleIds(path, `await import('${alias}');`), `${file}:${alias}`).not.toContain(
          '@nx/enforce-module-boundaries',
        );
      }
    }
  }, 30000);

  it('refuses barrels, siblings, foreign suffixes, relative paths and forward SQL outside the fixture', async () => {
    const forbidden = [
      '@wbs/store-sqlite',
      '@wbs/store-sqlite/source',
      '@wbs/store-sqlite/db/foreign',
      '@wbs/store-sqlite/db-extra',
      '@wbs/contracts',
      '@wbs/contracts/ws-frames',
      '@website/store-sqlite',
      '../../../../libs/wbs/adapters/store-sqlite/src/db',
    ];
    for (const [file, aliases] of ACTIVATION_IMPORTS) {
      const path = `tools/tool-remote-scripts/src/${file}`;
      for (const alias of forbidden)
        expect(await ruleIds(path, `await import('${alias}');`), `${file}:${alias}`).toContain(
          '@nx/enforce-module-boundaries',
        );
      if (file === 'lib/dependency-activation-storage.test.ts') {
        for (const alias of [
          '@wbs/store-sqlite/migration-set/foreign',
          '@wbs/store-sqlite/migration-set-extra',
          '@wbs/store-sqlite/foreign@wbs/store-sqlite/migration-set',
          '../../../../libs/wbs/adapters/store-sqlite/src/migration-set',
          '@wbs/store-sqlite',
          '@wbs/store-sqlite/migrate',
        ]) {
          for (const source of [
            `import * as Leaf from '${alias}'; export { Leaf };`,
            `await import('${alias}');`,
          ])
            expect(await readActivationMessages(path, source), `${file}:${alias}`).toContain(
              '@nx/enforce-module-boundaries',
            );
        }
      }
      if (!aliases.some((alias) => alias === '@wbs/store-sqlite/migrate'))
        expect(await ruleIds(path, "await import('@wbs/store-sqlite/migrate');"), file).toContain(
          '@nx/enforce-module-boundaries',
        );
      if (
        file.includes('records') ||
        file.includes('failure') ||
        file === 'lib/complete-dependency-exclusion.ts' ||
        file === 'lib/initial-handoff-graph.ts'
      )
        expect(await ruleIds(path, "await import('@wbs/store-sqlite/db');"), file).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
  }, 30000);

  // Proof: h2puni exceeded 30s. A controlled 32s delay reproduced the timeout
  // and the 60s allowance let all 90 assertions run with the same delay.
  it('does not grant any activation alias to another importer', async () => {
    const aliases = [...new Set(ACTIVATION_IMPORTS.flatMap(([, aliases]) => [...aliases]))];
    for (const path of [
      'tools/tool-remote-scripts/src/lib/docker.ts',
      'tools/tool-remote-scripts/src/lib/dependency-complete-activation.ts',
      'tools/tool-remote-scripts/src/fixtures/source-dev.ts',
      'tools/tool-remote-scripts/src/lib/dependency-capability.test.ts',
      'tools/tool-smoke/src/color.ts',
      'libs/shared/adapters/ui-core-01/src/index.ts',
      'libs/wbs/domain/domain/src/index.ts',
    ]) {
      for (const alias of aliases)
        expect(await ruleIds(path, `await import('${alias}');`), `${path}:${alias}`).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
    for (const path of [
      'tools/tool-remote-scripts/src/lib/complete-dependency-exclusion.test.ts',
      'tools/tool-remote-scripts/src/lib/dependency-capability.test.ts',
    ]) {
      for (const source of [
        "import * as MigrationSet from '@wbs/store-sqlite/migration-set'; export { MigrationSet };",
        "await import('@wbs/store-sqlite/migration-set');",
      ])
        expect(await readActivationMessages(path, source), `${path}:migration-set only`).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
  }, 60_000);

  it('keeps activation record imports type-only', async () => {
    const path = 'tools/tool-remote-scripts/src/lib/dependency-activation-records.ts';
    expect(
      await ruleIds(
        path,
        "import type { DependencyActivationReceipt } from '@wbs/contracts/dependency-runtime';\n\nexport type Receipt = DependencyActivationReceipt;\n",
      ),
    ).toEqual([]);
    expect(
      await ruleIds(
        path,
        "import { parseDependencyReceipt } from '@wbs/contracts/dependency-runtime'; void parseDependencyReceipt;",
      ),
    ).toContain('@typescript-eslint/no-restricted-imports');
    expect(await ruleIds(path, "await import('@wbs/contracts/dependency-runtime');")).toContain(
      'no-restricted-syntax',
    );
    const annotation = await ruleIds(
      path,
      "type Receipt = import('@wbs/contracts/dependency-runtime').DependencyActivationReceipt;",
    );
    expect(annotation).not.toContain('no-restricted-syntax');
    expect(annotation).not.toContain('@nx/enforce-module-boundaries');
  }, 30000);
});

const MIGRATION_WORKER = 'tools/tool-remote-scripts/rehearsals/source-stageb-migration-worker.ts';
const MIGRATION_PARENT = 'tools/tool-remote-scripts/rehearsals/source-stageb-fixture.ts';

// Only this virtual pathname lacks a TS project; its syntax-only parser retains the real Nx rule.
const VIRTUAL_WORKER =
  'tools/tool-remote-scripts/rehearsals/source-stageb-migration-worker-extra.ts';
const workerLint = new ESLint({
  cwd: workspace,
  overrideConfig: {
    files: [VIRTUAL_WORKER],
    ...tseslint.configs.disableTypeChecked,
  },
});
const MIGRATION_IMPORTS = [
  ['@wbs/store-sqlite/migrate', 'runMigrations'],
  ['@wbs/store-sqlite/migration-set', 'captureAppliedMigrationSet'],
] as const;

/** Refuses setup failures before interpreting the actual boundary diagnostics. */
async function workerBoundaryMessages(path: string, source: string) {
  const boundary = boundaryOf(await lint.calculateConfigForFile(path));
  expect(boundary[0], path).toBe(2);
  expect(await lint.isPathIgnored(path), path).toBe(false);
  const consumer = path === VIRTUAL_WORKER ? workerLint : lint;
  const reports = await consumer.lintText(source, { filePath: path });
  expect(reports, path).toHaveLength(1);
  const report = reports[0];
  expect(report.fatalErrorCount, JSON.stringify(report.messages)).toBe(0);
  expect(
    report.messages.filter((message) => message.ruleId === null),
    JSON.stringify(report.messages),
  ).toEqual([]);
  return report.messages.filter((message) => message.ruleId === '@nx/enforce-module-boundaries');
}

function runtimeImport(alias: string, symbol = 'ImportedLeaf') {
  return `import { ${symbol} } from '${alias}';\nconsole.log(${symbol});`;
}

describe('fixed source migration worker boundary', () => {
  // Proof: disabling only worker buildable enforcement failed full peer-option equality.
  it('retains the complete production options and exactly four live aliases', async () => {
    const peerBoundary = boundaryOf(
      await lint.calculateConfigForFile('tools/tool-remote-scripts/src/lib/docker.ts'),
    );
    const workerBoundary = boundaryOf(await lint.calculateConfigForFile(MIGRATION_WORKER));
    const peerOptions = peerBoundary[1];
    const workerOptions = workerBoundary[1];
    if (!isRecord(peerOptions) || !isRecord(workerOptions))
      throw new Error('migration worker boundary options are malformed');
    expect(workerBoundary[0]).toBe(2);
    expect(workerBoundary[0]).toBe(peerBoundary[0]);
    expect(workerOptions['allow']).toEqual([
      ...PENDING_INFRA_TO_PRODUCT_ALIASES,
      '^@wbs/store-sqlite/migrate$',
      '^@wbs/store-sqlite/migration-set$',
    ]);
    const retainedOptions: Readonly<Record<string, unknown>> = {
      ...workerOptions,
      allow: [...PENDING_INFRA_TO_PRODUCT_ALIASES],
    };
    expect(retainedOptions).toEqual(peerOptions);
    const source = await readFile(join(workspace, MIGRATION_WORKER), 'utf8');
    for (const [alias, symbol] of MIGRATION_IMPORTS)
      expect(source.split('\n')).toContain(`import { ${symbol} } from '${alias}';`);
  }, 30_000);

  // Proof: omitting the override or either leaf produced the actual Nx non-buildable diagnostic.
  for (const [alias, symbol] of MIGRATION_IMPORTS)
    it(`admits the actual runtime ${alias} import at the fixed worker`, async () => {
      expect(await workerBoundaryMessages(MIGRATION_WORKER, runtimeImport(alias, symbol))).toEqual(
        [],
      );
    }, 30_000);

  // Proof: separate leading/trailing-anchor faults for both leaves admitted their prefix/suffix
  // probes. Adding the barrel also failed; removing only the infra fence still hit buildable
  // enforcement, while removing both admitted the barrel and failed this real consumer.
  it('refuses exact forbidden specifiers at the worker', async () => {
    const forbidden = [
      '@wbs/store-sqlite',
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/backup',
      '@wbs/store-sqlite/source',
      '@wbs/store-sqlite/cross-work-package-dependency-activation',
      ...MIGRATION_IMPORTS.flatMap(([alias]) => [
        `${alias}/foreign`,
        `${alias}-extra`,
        `@wbs/store-sqlite/foreign${alias}`,
      ]),
      '../../../libs/wbs/adapters/store-sqlite/src/migrate',
      '../../../libs/wbs/adapters/store-sqlite/src/migration-set',
    ];
    for (const alias of forbidden)
      for (const source of [runtimeImport(alias), `await import('${alias}');`]) {
        const messages = await workerBoundaryMessages(MIGRATION_WORKER, source);
        expect(messages, alias).not.toHaveLength(0);
        expect(
          messages.every((message) => message.line === 1),
          alias,
        ).toBe(true);
      }
  }, 30_000);

  // Proof: broadening only the worker importer to rehearsals/*.ts admitted the real builder.
  it('refuses both leaves for every neighboring importer', async () => {
    for (const path of [
      'tools/tool-remote-scripts/rehearsals/source-stageb-builder.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture.test.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture-bootstrap.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-migration-worker-extra.ts',
      'tools/tool-remote-scripts/src/lib/docker.ts',
      'tools/tool-smoke/src/color.ts',
      'libs/wbs/domain/domain/src/index.ts',
      'libs/shared/adapters/ui-core-01/src/index.ts',
    ])
      for (const [alias, symbol] of MIGRATION_IMPORTS) {
        if (path === MIGRATION_PARENT && alias === '@wbs/store-sqlite/migration-set') continue;
        expect(
          await workerBoundaryMessages(path, runtimeImport(alias, symbol)),
          `${path}:${alias}`,
        ).not.toHaveLength(0);
      }
  }, 30_000);

  // Proof: adding migrate to the existing storage allowance admitted its runtime import.
  it('keeps production activation sources outside forward SQL', async () => {
    for (const path of [
      'tools/tool-remote-scripts/src/lib/dependency-activation-storage.ts',
      'tools/tool-remote-scripts/src/lib/complete-dependency-exclusion.ts',
      'tools/tool-remote-scripts/src/lib/dependency-activation-failure.ts',
      'tools/tool-remote-scripts/src/lib/dependency-activation-records.ts',
    ])
      for (const source of [
        runtimeImport('@wbs/store-sqlite/migrate', 'runMigrations'),
        "await import('@wbs/store-sqlite/migrate');",
      ])
        expect(await workerBoundaryMessages(path, source), path).not.toHaveLength(0);
  }, 30_000);
});

describe('fixed source parent ledger boundary', () => {
  it('retains complete production options and only the live capture alias', async () => {
    const peer = boundaryOf(
      await lint.calculateConfigForFile('tools/tool-remote-scripts/src/lib/docker.ts'),
    );
    const parent = boundaryOf(await lint.calculateConfigForFile(MIGRATION_PARENT));
    const options = parent[1];
    const peerOptions = peer[1];
    if (!isRecord(options) || !isRecord(peerOptions))
      throw new Error('parent ledger boundary options are malformed');
    expect(parent[0]).toBe(2);
    expect(options['allow']).toEqual([
      ...PENDING_INFRA_TO_PRODUCT_ALIASES,
      '^@wbs/store-sqlite/migration-set$',
    ]);
    const retainedOptions: Readonly<Record<string, unknown>> = {
      ...options,
      allow: [...PENDING_INFRA_TO_PRODUCT_ALIASES],
    };
    expect(retainedOptions).toEqual(peerOptions);
    const source = await readFile(join(workspace, MIGRATION_PARENT), 'utf8');
    expect(source.split('\n')).toContain(
      "import { captureAppliedMigrationSet } from '@wbs/store-sqlite/migration-set';",
    );
    expect(source).toMatch(/^\s*(?:const|let)\s+\w+\s*=\s*captureAppliedMigrationSet\(/m);
  }, 30_000);

  // Proof: removing only the parent allowance produced the actual Nx non-buildable diagnostic.
  it('admits the actual runtime capture import at the fixed parent', async () => {
    expect(
      await workerBoundaryMessages(
        MIGRATION_PARENT,
        runtimeImport('@wbs/store-sqlite/migration-set', 'captureAppliedMigrationSet'),
      ),
    ).toEqual([]);
  }, 30_000);

  // Proof: separate leading/trailing-anchor faults admitted graph-resolved prefix/suffix
  // probes; adding parent migrate admitted forward SQL. Each fault failed this consumer.
  it('refuses parent forward SQL and other forbidden specifiers', async () => {
    for (const alias of [
      '@wbs/store-sqlite/migrate',
      '@wbs/store-sqlite',
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/backup',
      '@wbs/store-sqlite/source',
      '@wbs/store-sqlite/cross-work-package-dependency-activation',
      '@wbs/store-sqlite/migration-set/foreign',
      '@wbs/store-sqlite/migration-set-extra',
      '@wbs/store-sqlite/foreign@wbs/store-sqlite/migration-set',
      '../../../libs/wbs/adapters/store-sqlite/src/migrate',
      '../../../libs/wbs/adapters/store-sqlite/src/migration-set',
    ])
      for (const source of [runtimeImport(alias), `await import('${alias}');`])
        expect(await workerBoundaryMessages(MIGRATION_PARENT, source), alias).not.toHaveLength(0);
  }, 30_000);

  // Proof: widening only the parent importer to rehearsals/*.ts admitted the real builder.
  it('refuses capture in every unauthorized parent neighbor', async () => {
    for (const path of [
      'tools/tool-remote-scripts/rehearsals/source-stageb-builder.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture-bootstrap.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture.test.ts',
      'tools/tool-remote-scripts/rehearsals/source-stageb-fixture-bootstrap.test.ts',
      'tools/tool-remote-scripts/src/lib/docker.ts',
      'tools/tool-smoke/src/color.ts',
      'libs/wbs/domain/domain/src/index.ts',
    ])
      expect(
        await workerBoundaryMessages(
          path,
          runtimeImport('@wbs/store-sqlite/migration-set', 'captureAppliedMigrationSet'),
        ),
        path,
      ).not.toHaveLength(0);
  }, 30_000);
});

describe('recovery dispatch exact consumer boundaries', () => {
  const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
  const harness = '../../../../../../wbs/be-01/src/testing/organization-harness';
  const consumers = [
    ['dispatch-recovery.ts', ['@wbs/contracts']],
    ['testing/recovery-dispatch-contract.ts', ['@wbs/contracts', '@twilight-burokrat/contracts']],
    ['testing/recovery-receiver.ts', ['@wbs/contracts', harness]],
  ] as const;
  for (const [name, aliases] of consumers) {
    it(
      name + ' admits actual imports and denies sibling alias and relative bypass',
      async () => {
        const path = root + name;
        const source = await readFile(join(workspace, path), 'utf8');
        for (const alias of aliases) expect(importsAlias(source, alias)).toBe(true);
        const [actual] = await lint.lintText(source, { filePath: path });
        expect(actual.fatalErrorCount).toBe(0);
        expect(actual.messages.map((message) => message.ruleId)).not.toContain(
          '@nx/enforce-module-boundaries',
        );
        expect(actual.messages.map((message) => message.ruleId)).not.toContain(
          '@typescript-eslint/no-restricted-imports',
        );
        for (const alias of [
          '@wbs/store-memory',
          '@twilight-burokrat/judge',
          '@wbs/contracts/solver/supervisor-protocol',
          relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
        ]) {
          const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
            filePath: path,
          });
          expect(denial.fatalErrorCount).toBe(0);
          expect(denial.messages.map((message) => message.ruleId)).toContain(
            '@nx/enforce-module-boundaries',
          );
        }
      },
      30000,
    );
  }
  // Proof: POLICY-R5 R05 admitted the resolved production auth path under Nx only;
  // its exact Nx denial failed. T01/T02 removed/widened only the helper predicate;
  // T03 widened only Nx relative access. Each independent calendar assertion failed.
  it('receiver admits exact reboot fixtures while auth and unrelated helpers remain denied elsewhere', async () => {
    const receiver = root + 'testing/recovery-receiver.ts';
    const production = root + 'dispatch-recovery.ts';
    const auth = relative(dirname(production), 'apps/wbs/be-01/src/testing/auth-fixture');
    await readFile(join(workspace, dirname(production), auth + '.ts'), 'utf8');
    const [denial] = await lint.lintText(
      'import { TEST_JWT_KEY } from ' + JSON.stringify(auth) + '; void TEST_JWT_KEY;',
      { filePath: production },
    );
    expect(denial.fatalErrorCount).toBe(0);
    expect(
      denial.messages.map((message) => message.ruleId),
      'POLICY-R5 production auth helper',
    ).toContain('@typescript-eslint/no-restricted-imports');
    expect(
      denial.messages.map((message) => message.ruleId),
      'POLICY-R5 production auth Nx',
    ).toContain('@nx/enforce-module-boundaries');
    expect(
      denial.messages.map(({ ruleId, messageId, message }) => ({ ruleId, messageId, message })),
    ).toContainEqual({
      ruleId: '@nx/enforce-module-boundaries',
      messageId: 'noRelativeOrAbsoluteImportsAcrossLibraries',
      message:
        'Projects cannot be imported by a relative or absolute path, and must begin with a npm scope',
    });
    expect(denial.messages.map((message) => message.messageId)).not.toContain(
      'noRelativeOrAbsoluteExternals',
    );
    const calendar = relative(
      dirname(receiver),
      'apps/wbs/be-01/src/testing/calendar-marker-fixture',
    );
    await readFile(join(workspace, dirname(receiver), calendar + '.ts'), 'utf8');
    const [unlisted] = await lint.lintText(
      'import * as Fixture from ' + JSON.stringify(calendar) + '; void Fixture;',
      { filePath: receiver },
    );
    expect(unlisted.fatalErrorCount).toBe(0);
    expect(
      unlisted.messages.map((message) => message.ruleId),
      'POLICY-R5 calendar helper',
    ).toContain('@typescript-eslint/no-restricted-imports');
    expect(
      unlisted.messages.map((message) => message.ruleId),
      'POLICY-R5 calendar Nx',
    ).toContain('@nx/enforce-module-boundaries');
    expect(
      unlisted.messages.map(({ ruleId, messageId, message }) => ({ ruleId, messageId, message })),
    ).toContainEqual({
      ruleId: '@nx/enforce-module-boundaries',
      messageId: 'noRelativeOrAbsoluteImportsAcrossLibraries',
      message:
        'Projects cannot be imported by a relative or absolute path, and must begin with a npm scope',
    });
    expect(unlisted.messages.map((message) => message.messageId)).not.toContain(
      'noRelativeOrAbsoluteExternals',
    );
    const [typebox] = await lint.lintText("import { Type } from '@sinclair/typebox'; void Type;", {
      filePath: receiver,
    });
    expect(typebox.fatalErrorCount).toBe(0);
    expect(typebox.messages.map((message) => message.ruleId)).toContain('no-restricted-imports');
    for (const peer of ['plan-execution.ts', 'dispatch-turn.ts', 'dispatch-recovery.ts']) {
      for (const alias of [harness, '@twilight-burokrat/contracts']) {
        const [blocked] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
          filePath: root + peer,
        });
        expect(blocked.fatalErrorCount).toBe(0);
        expect(blocked.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
      if (peer !== 'dispatch-recovery.ts') {
        const [blocked] = await lint.lintText("await import('@wbs/contracts');", {
          filePath: root + peer,
        });
        expect(blocked.fatalErrorCount).toBe(0);
        expect(blocked.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      }
    }
  }, 30000);
});

describe('Dash write value contract boundaries', () => {
  const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
  for (const name of ['write-records.ts', 'plan-writes.test.ts', 'testing/write-fixture.ts']) {
    it(
      name + ' admits only its exact public contract alias with inherited fences',
      async () => {
        const path = root + name;
        const source = await readFile(join(workspace, path), 'utf8');
        expect(importsAlias(source, '@wbs/contracts')).toBe(true);
        const [admission] = await lint.lintText(source, { filePath: path });
        expect(admission.fatalErrorCount).toBe(0);
        expect(admission.messages.map((message) => message.ruleId)).not.toContain(
          '@nx/enforce-module-boundaries',
        );
        const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
        const peerOptions = boundaryOf(
          await lint.calculateConfigForFile(
            root + (name.endsWith('.test.ts') ? 'plan-admission.test.ts' : 'plan-execution.ts'),
          ),
        )[1];
        if (!isRecord(options)) throw new Error('write contract policy malformed');
        for (const alias of [
          '@wbs/store-memory',
          '@wbs/contracts/solver/supervisor-protocol',
          '@twilight-burokrat/contracts',
          relative(
            dirname(join(workspace, path)),
            join(workspace, 'libs/wbs/domain/contracts/src/index.ts'),
          ),
        ]) {
          const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
            filePath: path,
          });
          expect(denial.fatalErrorCount).toBe(0);
          expect(denial.messages.map((message) => message.ruleId)).toContain(
            '@nx/enforce-module-boundaries',
          );
        }
        expect(options['allow']).toEqual(['^@wbs/contracts$']);
        const constrainedOptions: unknown = {
          ...options,
          allow: isRecord(peerOptions) ? peerOptions['allow'] : undefined,
        };
        expect(constrainedOptions).toEqual(peerOptions);
      },
      30_000,
    );
  }
  for (const name of [
    'write-codecs.ts',
    'plan-writes.ts',
    'write-codecs.test.ts',
    'plan-execution.ts',
  ]) {
    it(
      name + ' stays an unlisted peer',
      async () => {
        const [denial] = await lint.lintText("await import('@wbs/contracts');", {
          filePath: root + name,
        });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      },
      30_000,
    );
  }
});

describe('Dash write publication contract boundaries', () => {
  const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
  for (const name of ['build-write-request.ts', 'write-history.test.ts']) {
    it(
      name + ' admits only its exact public contract alias with inherited fences',
      async () => {
        const path = root + name;
        const source = await readFile(join(workspace, path), 'utf8');
        expect(importsAlias(source, '@wbs/contracts')).toBe(true);
        const [admission] = await lint.lintText(source, { filePath: path });
        expect(admission.fatalErrorCount).toBe(0);
        expect(admission.messages.map((message) => message.ruleId)).not.toContain(
          '@nx/enforce-module-boundaries',
        );
        const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
        const peerOptions = boundaryOf(
          await lint.calculateConfigForFile(
            root + (name.endsWith('.test.ts') ? 'plan-admission.test.ts' : 'plan-execution.ts'),
          ),
        )[1];
        if (!isRecord(options)) throw new Error('write contract policy malformed');
        for (const alias of [
          '@wbs/store-memory',
          '@wbs/contracts/solver/supervisor-protocol',
          '@twilight-burokrat/contracts',
          relative(
            dirname(join(workspace, path)),
            join(workspace, 'libs/wbs/domain/contracts/src/index.ts'),
          ),
        ]) {
          const [denial] = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
            filePath: path,
          });
          expect(denial.fatalErrorCount).toBe(0);
          expect(denial.messages.map((message) => message.ruleId)).toContain(
            '@nx/enforce-module-boundaries',
          );
        }
        expect(options['allow']).toEqual(['^@wbs/contracts$']);
        const constrainedOptions: unknown = {
          ...options,
          allow: isRecord(peerOptions) ? peerOptions['allow'] : undefined,
        };
        expect(constrainedOptions).toEqual(peerOptions);
      },
      30_000,
    );
  }
  for (const name of [
    'write-history.ts',
    'build-write-request.test.ts',
    'testing/write-store-contract.ts',
    'plan-execution.ts',
  ]) {
    it(
      name + ' stays an unlisted peer',
      async () => {
        const [denial] = await lint.lintText("await import('@wbs/contracts');", {
          filePath: root + name,
        });
        expect(denial.fatalErrorCount).toBe(0);
        expect(denial.messages.map((message) => message.ruleId)).toContain(
          '@nx/enforce-module-boundaries',
        );
      },
      30_000,
    );
  }
});

describe('Task3 exact write recovery policy', () => {
  const root = 'apps/twilight-structure/twilight-dash/cli/src/runs/';
  const receiver = root + 'testing/recovery-receiver.ts';
  const prefix = '../../../../../../wbs/be-01/src/';
  const aliases = [
    '@wbs/store-sqlite',
    '@wbs/observability',
    prefix + 'app',
    prefix + 'boot',
    prefix + 'repository/migrate',
    prefix + 'testing/auth-fixture',
    prefix + 'testing/machine-grant-fixture',
    prefix + 'testing/organization-limits-fixture',
  ];
  // Proof: POLICY-R5 A01–A07 and H01–H03 removed one admission dependency at a time;
  // the corresponding actual-source Nx/helper assertion failed with zero fatal errors.
  it('receiver actual source admits only exact owned reboot imports', async () => {
    const source = await readFile(join(workspace, receiver), 'utf8');
    for (const alias of aliases) expect(importsAlias(source, alias), alias).toBe(true);
    const [actual] = await lint.lintText(source, { filePath: receiver });
    expect(actual.fatalErrorCount).toBe(0);
    expect(
      actual.messages.map((message) => message.ruleId),
      'POLICY-R5 receiver actual Nx admission',
    ).not.toContain('@nx/enforce-module-boundaries');
    expect(
      actual.messages.map((message) => message.ruleId),
      'POLICY-R5 receiver actual helper admission',
    ).not.toContain('@typescript-eslint/no-restricted-imports');
    const options = boundaryOf(await lint.calculateConfigForFile(receiver))[1];
    const peerOptions = boundaryOf(
      await lint.calculateConfigForFile(root + 'plan-execution.ts'),
    )[1];
    if (!isRecord(options) || !isRecord(peerOptions)) throw new Error('receiver policy malformed');
    expect(options['allow']).toEqual([
      '^@wbs/contracts$',
      '^@wbs/store-sqlite$',
      '^@wbs/observability$',
      ...[
        'app',
        'boot',
        'repository/migrate',
        'testing/organization-harness',
        'testing/auth-fixture',
        'testing/machine-grant-fixture',
        'testing/organization-limits-fixture',
      ].map((path) => '^' + prefix.replaceAll('.', '\\.') + path + '$'),
    ]);
    const constrainedOptions: unknown = { ...options, allow: peerOptions['allow'] };
    expect(constrainedOptions).toEqual(peerOptions);
  }, 30000);
  // Proof: POLICY-R5 R01/R02 widened alias/subpath access; the real-target denials failed.
  it('receiver denies real sibling subpath and relative bypasses', async () => {
    for (const [label, alias, target] of [
      ['alias', '@wbs/store-memory', 'libs/wbs/adapters/store-memory/src/index.ts'],
      [
        'subpath',
        '@wbs/contracts/solver/supervisor-protocol',
        'libs/wbs/adapters/solver-supervisor-protocol/src/index.ts',
      ],
      [
        'relative',
        relative(dirname(receiver), 'libs/wbs/adapters/store-sqlite/src/index.ts'),
        'libs/wbs/adapters/store-sqlite/src/index.ts',
      ],
    ]) {
      await readFile(join(workspace, target), 'utf8');
      const [denied] = await lint.lintText(
        'import * as Forbidden from ' + JSON.stringify(alias) + '; void Forbidden;',
        { filePath: receiver },
      );
      expect(denied.fatalErrorCount).toBe(0);
      expect(
        denied.messages.map((message) => message.ruleId),
        'POLICY-R5 receiver denies ' + label,
      ).toContain('@nx/enforce-module-boundaries');
      expect(denied.messages.map((message) => message.messageId)).not.toContain(
        'noRelativeOrAbsoluteExternals',
      );
    }
  }, 30000);
  // Proof: POLICY-R5 R03/R04 added one real fixture/production peer selector; its denial failed.
  for (const alias of aliases)
    it(
      'receiver scope keeps the same reboot alias denied to sibling ' + alias,
      async () => {
        const text = 'import * as Fixture from ' + JSON.stringify(alias) + '; void Fixture;';
        const [allowed] = await lint.lintText(text, { filePath: receiver });
        expect(allowed.fatalErrorCount).toBe(0);
        expect(
          allowed.messages.map((message) => message.ruleId),
          'POLICY-R5 receiver admits Nx ' + alias,
        ).not.toContain('@nx/enforce-module-boundaries');
        expect(
          allowed.messages.map((message) => message.ruleId),
          'POLICY-R5 receiver admits helper ' + alias,
        ).not.toContain('@typescript-eslint/no-restricted-imports');
        const [denied] = await lint.lintText(text, { filePath: root + 'testing/fixtures.ts' });
        expect(denied.fatalErrorCount).toBe(0);
        expect(
          denied.messages.map((message) => message.ruleId),
          'POLICY-R5 receiver fixture peer ' + alias,
        ).toContain('@nx/enforce-module-boundaries');
        if (alias === '@wbs/store-sqlite' || alias === '@wbs/observability') {
          const production = root + 'dispatch-recovery.ts';
          await readFile(join(workspace, production), 'utf8');
          const [blocked] = await lint.lintText(text, { filePath: production });
          expect(blocked.fatalErrorCount).toBe(0);
          expect(
            blocked.messages.map((message) => message.ruleId),
            'POLICY-R5 receiver production peer ' + alias,
          ).toContain('@nx/enforce-module-boundaries');
        }
      },
      30000,
    );
  // Proof: POLICY-R5 A08–A11 removed each selector; C01–C20 widened one alias,
  // subpath, relative allowance or real peer selector. The named admission/denial
  // assertions failed with zero fatal errors (C03 corrected).
  for (const name of [
    'write-recovery-records.ts',
    'plan-recovery.ts',
    'plan-recovery-history.ts',
    'testing/write-recovery-contract.ts',
  ])
    it(
      name + ' admits actual public contract and denies private or sibling imports',
      async () => {
        const path = root + name;
        const [actual] = await lint.lintText(await readFile(join(workspace, path), 'utf8'), {
          filePath: path,
        });
        expect(actual.fatalErrorCount).toBe(0);
        expect(
          actual.messages.map((message) => message.ruleId),
          'POLICY-R5 actual contract admission ' + name,
        ).not.toContain('@nx/enforce-module-boundaries');
        for (const [label, alias, target] of [
          ['alias', '@wbs/store-memory', 'libs/wbs/adapters/store-memory/src/index.ts'],
          [
            'subpath',
            '@wbs/contracts/solver/supervisor-protocol',
            'libs/wbs/adapters/solver-supervisor-protocol/src/index.ts',
          ],
          [
            'relative',
            relative(dirname(path), 'libs/wbs/domain/contracts/src/index.ts'),
            'libs/wbs/domain/contracts/src/index.ts',
          ],
        ]) {
          await readFile(join(workspace, target), 'utf8');
          const [denied] = await lint.lintText(
            'import * as Forbidden from ' + JSON.stringify(alias) + '; void Forbidden;',
            {
              filePath: path,
            },
          );
          expect(denied.fatalErrorCount).toBe(0);
          expect(
            denied.messages.map((message) => message.ruleId),
            'POLICY-R5 contract denies ' + label + ' ' + name,
          ).toContain('@nx/enforce-module-boundaries');
          expect(denied.messages.map((message) => message.messageId)).not.toContain(
            'noRelativeOrAbsoluteExternals',
          );
        }
        for (const peer of ['plan-execution.ts', 'dispatch-turn.test.ts']) {
          await readFile(join(workspace, root + peer), 'utf8');
          const [denied] = await lint.lintText(
            "import * as Forbidden from '@wbs/contracts'; void Forbidden;",
            { filePath: root + peer },
          );
          expect(denied.fatalErrorCount).toBe(0);
          expect(
            denied.messages.map((message) => message.ruleId),
            'POLICY-R5 contract peer ' + peer + ' ' + name,
          ).toContain('@nx/enforce-module-boundaries');
        }
        const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
        const peerOptions = boundaryOf(
          await lint.calculateConfigForFile(root + 'plan-execution.ts'),
        )[1];
        if (!isRecord(options) || !isRecord(peerOptions))
          throw new Error('write recovery policy malformed');
        expect(options['allow']).toEqual(['^@wbs/contracts$']);
        const constrainedOptions: unknown = { ...options, allow: peerOptions['allow'] };
        expect(constrainedOptions).toEqual(peerOptions);
      },
      30000,
    );
});

it('Dash API recovery fixture reaches only accepted binding contracts', async () => {
  const path =
    'apps/twilight-structure/twilight-dash/cli/src/runs/testing/api-recovery-contract.ts';
  const peer =
    'apps/twilight-structure/twilight-dash/cli/src/runs/testing/execution-history-contract.ts';
  async function checkImport(target: string, alias: string) {
    const reports = await lint.lintText('await import(' + JSON.stringify(alias) + ');', {
      filePath: target,
    });
    const report = reports.at(0);
    if (report === undefined) throw new Error('API recovery import report missing');
    expect(report.fatalErrorCount, target + ' ' + alias + ' parses').toBe(0);
    return report.messages.map((message) => message.ruleId);
  }
  expect(
    await checkImport(path, '@twilight-burokrat/contracts'),
    'exact fixture admission',
  ).not.toContain('@nx/enforce-module-boundaries');
  for (const alias of [
    '@twilight-burokrat/judge',
    '@wbs/contracts',
    relative(dirname(path), 'apps/twilight-structure/twilight-burokrat/cli/src/contracts/index.ts'),
  ])
    expect(await checkImport(path, alias), 'fixture denies ' + alias).toContain(
      '@nx/enforce-module-boundaries',
    );
  await readFile(join(workspace, peer), 'utf8');
  expect(
    await checkImport(peer, '@twilight-burokrat/contracts'),
    'unlisted fixture peer',
  ).toContain('@nx/enforce-module-boundaries');
  const options = boundaryOf(await lint.calculateConfigForFile(path))[1];
  if (!isRecord(options)) throw new Error('API recovery fixture policy malformed');
  expect(options['allow']).toEqual(['^@twilight-burokrat/contracts$']);
  const source = await readFile(join(workspace, path), 'utf8');
  // Synthetic real-path imports leave virtual snapshots; isolate the actual-source oracle.
  // Proof: removing this reset gave seven peer passes and this failure; restoring gave eight passes.
  clearCaches();
  const reports = await lint.lintText(source, { filePath: path });
  const actual = reports.at(0);
  if (actual === undefined) throw new Error('API recovery source lint report missing');
  expect(actual.fatalErrorCount).toBe(0);
  expect(actual.messages).toEqual([]);
}, 60_000);

it('durable-contract evidence retains typed lint without admitting sibling paths', async () => {
  const path =
    'openspec/changes/cross-project-dependencies/evidence/task-7-durable-contracts/canonical-properties.ts';
  const typedPath = 'tools/tool-devsync/src/adr-index.test.ts';
  const typed = (
    await lint.lintText(await readFile(join(workspace, typedPath), 'utf8'), { filePath: typedPath })
  ).at(0);
  if (typed === undefined) throw new Error('Typed-prefix lint report missing');
  expect(typed.fatalErrorCount).toBe(0);
  expect(typed.messages).toEqual([]);
  const source = await readFile(join(workspace, path), 'utf8');
  const canonical = (await lint.lintText(source, { filePath: path })).at(0);
  if (canonical === undefined) throw new Error('Canonical evidence lint report missing');
  expect(canonical.fatalErrorCount).toBe(0);
  expect(canonical.messages).toEqual([]);
  const floating = (await lint.lintText(source + '\nPromise.resolve();\n', { filePath: path })).at(
    0,
  );
  if (floating === undefined) throw new Error('Floating promise lint report missing');
  expect(floating.fatalErrorCount).toBe(0);
  expect(floating.messages.map((message) => message.ruleId)).toContain(
    '@typescript-eslint/no-floating-promises',
  );
  const readProjectService = (configuration: unknown): unknown => {
    if (!isRecord(configuration)) throw new Error('Evidence lint configuration missing');
    const languageOptions = configuration['languageOptions'];
    if (!isRecord(languageOptions)) throw new Error('Evidence lint language options missing');
    const parserOptions = languageOptions['parserOptions'];
    if (!isRecord(parserOptions)) throw new Error('Evidence lint parser options missing');
    return parserOptions['projectService'];
  };
  const projectService = { allowDefaultProject: [path], defaultProject: 'tsconfig.base.json' };
  expect(readProjectService(await lint.calculateConfigForFile(path))).toEqual(projectService);
  const peer = path.replace('canonical-properties.ts', 'unlisted-properties.ts');
  expect(readProjectService(await lint.calculateConfigForFile(peer))).toEqual(projectService);
  const unlisted = (await lint.lintText(source, { filePath: peer })).at(0);
  if (unlisted === undefined) throw new Error('Unlisted evidence lint report missing');
  expect(unlisted.fatalErrorCount).toBe(1);
  expect(unlisted.messages.some((message) => message.message.includes('project service'))).toBe(
    true,
  );
}, 30_000);

describe('window report decoder import boundary', () => {
  const owner = 'tools/tool-remote-scripts/src/lib/rename-window.ts';
  const alias = '@wbs/contracts/window-backup-report';
  async function readWindowBoundaryMessages(path: string, source: string) {
    const reports = await lint.lintText(source, { filePath: path });
    expect(reports).toHaveLength(1);
    const report = reports[0];
    expect(report.fatalErrorCount).toBe(0);
    expect(
      report.messages.filter((message) => message.fatal === true || message.ruleId === null),
    ).toEqual([]);
    return report.messages.map((message) => message.ruleId);
  }
  it('admits the runtime full report decoder at the exact host owner', async () => {
    const source =
      "import {readWindowBackupReport} from '" + alias + "';export{readWindowBackupReport};";
    expect(await readWindowBoundaryMessages(owner, source)).not.toContain(
      '@nx/enforce-module-boundaries',
    );
  }, 30000);
  it('refuses actual resolvable window decoder siblings barrels adapter and relative bypasses', async () => {
    for (const target of [
      'tools/tool-remote-scripts/src/lib/docker.ts',
      'tools/tool-remote-scripts/src/lib/rename-window.test.ts',
      'tools/tool-smoke/src/color.ts',
    ]) {
      const source =
        "import {readWindowBackupReport} from '" + alias + "';export{readWindowBackupReport};";
      expect(await readWindowBoundaryMessages(target, source), target).toContain(
        '@nx/enforce-module-boundaries',
      );
    }
    for (const forbidden of [
      '@wbs/contracts/dependency-runtime',
      '@wbs/contracts/dependency-claim',
      '@wbs/contracts',
      '@wbs/store-sqlite',
      '@wbs/store-sqlite/db',
      '@wbs/store-sqlite/migrate',
      relative(dirname(owner), 'libs/wbs/domain/contracts/src/window-backup-report.ts'),
    ]) {
      for (const source of [
        "import * as Leaf from '" + forbidden + "';export{Leaf};",
        "await import('" + forbidden + "');",
      ])
        expect(await readWindowBoundaryMessages(owner, source), forbidden).toContain(
          '@nx/enforce-module-boundaries',
        );
    }
  }, 30000);
  // Proof: window-policy-exact-leaf-resolution changes the exact tsconfig.base.json alias; observed named RED: window report decoder import boundary compiler refuses unresolved window decoder suffix and subpath imports. Strict JSON configuration keeps its proof beside this actual compiler consumer.
  // Proof: window-policy-required-leaf-resolution changes the exact tsconfig.base.json alias; observed named RED: window report decoder import boundary compiler refuses unresolved window decoder suffix and subpath imports. Strict JSON configuration keeps its proof beside this actual compiler consumer.
  it('compiler refuses unresolved window decoder suffix and subpath imports', () => {
    const configPath = join(workspace, 'tsconfig.base.json');
    const config = ts.readConfigFile(configPath, ts.sys.readFile.bind(ts.sys));
    if (config.error !== undefined)
      throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
    const parsed = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      workspace,
      { noEmit: true },
      configPath,
    );
    expect(parsed.errors).toEqual([]);
    const aliases = [alias + '/foreign', alias + '-extra', '@wbs/contracts/foreign' + alias];
    const unresolved = aliases
      .map(
        (specifier, index) =>
          'import * as Foreign' +
          String(index) +
          " from '" +
          specifier +
          "';export{Foreign" +
          String(index) +
          '};',
      )
      .join('\n');
    const contents =
      'import {readWindowBackupReport as actualDecoder} from "' +
      alias +
      '";export{actualDecoder};\n' +
      unresolved;
    const filename = join(workspace, owner);
    const host = ts.createCompilerHost(parsed.options);
    const readSource = host.getSourceFile.bind(host);
    host.getSourceFile = (path, languageVersion, onError, shouldCreateNewSourceFile) =>
      path === filename
        ? ts.createSourceFile(path, contents, languageVersion, true)
        : readSource(path, languageVersion, onError, shouldCreateNewSourceFile);
    const program = ts.createProgram([filename], parsed.options, host);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([2307, 2307, 2307]);
    const messages = diagnostics.map((diagnostic) =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    );
    for (const specifier of aliases)
      expect(messages.some((message) => message.includes(specifier))).toBe(true);
  }, 30000);
  it('preserves every peer Nx option except one exact window decoder allowance', async () => {
    const options = boundaryOf(await lint.calculateConfigForFile(owner))[1];
    const peer = boundaryOf(
      await lint.calculateConfigForFile('tools/tool-remote-scripts/src/lib/docker.ts'),
    )[1];
    if (!isRecord(options) || !isRecord(peer)) throw new Error('window boundary options malformed');
    expect(options['allow']).toEqual([...PENDING_INFRA_TO_PRODUCT_ALIASES, '^' + alias + '$']);
    const retained: Readonly<Record<string, unknown>> = {
      ...options,
      allow: [...PENDING_INFRA_TO_PRODUCT_ALIASES],
    };
    expect(retained).toEqual(peer);
  }, 30000);
});

it('F3 keeps Radix UI imports in the SaaS kit', async () => {
  const feature = 'apps/wbs/fe-01/src/modules/preferences/preferences.feature.ts';
  const delivery = 'apps/wbs/fe-01/src/app.tsx';
  const primitive = 'libs/shared/adapters/ui-saas-01/src/modal.tsx';
  const violations = [
    "import { Root } from '@radix-ui/react-dialog'; export { Root };",
    "export { Root } from '@radix-ui/react-dialog';",
    "export * from '@radix-ui/react-dialog';",
    "await import('@radix-ui/react-dialog');",
    'await import(`@radix-ui/react-dialog`);',
    "await import('radix-ui');",
    "export type Props = import('@radix-ui/react-dialog').DialogProps;",
    "import Vendor = require('@radix-ui/react-dialog'); export { Vendor };",
    "export const loaded = require('@radix-ui/react-dialog');",
  ];
  for (const [path, source] of [
    [feature, violations[0]],
    ...violations.map((source) => [delivery, source] as const),
  ]) {
    const [report] = await lint.lintText(source, { filePath: path });
    expect(report.fatalErrorCount).toBe(0);
    const found = report.messages.filter((message) => message.message.includes('F3'));
    expect(found, source).toHaveLength(1);
    expect(found[0].line).toBe(1);
    expect(found[0].message).toContain('@ui/saas-01');
    expect(report.filePath).toBe(join(workspace, path));
  }

  for (const [path, source] of [
    [primitive, await readFile(join(workspace, primitive), 'utf8')],
    [delivery, "import { Button } from '@ui/saas-01'; export { Button };"],
  ]) {
    const [report] = await lint.lintText(source, { filePath: path });
    expect(report.fatalErrorCount).toBe(0);
    expect(report.messages.filter((message) => message.message.includes('F3'))).toEqual([]);
  }
}, 30_000);
