import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'bun:test';
import { ESLint } from 'eslint';
import { type ParseError, parseTree, printParseErrorCode } from 'jsonc-parser';

const WORKSPACE = new URL('../../../', import.meta.url);

async function read(path: string): Promise<string> {
  return readFile(join(fileURLToPath(WORKSPACE), path), 'utf8');
}

const REQUIRED_BUN_IMAGES = [
  'apps/wbs/be-01/Dockerfile',
  'apps/wbs/gw-01/Dockerfile',
  'apps/wbs/fe-01/Dockerfile',
  'deploy/dev-src/Dockerfile',
] as const;

describe('the Bun version', () => {
  it('has one source, and it is a bare version', async () => {
    const pinned = (await read('.bun-version')).trim();
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('every Bun image tag equals .bun-version', async () => {
    const pinned = (await read('.bun-version')).trim();
    const paths = execFileSync('git', ['ls-files', '-z', '--', '*Dockerfile*', '*Containerfile*'], {
      cwd: WORKSPACE,
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
    const usingBun = new Set<string>();
    for (const path of paths) {
      if (
        !/^(?:(?:Dockerfile|Containerfile)(?:\..+)?|.+\.(?:Dockerfile|Containerfile))$/.test(
          path.split('/').at(-1) ?? '',
        )
      )
        continue;
      const source = (await read(path)).replace(/\\\r?\n/g, '');
      for (const stage of source.matchAll(/^[ \t]*FROM[ \t]+(?:--[^\s]+[ \t]+)*([^\s]+)/gim)) {
        const image = stage[1];
        if (!/^(?:(?:docker\.io|index\.docker\.io)\/)?oven\/bun(?=[:@]|$)/.test(image)) continue;
        usingBun.add(path);
        // Proof: an MCP version drift and a floating gateway stage both passed the old numeric-only scan.
        const tag = image.split('@')[0].split(':')[1] ?? '';
        expect(tag.split('-')[0], path + ' uses ' + image).toBe(pinned);
      }
    }
    for (const path of REQUIRED_BUN_IMAGES) expect(usingBun.has(path), path).toBe(true);
  });

  it('CI installs the pinned Bun before using it', async () => {
    const workflow = await readCiWorkflow();
    expect(workflow.jobs?.gate_mode).toBeDefined();
    for (const [job, { steps = [] }] of Object.entries(workflow.jobs ?? {})) {
      const installsBun = (step: WorkflowStep) => step.uses?.startsWith('oven-sh/setup-bun@');
      const install = steps.findIndex((step) => /^\s*bun install\b/m.test(step.run ?? ''));
      if (install !== -1) {
        // Proof: deleting gate_mode's setup passed the old count comparison.
        expect(steps.slice(0, install).some(installsBun), job).toBe(true);
      }
      for (const setup of steps.filter(installsBun)) {
        // Proof: moving this input to actions/checkout also preserved both old counts.
        expect(setup.with?.['bun-version-file'], job).toBe('.bun-version');
        expect(setup.with, job).not.toHaveProperty('bun-version');
      }
    }
  });

  it('CI and the heavy gate use the moved solver and image paths', async () => {
    const workflow = await read('.github/workflows/ci.yml');
    const gateSteps = await read('bin/h2puni-gate-steps.sh');
    const manifest = await read('tools/tool-devsync/project.json');

    // Proof: the legacy CI solver paths made this production-workflow oracle fail before its
    // first expected cache path; the heavy-gate companion also failed on its old Nx identity
    // (0 passed / 2 failed).
    expect(workflow).toContain(
      'cache-dependency-path: libs/wbs/adapters/solver-py/requirements.lock',
    );
    expect(workflow).toContain(
      'python3 -m pip install --require-hashes -r libs/wbs/adapters/solver-py/requirements.lock',
    );
    expect(workflow).toContain('bunx nx run wbs-be-01:solver-image-smoke');
    expect(gateSteps).toContain('bunx nx run wbs-be-01:solver-image-smoke');
    // Proof: on 2026-09-14, removing the recursive app-manifest glob and this
    // assertion, then warming the real target, let removing `product:wbs` from
    // apps/wbs/fe-01/project.json replay 1/1 from local cache and exit 0. With
    // the input restored, it reran and failed 176/2 in the product/layout guards.
    expect(manifest).toContain('"{workspaceRoot}/apps/**/project.json"');
    expect(manifest).toContain('"{workspaceRoot}/libs/**/project.json"');
    expect(manifest).toContain('"{workspaceRoot}/tools/**/project.json"');
    // Proof: on 2026-09-14, removing this Dockerfile input and assertion, then
    // warming the real target, let a 1.4.2 -> 0.0.0 backend Bun-tag mutation
    // replay 1/1 from local cache and exit 0. Restoring the input reran and
    // failed 177/1 on `apps/wbs/be-01/Dockerfile: 0.0.0`.
    expect(manifest).toContain('"{workspaceRoot}/apps/**/Dockerfile"');
  });
});

describe('namespace-sensitive ignore boundaries', () => {
  it('keeps the development entrypoint out of production image contexts', async () => {
    const dockerIgnore = (await read('.dockerignore')).split('\n');
    // Proof: the pre-move exclusion failed here with the received root file
    // containing only `apps/be-01/src/dev`; the moved entrypoint was absent.
    expect(dockerIgnore).toContain('apps/wbs/be-01/src/dev');
    expect(dockerIgnore).not.toContain('apps/be-01/src/dev');
  });

  it('keeps generated migration and solver artifacts out of formatting', async () => {
    const prettierIgnore = (await read('.prettierignore')).split('\n');
    expect(prettierIgnore).toContain('apps/wbs/be-01/drizzle/**/snapshot.json');
    // Proof: before these moved solver exclusions were added, the received
    // production ignore list ended after the migration snapshot and root/tool
    // exclusions, with neither build-output path present.
    expect(prettierIgnore).toContain('libs/wbs/adapters/solver-py/build/');
    expect(prettierIgnore).toContain('libs/wbs/adapters/solver-py/src/*.egg-info/');
  });

  it('keeps local solver build artifacts under the moved adapter root', async () => {
    const gitIgnore = (await read('.gitignore')).split('\n');
    // Proof: the pre-move file failed this assertion with only
    // `libs/solver-py/build/` and `libs/solver-py/src/*.egg-info/` received.
    expect(gitIgnore).toContain('libs/wbs/adapters/solver-py/build/');
    expect(gitIgnore).toContain('libs/wbs/adapters/solver-py/src/*.egg-info/');
    expect(gitIgnore).not.toContain('libs/solver-py/build/');
    expect(gitIgnore).not.toContain('libs/solver-py/src/*.egg-info/');
  });

  it('declares every root ignore file this cached guard reads', async () => {
    const manifest = await read('tools/tool-devsync/project.json');
    expect(manifest).toContain('"{workspaceRoot}/.dockerignore"');
    expect(manifest).toContain('"{workspaceRoot}/.gitignore"');
    expect(manifest).toContain('"{workspaceRoot}/.prettierignore"');
  });
});

/**
 * TypeScript wears two hats here, and each is pinned to its own major.
 *
 * `tsc` on the workspace path is TypeScript 7 — the native compiler, ten
 * times faster and the one every `typecheck` target runs. TypeScript 7 ships
 * no compiler API, and typescript-eslint needs one (`>=4.8.4 <6.1.0`), so the
 * package that answers `require('typescript')` is `@typescript/typescript6`,
 * installed under the `typescript` name; its only bin is `tsc6`, which is why
 * the two do not collide. The arrangement lives in `package.json`'s two
 * `npm:` aliases and nothing else says which role is which — a swap would
 * leave every typecheck target compiling with TS 6 and ESLint parsing with a
 * package that has no API, and both would still exit 0 on a clean tree.
 *
 * Proof: with no alias at all, both failed — `Expected: "6" · Received: "5"`
 * and `Received: "Version 5.9.3"`. With the two aliases swapped, both failed
 * again on `Expected: "6" · Received: "7"` and `Received: "Version 6.0.3"` —
 * the 6.0.3 being a transitive TypeScript that owned `.bin/tsc` once the
 * TS 7 package no longer did (2026-09-06).
 */
describe('the two TypeScripts', () => {
  const require = createRequire(import.meta.url);

  it('the typescript package is the TS 6 API build', () => {
    const { version } = require('typescript/package.json') as { version: string };
    expect(version.split('.')[0]).toBe('6');
  });

  it('tsc on the workspace path is TypeScript 7', () => {
    const tsc = new URL('node_modules/.bin/tsc', WORKSPACE).pathname;
    const { stdout, exitCode } = Bun.spawnSync([tsc, '--version']);
    expect(exitCode).toBe(0);
    expect(stdout.toString().trim()).toMatch(/^Version 7\./);
  });
});

describe('the React version ESLint is told', () => {
  const lint = new ESLint({ cwd: fileURLToPath(WORKSPACE) });
  const { version } = createRequire(import.meta.url)('react/package.json') as { version: string };
  it.each(['apps/wbs/fe-01/src/app.tsx', 'libs/wbs/adapters/realtime/src/reconnecting-ws.ts'])(
    'matches the installed package for %s',
    async (path) => {
      // Proof: a comment containing the installed version masked an active 18.3.1 setting in the old text scan.
      expect(await lint.calculateConfigForFile(path)).toHaveProperty(
        'settings.react.version',
        version,
      );
    },
  );
});

interface WorkflowStep {
  if?: string;
  name?: string;
  id?: string;
  env?: Record<string, string>;
  run?: string;
  uses?: string;
  with?: { 'fetch-depth'?: number; 'bun-version-file'?: string };
}

interface CiJob {
  if?: string;
  needs?: string | string[];
  'timeout-minutes'?: number;
  steps?: WorkflowStep[];
}

/**
 * `jobs` names the gate jobs rather than being a `Record`, for the reason
 * `corpus-lint-workflow.test.ts` gives: an index signature types every lookup as
 * present and `no-unnecessary-condition` then rejects the `?.` a missing job needs.
 */
interface CiWorkflow {
  jobs?: {
    gate_mode?: CiJob;
    gate_docs?: CiJob;
    gate_workspace?: CiJob;
    gate_backend?: CiJob;
    gate_remote?: CiJob;
    gate_remote_model?: CiJob;
    gate_frontend?: CiJob;
    gate_heavy?: CiJob;
    gate_checks?: CiJob;
    gate_twilight?: CiJob;
    'fleet-check'?: CiJob;
  };
}

type GateJob = keyof NonNullable<CiWorkflow['jobs']>;

async function readCiWorkflow(path = '.github/workflows/ci.yml'): Promise<CiWorkflow> {
  return Bun.YAML.parse(await read(path)) as CiWorkflow;
}

function gateStep(workflow: CiWorkflow, job: GateJob, name: string): WorkflowStep {
  const step = workflow.jobs?.[job]?.steps?.find((candidate) => candidate.name === name);
  expect(step, `the ${job} job has no \`${name}\` step`).toBeDefined();
  return step ?? {};
}

describe('CI validates one nonempty OpenSpec report', () => {
  for (const job of ['gate_checks', 'gate_docs'] as const) {
    it(job, async () => {
      const step = gateStep(await readCiWorkflow(), job, 'OpenSpec');
      if (!step.run) throw new Error('Missing OpenSpec validation command');
      const root = await mkdtemp(join(tmpdir(), 'openspec-ci-'));
      try {
        const tools = join(root, 'node_modules/.bin');
        await mkdir(tools, { recursive: true });
        await symlink(new URL('bin', WORKSPACE), join(root, 'bin'), 'dir');
        await writeFile(
          join(tools, 'openspec'),
          '#!/bin/sh\n[ "$*" = "validate --all --json" ] || exit 2\nprintf "%s" "$REPORT"\nexit "$VALIDATOR_STATUS"\n',
          { mode: 0o755 },
        );
        const items = [
          { id: 'first-change', type: 'change', valid: true },
          { id: 'second-change', type: 'change', valid: true },
          { id: 'current-spec', type: 'spec', valid: true },
        ];
        const byType = {
          change: { items: 2, passed: 2, failed: 0 },
          spec: { items: 1, passed: 1, failed: 0 },
        };
        const report = (passed: unknown, failed: unknown, rows: unknown = items, count = 3) =>
          JSON.stringify({
            items: rows,
            summary: { byType, totals: { items: count, passed, failed } },
          });
        const green = report(3, 0);
        for (const [output, status, accepted] of [
          [green, 0, true],
          [green, 17, false],
          [report(3, 0, [items[0], { ...items[1], valid: false }, items[2]]), 0, false],
          [report(3, 0, [items[0], { ...items[1], valid: undefined }, items[2]]), 0, false],
          [report(3, 0, [items[0], { ...items[1], valid: 'true' }, items[2]]), 0, false],
          [report(3, 0, [items[0], items[0], items[2]]), 0, false],
          [report(3, 0, [items[0], { ...items[1], id: undefined }, items[2]]), 0, false],
          [
            green.replace('"change":{"items":2,"passed":2', '"change":{"items":2,"passed":1'),
            0,
            false,
          ],
          [report(3, 0, []), 0, false],
          [report(3, 0, { first: { valid: true } }), 0, false],
          [report(3, 0, items, 2), 0, false],
          [report(2, 0), 0, false],
          [report(0, 0), 0, false],
          [report(3, 1), 0, false],
          [report('0', 0), 0, false],
          [report(1.5, 0), 0, false],
          [report(2, 1) + '\n' + green, 0, false],
          [green + '\n' + green, 0, false],
          ['', 0, false],
          ['{', 0, false],
        ] as const) {
          const run = Bun.spawnSync(['bash', '-c', step.run], {
            cwd: root,
            env: {
              ...process.env,
              RUNNER_TEMP: root,
              REPORT: output,
              VALIDATOR_STATUS: String(status),
            },
          });
          expect(run.stdout.toString()).toBe(output);
          expect(await readFile(join(root, 'openspec-validate.json'), 'utf8')).toBe(output);
          expect(run.exitCode === 0, JSON.stringify({ output, status })).toBe(accepted);
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

/**
 * `on` is the one key YAML 1.1 reads as a boolean, so `workflow.on` is undefined and a
 * suite that read it would pass by checking nothing — see `corpus-lint-workflow.test.ts`.
 */
function subscribedEvents(workflow: CiWorkflow): string[] {
  const record = workflow as unknown as Record<string, unknown>;
  // Bracketed because both come from an index signature (TS4111), not style.
  const block = (record['on'] ?? record['true']) as Record<string, unknown> | undefined;
  expect(block, 'the workflow has no `on:` block under either key').toBeDefined();
  return Object.keys(block ?? {});
}

/**
 * The event labels of the OUTER `case` in a script, `*` included, one per alternative.
 *
 * The class deliberately excludes the space that used to be in it. With ` ` inside,
 * `^ {2}` consumed two spaces of a SIX-space nested arm and the class ate the other four,
 * so the inner `case "$tool_wiki_status"`'s own `*)` was harvested as an outer event: the
 * real script yielded `["pull_request", "*", "push", "merge_group", "workflow_dispatch",
 * "*"]` and `toContain('*')` passed with the outer refusal arm deleted. Alternatives are
 * matched as an explicit ` | ` list instead, which only the outer arms are written as.
 */
function caseArmEvents(script: string): string[] {
  return [...script.matchAll(/^ {2}([a-z_]+(?: \| [a-z_]+)*|\*)\)$/gm)].flatMap((match) =>
    match[1].split('|').map((event) => event.trim()),
  );
}

/**
 * A script with every run of whitespace collapsed to one space.
 *
 * A refusal is two lines — say what happened, then stop — and a `toContain` on either line
 * alone pins neither. `exit 1` in particular appears more than once in this script now, so
 * asserting it bare is an assertion that cannot fail; asserting the pair as one normalised
 * string is what makes deleting the `exit` visible.
 *
 * Always applied to `commandsOf(...)`, never to the raw script: a `Proof:` comment beside a
 * pinned arm quotes the literal the pin asserts, and on 2026-09-16 the pixels twin was
 * watched passing on its own comment after one reflow with the arm's `exit 1` deleted.
 */
function oneLine(script: string): string {
  return script.replace(/\s+/g, ' ');
}

/**
 * A shell script's commands, with its WHOLE-LINE comments dropped — a line whose first
 * non-space character is `#` — so counting commands counts commands. A trailing comment on a
 * command line survives, so the guarantee is "a standalone comment cannot satisfy a pin",
 * not "no comment can".
 */
function commandsOf(script: string): string {
  return script
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/**
 * The gate's scope, which is chosen from the event and never inferred.
 *
 * The header of `ci.yml` used to say "deliberately run-many, not affected", and the
 * reason it gave is still the right one: `nx affected` with a wrong or missing base is a
 * gate that silently narrows. What changed is where the base comes from — the pull
 * request's own immutable payload SHA, refused when empty — and that `merge_group` and
 * `push` keep the full run, so nothing narrows for `main`. This suite is what holds the
 * workflow to that, because a scope that moves without saying so is the whole hazard.
 */
describe('the CI gate scope', () => {
  it('maps every subscribed event and refuses one it has no rule for', async () => {
    // Proofs re-observed 2026-09-16 on the shipped tree, because the first pair of them was
    // written before the nested `case "$tool_wiki_status"` existed and stopped reproducing
    // when it landed — see `caseArmEvents` above:
    //
    // 1. Whole `*)` arm deleted from `Gate mode`: fails on the star assertion below with
    //    `Expected: ["*"] · Received: []` — 16 passed / 1 failed. It could not fail before:
    //    the old extractor harvested the nested `case "$tool_wiki_status"`'s `*)` too, so
    //    `arms` was `["pull_request", "*", "push", "merge_group", "workflow_dispatch", "*"]`
    //    and a `toContain('*')` passed with this arm gone.
    // 2. Only the arm's `exit 1` deleted, leaving the message — the log-and-continue shape
    //    AGENTS.md forbids: fails on `Expected to contain: "printf 'no gate mode for event
    //    %s\\n' \"$EVENT_NAME\" >&2 exit 1"` — 16 passed / 1 failed. Before this fix that
    //    fault left every case green, because the `type == "array"` guard in the same script
    //    supplies a second `exit 1` for a bare `toContain('exit 1')` to find.
    //
    // The set equality covers every workflow trigger and the internal affected dispatch event.
    const workflow = await readCiWorkflow();
    const script = gateStep(workflow, 'gate_mode', 'Gate mode').run ?? '';
    const arms = caseArmEvents(script);

    // Exactly one `*`, sorted rather than positional — the `on:` key order is not the arm
    // order and neither is a contract.
    expect(arms.filter((event) => event === '*')).toEqual(['*']);
    expect(arms.filter((event) => event !== '*').sort()).toEqual(
      [...subscribedEvents(workflow), 'affected_dispatch'].sort(),
    );
    expect(oneLine(commandsOf(script))).toContain(
      `printf 'no gate mode for event %s\\n' "$EVENT_NAME" >&2 exit 1`,
    );
  });

  it('takes the pull-request boundary from the validated synthetic merge plan', async () => {
    const step = gateStep(await readCiWorkflow(), 'gate_mode', 'Gate mode');
    expect(step.env).toEqual({
      EVENT_NAME: '${{ github.event_name }}',
      PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      PR_NUMBER: '${{ github.event.pull_request.number }}',
    });
    const commands = oneLine(commandsOf(step.run ?? ''));
    expect(commands).toContain(
      'pull_request | affected_dispatch) base="$(bun run tools/tool-git-hooks/src/hooks/pr-merge-base.ts)" bun run tools/tool-git-hooks/src/hooks/ci-plan.ts "$base" "$GITHUB_SHA" . > ci-selection.json',
    );
    expect(commands).toContain(
      'push | merge_group | schedule | workflow_dispatch) printf \'mode=full\\n\' >> "$GITHUB_OUTPUT" printf \'twilight=run\\n\' >> "$GITHUB_OUTPUT"',
    );
    expect(commands).not.toContain('grep');
  });

  // Proof: the production 75m wrapper failed the unchanged command expectation 105m;
  // the exact workspace-only correction passed without changing caller identity.
  it('runs validated PR and full workspace partitions within the Nx phase budget', async () => {
    const workflow = await readCiWorkflow();
    const step = gateStep(workflow, 'gate_workspace', 'Gate — test, lint, typecheck, build');
    expect(step.env).toEqual({
      GATE_MODE: '${{ needs.gate_mode.outputs.mode }}',
      GATE_BASE: '${{ needs.gate_mode.outputs.base }}',
      EVENT_NAME: '${{ github.event_name }}',
      PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      PR_NUMBER: '${{ github.event.pull_request.number }}',
    });
    const commands = oneLine(commandsOf(step.run ?? ''));
    expect(commands).toContain('partition=workspace phase_limit=105 ');
    expect(commands).toContain(
      'timeout --signal=TERM --kill-after=30s "${phase_limit}m" \\ bun run tools/tool-git-hooks/src/hooks/ci-run-runtime.ts "$partition" "$GATE_BASE" "$GITHUB_SHA" . "$GATE_MODE" \\ >> nx-gate.log 2>&1',
    );
    expect(workflow.jobs?.gate_workspace?.['timeout-minutes']).toBe(120);
  });

  it('runs the h2puni gate with the same Twilight split as CI', async () => {
    // The host gate mirrors the two CI shards in one script: the workspace without the Twilight
    // suite, then both Twilight projects' targets and their uncached lint. A third, remote-only
    // line runs tool-remote-scripts' lint, typecheck and build, whose test is CI-only (6.18).
    // Every line runs at --parallel=1 (A-GATE-PARALLEL-1, task 6.19): at --parallel=2 the peak
    // exceeded h4claw's 15 GiB.
    // Proof (2026-11-18): against the --parallel=2 script this failed on `Expected: 1 · Received:
    // 0`; with only the remote-scripts or only the Twilight line back at --parallel=2, on
    // `Expected to contain` below.
    // Proof (2026-10-12): with `,twilight-dash` dropped from bin/h2puni-gate-steps.sh's
    // exclusion this failed on `Expected: 1 · Received: 0`.
    const steps = oneLine(commandsOf(await read('bin/h2puni-gate-steps.sh')));

    expect(
      occurrences(
        steps,
        'bunx nx run-many -t test lint typecheck build --parallel=1 --skip-nx-cache \\ ' +
          '--exclude=twilight-burokrat,twilight-dash,tool-remote-scripts',
      ),
    ).toBe(1);
    // The host gate does not run tool-remote-scripts' test target (A-GATE-REMOTE-1, task 6.18);
    // its other targets still run there, without rebuilding their task dependencies.
    // Proof (2026-11-18): against the script before 6.18 this failed on `Expected: 1 · Received: 0`;
    // with only the remote-scripts line deleted, or only its `--excludeTaskDependencies` dropped,
    // it failed on `Expected to contain` below.
    expect(steps).toContain(
      'bunx nx run-many -t lint typecheck build -p tool-remote-scripts --parallel=1 --skip-nx-cache \\ ' +
        '--excludeTaskDependencies',
    );
    expect(steps).toContain(
      'bunx nx run-many -t test typecheck build -p twilight-burokrat,twilight-dash --parallel=1',
    );
    expect(steps).toContain('bunx nx run twilight-burokrat:lint:source --skip-nx-cache');
    expect(steps).toContain('bunx nx run twilight-dash:lint --skip-nx-cache');
  });

  it('keeps selected Twilight runtime checks separate from the full suite', async () => {
    const workflow = await readCiWorkflow();
    const twilight = workflow.jobs?.gate_twilight;
    const targets = commandsOf(
      gateStep(workflow, 'gate_twilight', 'Twilight — test, typecheck, build, lint').run ?? '',
    );
    expect(twilight?.needs).toBe('gate_mode');
    expect(twilight?.if).toBe("${{ needs.gate_mode.outputs.twilight == 'run' }}");
    expect(oneLine(targets)).toContain(
      'if [ "$GATE_MODE" = affected ]; then bun run tools/tool-git-hooks/src/hooks/ci-run-runtime.ts twilight "$GATE_BASE" "$GITHUB_SHA" .',
    );
    expect(targets).toContain(
      'bunx nx run-many -t test typecheck build -p twilight-burokrat,twilight-dash \\',
    );
    expect(targets).toContain(
      'bunx nx run twilight-burokrat:lint:source --skip-nx-cache --output-style=stream',
    );
    expect(targets).toContain(
      'bunx nx run twilight-dash:lint --skip-nx-cache --output-style=stream',
    );
  });

  it('provisions and probes unshare before selected Dash runtime tests', async () => {
    const workflow = await readCiWorkflow();
    const name = 'Provision unshare for Dash resource tests';
    const step = gateStep(workflow, 'gate_twilight', name);
    expect(step.if).toBe(
      "${{ needs.gate_mode.outputs.mode == 'full' || contains(fromJSON(needs.gate_mode.outputs.projects), 'twilight-dash') }}",
    );
    const steps = workflow.jobs?.gate_twilight?.steps ?? [];
    expect(steps.indexOf(step)).toBeLessThan(
      steps.indexOf(gateStep(workflow, 'gate_twilight', 'Twilight — test, typecheck, build, lint')),
    );
    expect(step).not.toHaveProperty('continue-on-error');
    const script = commandsOf(step.run ?? '');
    expect(script).toContain(
      "'profile unshare /usr/bin/unshare flags=(unconfined) {' '  userns,' '}'",
    );
    expect(script).toContain('sudo tee /etc/apparmor.d/unshare > /dev/null');
    const load = 'sudo apparmor_parser --replace /etc/apparmor.d/unshare';
    const probe =
      'unshare --user --map-root-user --pid --fork --mount-proc setpriv --bounding-set=-sys_ptrace true';
    expect(script).toContain(load);
    expect(script).toContain(`\n${probe}\n`);
    expect(script.indexOf(load)).toBeLessThan(script.indexOf(probe));
    expect(script).not.toMatch(/sysctl|sudo unshare|continue-on-error|\|\| true/);
    for (const job of ['gate_mode', 'gate_docs', 'gate_workspace'] as const) {
      expect(workflow.jobs?.[job]?.steps?.some((candidate) => candidate.name === name)).toBe(false);
    }
  });

  it('provisions and probes unshare before the Devsync heavy leaf runs Dash fixtures', async () => {
    const workflow = await readCiWorkflow();
    const name = 'Provision unshare for Dash resource tests';
    const step = gateStep(workflow, 'gate_heavy', name);
    expect(step.if).toBe("${{ matrix.project == 'tool-devsync' }}");
    expect(step).not.toHaveProperty('continue-on-error');
    const steps = workflow.jobs?.gate_heavy?.steps ?? [];
    expect(steps.indexOf(step)).toBeLessThan(
      steps.indexOf(gateStep(workflow, 'gate_heavy', 'Heavy leaf — test, lint, typecheck, build')),
    );
    expect(step.run).toBe(gateStep(workflow, 'gate_twilight', name).run);
  });

  it.each([
    ['profile loader', 41, 0],
    ['namespace probe', 0, 42],
  ] as const)('refuses a failed Dash %s before runtime tests', async (_failure, loader, probe) => {
    const step = gateStep(
      await readCiWorkflow(),
      'gate_twilight',
      'Provision unshare for Dash resource tests',
    );
    // These shell boundaries never load a profile or touch /etc on the developer's machine.
    const boundaries = `
      sudo() {
        case "$1" in
          tee) cat > /dev/null ;;
          apparmor_parser) return ${String(loader)} ;;
          *) return 97 ;;
        esac
      }
      unshare() { return ${String(probe)}; }
    `;
    const execution = Bun.spawnSync([
      'bash',
      '-c',
      `${boundaries}\n${step.run ?? ''}\nprintf 'runtime-started\\n'`,
    ]);
    expect(execution.exitCode).toBe(loader || probe);
    expect(execution.stdout.toString()).not.toContain('runtime-started');
  });

  const registrySourceJobs = [
    [
      '.github/workflows/ci.yml',
      'gate_heavy',
      // A-CI-WORKSPACE-MEMORY-3: only the tool-fleet leaf runs fleet's source suite.
      "${{ matrix.project == 'tool-fleet' }}",
      'Heavy leaf — test, lint, typecheck, build',
    ],
    [
      '.github/workflows/infra-check.yml',
      'fleet-check',
      undefined,
      'tool-fleet:check (test, lint, typecheck, then every artifact family)',
    ],
  ] as const;

  it.each(registrySourceJobs)(
    'prepares registry source fixtures in %s before selecting fleet tests',
    async (path, job, condition, next) => {
      const workflow = await readCiWorkflow(path);
      const step = gateStep(workflow, job, 'Provision registry source fixtures');
      expect(step.if).toBe(condition);
      const steps = workflow.jobs?.[job]?.steps ?? [];
      expect(steps.indexOf(step)).toBeLessThan(steps.indexOf(gateStep(workflow, job, next)));
      expect(step).not.toHaveProperty('continue-on-error');
      if (job === 'fleet-check') {
        const triggers = workflow as unknown as {
          on?: Record<string, { paths?: string[] }>;
          true?: Record<string, { paths?: string[] }>;
        };
        const events = triggers.on ?? triggers.true;
        for (const event of ['pull_request', 'push'])
          expect(
            events?.[event]?.paths?.some((pattern) =>
              new Bun.Glob(pattern).match('bin/registry-source-test-prerequisites.sh'),
            ),
          ).toBe(true);
      }

      const execution = Bun.spawnSync(
        [
          'bash',
          '-euo',
          'pipefail',
          '-c',
          `
      sudo() { if [ "$1" = tee ]; then cat >&2; else printf '%s\\n' "$*"; fi; }
      unshare() { printf 'namespace-probe\\n'; }
      export -f sudo unshare
      ${step.run ?? ''}
      printf 'runtime-started\\n'
    `,
        ],
        { cwd: WORKSPACE.pathname },
      );
      expect(execution.exitCode).toBe(0);
      expect(execution.stderr.toString()).toBe(
        'abi <abi/4.0>,\ninclude <tunables/global>\nprofile unshare /usr/bin/unshare flags=(unconfined) {\n  userns,\n}\n',
      );
      expect(execution.stdout.toString().trim().split('\n')).toEqual([
        'apt-get update',
        'apt-get install --yes --no-install-recommends gcc libc6-dev',
        'apparmor_parser --replace /etc/apparmor.d/unshare',
        'namespace-probe',
        'runtime-started',
      ]);
      expect(commandsOf(await read('bin/registry-source-test-prerequisites.sh'))).not.toMatch(
        /sysctl|sudo unshare|continue-on-error|\|\| true/,
      );
      // Proof: keeping the step in gate_workspace after tool-fleet's tests moved to gate_heavy
      // failed here (A-CI-WORKSPACE-MEMORY-2, 2026-11-20).
      for (const unrelated of [
        'gate_mode',
        'gate_docs',
        'gate_twilight',
        'gate_workspace',
      ] as const)
        expect(
          workflow.jobs?.[unrelated]?.steps?.some(
            (candidate) => candidate.name === 'Provision registry source fixtures',
          ),
        ).not.toBe(true);
    },
  );

  for (const [path, job] of registrySourceJobs) {
    it.each([
      ['compiler packages', 43, 0, 0],
      ['profile loader', 0, 41, 0],
      ['namespace probe', 0, 0, 42],
    ] as const)(
      `refuses failed registry source %s in ${job} before runtime tests`,
      async (_fault, packages, loader, probe) => {
        const step = gateStep(
          await readCiWorkflow(path),
          job,
          'Provision registry source fixtures',
        );
        const execution = Bun.spawnSync(
          [
            'bash',
            '-euo',
            'pipefail',
            '-c',
            `
        sudo() {
          case "$1" in
            apt-get) return ${String(packages)} ;;
            tee) cat > /dev/null ;;
            apparmor_parser) return ${String(loader)} ;;
            *) return 97 ;;
          esac
        }
        unshare() { return ${String(probe)}; }
        export -f sudo unshare
        ${step.run ?? ''}
        printf 'runtime-started\\n'
      `,
          ],
          { cwd: WORKSPACE.pathname },
        );
        expect(execution.exitCode).toBe(packages || loader || probe);
        expect(execution.stdout.toString()).not.toContain('runtime-started');
      },
    );
  }

  it('runs Burokrat packaging only for full gates or exact project membership', async () => {
    const workflow = await readCiWorkflow();
    for (const name of [
      'Provision bubblewrap for the packed package suite',
      'Twilight Burokrat packed package suite',
    ]) {
      const step = gateStep(workflow, 'gate_twilight', name);
      expect(step.if).toBe(
        "${{ needs.gate_mode.outputs.mode == 'full' || contains(fromJSON(needs.gate_mode.outputs.projects), 'twilight-burokrat') }}",
      );
    }
  });

  it('checks every gate job out at full depth, which --base cannot resolve without', async () => {
    const workflow = await readCiWorkflow();
    for (const job of [
      'gate_mode',
      'gate_docs',
      'gate_workspace',
      'gate_backend',
      'gate_remote',
      'gate_remote_model',
      'gate_frontend',
      'gate_heavy',
      'gate_checks',
      'gate_twilight',
    ] as const) {
      const checkout = workflow.jobs?.[job]?.steps?.find(({ uses }) =>
        uses?.startsWith('actions/checkout@'),
      );

      expect(checkout, `the ${job} job has no checkout step`).toBeDefined();
      expect(checkout?.with?.['fetch-depth']).toBe(0);
    }
  });

  it('retains frontend node dependency and both timezone suites in the whole-project test target', async () => {
    // Proof: removing test:unit dependency failed at assertion one; replacing the
    // Pacific/Auckland command with UTC failed at assertion four (one focused failure each).
    const project = JSON.parse(await read('apps/wbs/fe-01/project.json')) as {
      targets?: Record<string, { dependsOn?: string[]; options?: { command?: string } }>;
    };
    const testTarget = project.targets?.['test'];
    expect(testTarget?.dependsOn).toContain('test:unit');
    expect(project.targets?.['test:unit']?.options?.command).toContain('vitest.node.config.ts');
    expect(testTarget?.options?.command).toContain('TZ=UTC bunx vitest run');
    expect(testTarget?.options?.command).toContain('TZ=Pacific/Auckland bunx vitest run');
    expect(testTarget?.options?.command).toContain('vitest.zoned.config.ts');
  });
});

/**
 * The owner-maintained libraries are pinned exactly: report formats are stored data, and
 * coordination consumes the native CTT work-session contract.
 *
 * Lock entries identify the installed names and resolved versions. Runtime resolution
 * cases below compare the module paths that the root and its consumers load.
 */
// Proof (2026-09-26): reverting the manifest's di-bag pin to 0.5.0 failed the exact-pin test
// with expected 0.5.1 and received 0.5.0; changing this expectation to 0.5.0 made it pass.
const OWNER_PACKAGES = {
  'di-bag': '0.5.2',
  'application-exception': '0.9.0',
  'caught-object-report-json': '15.0.0',
  'configurable-tree-traversal': '0.13.0',
} as const;

/** Read the installation key and identity from each lock entry, including duplicate keys. */
function lockedCopies(source: string, name: string): string[][] {
  const errors: ParseError[] = [];
  const root = parseTree(source, errors, { allowTrailingComma: true });
  if (errors.length)
    throw new Error(
      'Invalid bun.lock: ' + errors.map(({ error }) => printParseErrorCode(error)).join(', '),
    );
  const sections = root?.children?.filter(
    (property) => property.children?.[0]?.value === 'packages',
  );
  const packages = sections?.[0]?.children?.[1];
  if (root?.type !== 'object' || sections?.length !== 1 || packages?.type !== 'object')
    throw new Error('Expected one packages object in bun.lock');
  const copies: string[][] = [];
  for (const property of packages.children ?? []) {
    const key: unknown = property.children?.[0]?.value;
    const entry = property.children?.[1];
    const identity: unknown = entry?.children?.[0]?.value;
    if (typeof key !== 'string' || entry?.type !== 'array' || typeof identity !== 'string')
      throw new Error('Expected a package key and resolved identity in bun.lock');
    if (key === name || key.endsWith('/' + name) || identity.startsWith(name + '@'))
      copies.push([key, identity]);
  }
  return copies;
}

// Proof: `"di-bag": "^0.4.0"` failed `are pinned to exact versions in the root manifest` on the
// expected map. Installing application-exception 0.4.0, which needs the report library at ^10,
// put an `application-exception/caught-object-report-json` key at 10.0.0 in bun.lock and failed
// `resolve to one copy of the report library, at the pinned version` on the two-element list,
// while the resolution probe failed on two copies under node_modules. A bun.lock-only edit of
// the version inside the single key failed the same test on `11.0.0` (2026-09-20).
// With the Nx cache warm for `tool-devsync:test`, the caret edit to package.json alone and the
// version edit to bun.lock alone each forced a fresh run that failed its test, 266 pass and
// 1 fail, where the unedited tree was answered from cache (planner, 2026-09-20).
describe('the owner-maintained libraries', () => {
  it('are pinned to exact versions in the root manifest', async () => {
    const manifest = JSON.parse(await read('package.json')) as {
      dependencies?: Record<string, string>;
    };
    const pinned = Object.fromEntries(
      Object.keys(OWNER_PACKAGES).map((name) => [name, manifest.dependencies?.[name]]),
    );
    // Proof: on 2026-09-25, pinning di-bag to 0.4.0 failed 'are pinned to exact
    // versions in the root manifest' on `expect(received).toEqual(expected)`;
    // weakening this assertion to an object type check made the same fault pass.
    // Proof: changing only the CTT manifest pin to ^0.13.0 failed this exact-map
    // assertion, 25 pass and 1 fail, and the unedited tree passed 26 (2026-11-07).
    expect(pinned).toEqual({ ...OWNER_PACKAGES });
  });

  it('resolve to one copy of the report library, at the pinned version', async () => {
    const name = 'caught-object-report-json';
    expect(lockedCopies(await read('bun.lock'), name)).toEqual([
      [name, name + '@' + OWNER_PACKAGES[name]],
    ]);
  });

  it('resolves to one copy of the coordination library, at the pinned version', async () => {
    const name = 'configurable-tree-traversal';
    expect(lockedCopies(await read('bun.lock'), name)).toEqual([
      [name, name + '@' + OWNER_PACKAGES[name]],
    ]);
  });

  it('counts package entries across JSONC layout, nested installations and aliases', () => {
    // Proof: the line scans missed indented nested copies and aliases, and counted a commented-out entry.
    const source = `{
      "packages": {
        /* "ignored": ["lib@9"], */
        "lib":
          ["lib@1", "", {}],
        "scope/lib": ["different@2"],
        "scope/alias": ["lib@2"],
        "lib-extra": ["lib-extra@1"],
      },
    }`;
    expect(lockedCopies(source, 'lib')).toEqual([
      ['lib', 'lib@1'],
      ['scope/lib', 'different@2'],
      ['scope/alias', 'lib@2'],
    ]);
    expect(lockedCopies('{"packages":{"lib":["lib@1"],"lib":["lib@2"]}}', 'lib')).toHaveLength(2);
    expect(() => lockedCopies(source + 'unreadable syntax', 'lib')).toThrow();
    expect(() => lockedCopies('{"packages":{"lib":[]}}', 'lib')).toThrow();
  });

  it('loads the pinned composition and exception packages', () => {
    const fromRoot = createRequire(new URL('package.json', WORKSPACE));
    for (const name of ['di-bag', 'application-exception'] as const) {
      const metadata: unknown = fromRoot(name + '/package.json');
      // Proof: changing only the installed version of either package passed the former owner suite.
      expect(metadata).toHaveProperty('version', OWNER_PACKAGES[name]);
    }
  });

  it('imports the reporting and composition entry points used by the workspace', async () => {
    // Proof: redirecting each package entry to an empty implementation passed the old suite and failed here.
    const { DiBag } = await import('di-bag');
    const { makeReportPair, makeRedactionPolicy } = await import('application-exception');
    const { makeCaughtObjectReport } = await import('caught-object-report-json');
    for (const operation of [
      DiBag.createBuilder,
      makeReportPair,
      makeRedactionPolicy,
      makeCaughtObjectReport,
    ])
      expect(typeof operation).toBe('function');
  });

  it('installs the coordination library at the pinned version', () => {
    const fromRoot = createRequire(new URL('package.json', WORKSPACE));
    const { version } = fromRoot('configurable-tree-traversal/package.json') as { version: string };
    // Proof: changing only the installed CTT package metadata to 0.12.0 failed this
    // runtime-resolution assertion with expected 0.13.0 and received 0.12.0 (2026-11-07).
    expect(version).toBe(OWNER_PACKAGES['configurable-tree-traversal']);
  });

  /**
   * What the runtime loads, which the lock keys above cannot say.
   *
   * application-exception builds its reports with the copy of the report library it resolves
   * itself. A second copy beside it — nested under `node_modules/application-exception`, left
   * behind by an install over an older tree, or installed because the two pins stopped agreeing
   * — writes the operator's reports in that copy's format while this repository's own imports
   * load the other. So both resolutions must land on the same file, and that file's package must
   * be the pinned version.
   *
   * Nx keys this suite's cache on `bun.lock`, not on `node_modules`, which it cannot hash: an
   * installed tree that drifts without a lockfile change is seen by an uncached run and by every
   * fresh install, not by a cached answer.
   */
  it('installs one copy of the report library, the one application-exception loads', () => {
    const fromRoot = createRequire(new URL('package.json', WORKSPACE));
    const rootCopy = fromRoot.resolve('caught-object-report-json/package.json');
    const fromApplicationException = createRequire(fromRoot.resolve('application-exception'));
    const loadedCopy = fromApplicationException.resolve('caught-object-report-json/package.json');
    // Proof: on 2026-09-25, a copy of the report library nested under application-exception
    // failed this test on the two resolutions,
    // `node_modules/application-exception/node_modules/…` received where the root copy was
    // expected, while the lock-key test beside it passed; with this assertion weakened to a type
    // check the same nested copy passed the whole suite.
    expect(loadedCopy).toBe(rootCopy);
    const { version } = fromRoot(rootCopy) as { version: string };
    // Proof: on 2026-09-25, the installed copy's `package.json` edited to `"version": "12.9.9"`
    // failed this test with `Expected: "13.0.0"`, `Received: "12.9.9"` while the lock-key test
    // passed; with this assertion weakened to a type check the same edit passed the whole suite.
    expect(version).toBe(OWNER_PACKAGES['caught-object-report-json']);
  });
});

it('provisions usable bubblewrap before workspace native runtime tests', async () => {
  const workflow = await readCiWorkflow();
  const steps = workflow.jobs?.gate_workspace?.steps;
  if (steps === undefined) throw new Error('workspace gate steps missing');
  const provision = gateStep(
    workflow,
    'gate_workspace',
    'Provision bubblewrap for native runtime tests',
  );
  expect(provision.if).toBeUndefined();
  // Proof: removing BusyBox from workspace provisioning failed this check before native migration subprocess tests.
  expect(provision.run).toContain(
    'apt-get install --yes --no-install-recommends bubblewrap busybox',
  );
  expect(provision.run).toContain('/bin/busybox sh -c');
  expect(provision.run).toContain('sudo apparmor_parser --replace /etc/apparmor.d/bwrap');
  expect(provision.run).toContain(
    'bwrap --die-with-parent --new-session --unshare-all --uid 1000 --gid 1000',
  );
  expect(steps.indexOf(provision)).toBeLessThan(
    steps.findIndex(
      (step) =>
        step.run?.includes('ci-run-runtime.ts "$partition"') === true ||
        step.run?.includes('run-many -t test') === true,
    ),
  );
});
