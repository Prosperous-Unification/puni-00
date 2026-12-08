import { deepStrictEqual } from 'node:assert';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { createProjectGraphAsync } from '@nx/devkit';
import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const runner = new URL('./ci-sqlite-shard.ts', import.meta.url).pathname;

test('each fixed Nx shard retains canonical inputs and the exact native entrypoint', async () => {
  const project = JSON.parse(
    readFileSync(
      new URL('../../../../libs/wbs/adapters/store-sqlite/project.json', import.meta.url),
      'utf8',
    ),
  ) as { targets: Record<string, { inputs: string[]; options: { cwd: string } }> };
  const tooling = JSON.parse(
    readFileSync(new URL('../../project.json', import.meta.url), 'utf8'),
  ) as { targets: Record<string, unknown> };
  const canonical = project.targets['test'];
  const graph = await createProjectGraphAsync();
  const dependencies = new Set<string>();
  function visit(projectName: string) {
    for (const { target } of graph.dependencies[projectName]) {
      if (!Object.hasOwn(graph.nodes, target) || dependencies.has(target)) continue;
      dependencies.add(target);
      visit(target);
    }
  }
  visit('wbs-store-sqlite');
  expect(dependencies.has('tool-git-hooks')).toBe(false);
  for (const shard of ['1', '2', '3']) {
    deepStrictEqual(tooling.targets['ci-sqlite-' + shard], {
      executor: 'nx:run-commands',
      cache: false,
      inputs: [
        'default',
        '^production',
        { projects: 'wbs-store-sqlite', input: 'default' },
        { projects: [...dependencies].sort(), input: 'production' },
        ...canonical.inputs.filter((input) => input !== 'default' && input !== '^production'),
      ],
      options: {
        cwd: canonical.options.cwd,
        command: 'bun run ../../../../tools/tool-git-hooks/src/hooks/ci-sqlite-shard.ts ' + shard,
        env: { CLAUDECODE: '0', AGENT: '0' },
        forwardAllArgs: false,
      },
      outputs: ['{workspaceRoot}/libs/wbs/adapters/store-sqlite/coverage/ci-' + shard],
    });
  }
});

test('three native SQLite CI leaves reproduce canonical discovery and coverage, including added and type-only files', () => {
  const root = scratchSync('sqlite-shards-');
  try {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'product.ts'), 'export const answer = 1;');
    const names = [
      'alpha.test.ts',
      'beta.test.ts',
      'gamma.spec.ts',
      'new_test.ts',
      'types.test.ts',
      'zeta.test.ts',
    ];
    for (const name of names)
      writeFileSync(
        join(root, 'src', name),
        name.startsWith('types')
          ? 'export type Count = number;'
          : `import { expect, test } from "bun:test"; import { answer } from "./product"; test("${name}", () => expect(answer).toBe(1));`,
      );
    const profile = join(root, 'ci-test-timings.json');
    writeFileSync(
      profile,
      JSON.stringify({
        version: 1,
        source: { head: 'baseline' },
        files: {
          'src/alpha.test.ts': 50,
          'src/beta.test.ts': 15,
          'src/gamma.spec.ts': 3,
          'src/retired.test.ts': 7,
        },
      }),
    );
    const run = (args: string[]) =>
      Bun.spawnSync([process.execPath, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    // Proof: without removing CI escapes and group markers the canonical file list was empty.
    const paths = (output: string) =>
      stripVTControlCharacters(output)
        .split('\n')
        .map((line) => line.replace(/^::group::/, ''))
        .filter((line) => line.startsWith('src/') && line.endsWith(':'))
        .map((line) => line.slice(0, -1));
    const canonical = run(['test']);
    expect(canonical.exitCode).toBe(0);
    const expected = paths(canonical.stderr.toString());
    expect(expected.sort()).toEqual(names.map((name) => 'src/' + name).sort());
    const seen: string[] = [];
    for (const shard of ['1', '2', '3']) {
      const executed = run([runner, shard]);
      expect(executed.exitCode, executed.stderr.toString()).toBe(0);
      const observed = paths(executed.stderr.toString()).sort();
      const receipt = JSON.parse(
        readFileSync(join(root, 'coverage', 'ci-' + shard, 'timings.json'), 'utf8'),
      ) as { files: Record<string, number> };
      expect(Object.keys(receipt.files).sort()).toEqual(observed);
      expect(observed.length).toBeGreaterThan(0);
      expect(readFileSync(join(root, 'coverage', 'ci-' + shard, 'lcov.info'), 'utf8')).toContain(
        'SF:',
      );
      seen.push(...observed);
    }
    expect(seen.sort()).toEqual(expected);
    const skippedFiles = readFileSync(join(root, 'coverage', 'ci-1', 'timings.json'), 'utf8');
    const firstShard = JSON.parse(skippedFiles) as { files: Record<string, number> };
    const originalCases = new Map<string, string>();
    for (const file of Object.keys(firstShard.files)) {
      const source = readFileSync(join(root, file), 'utf8');
      originalCases.set(file, source);
      writeFileSync(join(root, file), source.replace(' test("', ' test.skip("'));
    }
    const skipped = run([runner, '1']);
    expect(skipped.exitCode).not.toBe(0);
    for (const [file, source] of originalCases) writeFileSync(join(root, file), source);
    const faultPath = join(root, expected[0]);
    const healthyCase = readFileSync(faultPath);
    writeFileSync(
      faultPath,
      'import { test } from "bun:test"; test("refusal", () => { throw Error("real child failure"); });',
    );
    expect(
      ['1', '2', '3'].map((shard) => run([runner, shard]).exitCode).filter((code) => code !== 0),
    ).toHaveLength(1);
    writeFileSync(
      faultPath,
      'import { test } from "bun:test"; test("cancelled native child", () => process.kill(process.pid, "SIGTERM"));',
    );
    const cancelled = ['1', '2', '3'].map((shard) => run([runner, shard]).exitCode);
    expect(cancelled.filter((code) => code !== 0)).toEqual([143]);
    writeFileSync(faultPath, healthyCase);
    expect(run([runner, '4']).exitCode).not.toBe(0);
    rmSync(profile);
    const missing = run([runner, '1']);
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr.toString()).toContain('ci-test-timings.json');
    writeFileSync(profile, '{}');
    expect(run([runner, '1']).exitCode).not.toBe(0);
    writeFileSync(profile, JSON.stringify({ version: 1, files: {} }));
    expect(run([runner, '1']).exitCode).not.toBe(0);
    expect(existsSync(join(root, 'coverage', 'ci-4'))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
