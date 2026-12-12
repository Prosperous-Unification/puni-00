import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeBrowserJson, readJUnitReport } from '@shared/test-evidence';

const backendFile = 'apps/wbs/be-01/src/controller/work-package.controller.db.test.ts';
const oauthFile = 'apps/wbs/mcp-01/src/oauth.test.ts';
const workflowBudgetFile = 'apps/wbs/mcp-01/src/connected-command-parity.test.ts';
const workflowBudgetCases = [0, 150].map(
  (rows) => `MCP progress update stays within both budgets with ${String(rows)} extra rows`,
);
const performanceFile = 'tools/tool-devsync/src/performance-level.test.ts';
const performanceCase =
  'passes one exact selection environment to child setup, services, discovery and execution despite mutation and descriptor overrides';
const schemaFile = 'tools/tool-deploy/src/k8s/execute-adapter.test.ts';
const schemaCases = [
  'requires the explicit catalogue owner for a new k3s fixture before ordinary migration',
  'migrates, captures a verified snapshot and rolls back to the captured baseline',
];
const refreshCases = [
  'renews the client at each refresh, so it outlives a lapsed family for re-authorization',
  'renews a client only on a successful refresh',
];
const remoteFile = 'tools/tool-remote-scripts/src/lib/docker-exec.test.ts';
const remoteGateFile = 'tools/tool-remote-scripts/test/gate-node.test.ts';
const remoteGateCase =
  'the retired Remote gate refuses before looking up tools or installing dependencies';
const remoteCases = [
  'production streaming boundary refuses incomplete frames from its exact CLI before ACK',
  'production streaming boundary refuses stdout-bound',
  'production streaming boundary refuses stderr-bound',
  'production streaming boundary refuses stderr-contract',
  'production streaming exec hard abort terminates its exact stalled subprocess',
];
const stepFiles = [
  'libs/wbs/domain/domain/src/step-catalogue/resolve-steps.test.ts',
  'apps/wbs/be-01/src/service/replay-orchestrator.test.ts',
];
const stepCatalogueCases = [
  {
    file: 'libs/wbs/adapters/store-memory/src/testing/current-birth-response.test.ts',
    names: [
      'current Memory service birth preserves its reply across an actual later catalogue rename',
    ],
  },
  {
    file: 'libs/wbs/adapters/store-sqlite/src/testing/current-birth-response.db.test.ts',
    names: [
      'current SQLite service birth returns actual catalogue steps (catalogue=false)',
      'current SQLite service birth returns actual catalogue steps (catalogue=true)',
      'current SQLite service birth preserves its reply across an actual later catalogue rename',
    ],
  },
  {
    file: 'libs/wbs/adapters/store-sqlite/src/testing/current-project-birth.db.test.ts',
    names: [
      'current combined project birth returns actual inherited organization steps and creator authority',
      'current combined project birth rolls back its entire owner when newborn explicit values disappear',
    ],
  },
  {
    file: 'libs/wbs/application/core/src/service/per-leaf-slices.test.ts',
    names: [
      'current slices follow each leaf order and keep a zero-step boundary',
      'current slicing refuses a missing required leaf inventory',
      'current slicing refuses unestimated step identities outside package policies',
      'current slicing refuses repeated identities within a leaf',
      'current slicing refuses a package-owned estimate outside its leaf resolution',
      'Fast and solver request share mixed descendant edges and zero-step boundaries',
      'holding every matching descendant suppresses that constraint without hiding its authored input',
      'held reduction does not hide a selector with no original matching descendants',
      'held reduction refuses a missing descendant owner instead of dropping an invalid constraint',
      'held reduction keeps remaining matching descendants as constraints',
      'held reduction refuses absent descendant slices even when another descendant matches',
    ],
  },
  {
    file: 'apps/wbs/be-01/src/controller/current-global-step-catalogue.controller.db.test.ts',
    names: [
      'current global catalogue HTTP project manifest follows actual empty-project revision and ordered binding changes',
    ],
  },
  {
    file: 'apps/wbs/be-01/src/controller/catalogue-import.controller.db.test.ts',
    names: [
      'mounted import rejects malformed definition flags and groups unknown codes without writes',
      'mounted import requires project settings for definition and binding, but reuse needs no extra edit grant',
    ],
  },
  {
    file: 'libs/wbs/adapters/store-sqlite/src/testing/catalogue-import.test.ts',
    names: [
      'actual SQLite catalogue import values',
      'actual SQLite catalogue import own-cycle',
      'actual SQLite catalogue import own-acyclic',
      'actual SQLite catalogue import legacy-graph-fault',
    ],
  },
];
const backendCases = [
  'reads UTC until set, stores Europe/Kyiv, and the read carries it',
  'refuses Kyiv 422 invalid_timezone and keeps the zone',
  'writes a zone with another setting in one PATCH',
];
const browserCases = [
  'offers the account’s work packages, Create and Import, and remembers the one opened',
  'imports a plan from the card and opens it',
  'authors and reads scoped Step bindings through organization, space and project settings',
];

/** A successful runner exit must include every named functional case, exactly once. */
export function assertSmokeCases(
  lane: string,
  expected: readonly string[],
  cases: readonly { readonly name: string; readonly outcome: string }[],
): void {
  // Proof: ignoring case outcome admitted a skipped smoke in pr-fast-workflow.test.ts.
  if (
    cases.length !== expected.length ||
    !expected.every(
      (name) =>
        cases.filter((test) => test.name === name && test.outcome === 'passed').length === 1,
    )
  ) {
    throw new Error(`${lane} smoke did not pass every expected case: ${JSON.stringify(cases)}`);
  }
}

async function run(command: string[], env = process.env): Promise<void> {
  const child = Bun.spawn(command, { env, stdout: 'inherit', stderr: 'inherit' });
  const status = await child.exited;
  if (status !== 0) throw new Error(`${command.join(' ')} exited ${String(status)}`);
}

async function runBunCases(
  files: string[],
  report: string,
  options: string[] = [],
  env = process.env,
) {
  await run(
    [
      process.execPath,
      'test',
      ...files.map((file) => './' + file),
      ...options,
      '--reporter=junit',
      '--reporter-outfile=' + report,
    ],
    env,
  );
  return readJUnitReport(await Bun.file(report).text());
}

/** Runs the selected functional cases and verifies the runner evidence. */
async function runSmoke(lane: string): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), 'puni-functional-smoke-'));
  try {
    if (lane === 'http') {
      const backend = await runBunCases([backendFile], join(directory, 'backend.xml'));
      assertSmokeCases(
        'HTTP/SQLite',
        backendCases,
        backend.filter(({ file }) => file === backendFile),
      );
    } else if (lane === 'mcp-refresh') {
      const cases = await runBunCases([oauthFile], join(directory, 'refresh.xml'), [
        '-t',
        refreshCases.join('|'),
      ]);
      // Bun reports unrelated filtered cases as skipped. A selected skip still belongs to the required evidence.
      // Proof: skipping, removing or duplicating a required case and executing an extra case each fail the native fixture.
      const reported = cases.filter(
        (test) => test.outcome !== 'skipped' || refreshCases.includes(test.name),
      );
      if (reported.some((test) => test.file !== oauthFile))
        throw new Error('MCP refresh smoke reported another file');
      assertSmokeCases('MCP refresh', refreshCases, reported);
      console.log('MCP refresh smoke passed both named OAuth cases.');
    } else if (lane === 'mcp-workflow-budget') {
      const cases = await runBunCases([workflowBudgetFile], join(directory, 'budget.xml'), [
        '-t',
        workflowBudgetCases.join('|'),
      ]);
      const reported = cases.filter(
        (test) => test.outcome !== 'skipped' || workflowBudgetCases.includes(test.name),
      );
      if (reported.some((test) => test.file !== workflowBudgetFile))
        throw new Error('MCP workflow budget smoke reported another file');
      assertSmokeCases('MCP workflow budget', workflowBudgetCases, reported);
    } else if (lane === 'remote-exec') {
      const files = [remoteFile, remoteGateFile];
      const cases = await runBunCases(files, join(directory, 'remote-exec.xml'));
      if (cases.some((test) => !files.includes(test.file)))
        throw new Error('Remote exec smoke reported another file');
      // Proof: skipping the real stderr-contract case left Bun green but failed this Nx target.
      assertSmokeCases(
        'Remote exec',
        remoteCases,
        cases.filter((test) => test.file === remoteFile),
      );
      assertSmokeCases(
        'Remote gate',
        [remoteGateCase],
        cases.filter((test) => test.file === remoteGateFile),
      );
    } else if (lane === 'performance') {
      const cases = await runBunCases(
        [performanceFile],
        join(directory, 'performance.xml'),
        ['--preload', './tools/test/scratch/preload.ts', '-t', performanceCase],
        { ...process.env, TMPDIR: directory },
      );
      // Proof: a named Bun skip still exits zero and fails the Performance smoke fixture.
      const reported = cases.filter(
        (test) => test.outcome !== 'skipped' || test.name === performanceCase,
      );
      assertSmokeCases('Performance', [performanceCase], reported);
      console.log('Performance smoke passed the selection environment case.');
    } else if (lane === 'schema') {
      // Proof: without TMPDIR the real seed left its copied migrations after smoke and the fixture failed.
      const cases = await runBunCases(
        [schemaFile],
        join(directory, 'schema.xml'),
        ['--preload', './tools/test/scratch/preload.ts', '-t', schemaCases.join('|')],
        { ...process.env, TMPDIR: directory },
      );
      // Proof: the schema smoke fixture passed with both cases and failed when Bun reported rollback as skipped.
      const reported = cases.filter(
        (test) => test.outcome !== 'skipped' || schemaCases.includes(test.name),
      );
      assertSmokeCases('Kubernetes schema', schemaCases, reported);
      console.log('Kubernetes schema smoke passed the seed and rollback cases.');
    } else if (lane === 'steps') {
      const cases = await runBunCases(stepFiles, join(directory, 'steps.xml'));
      // Proof: Bun returned success with the replay file absent or skipped; require both files and every outcome.
      for (const file of stepFiles) {
        const reported = cases.filter((test) => test.file === file);
        if (reported.length === 0 || reported.some((test) => test.outcome !== 'passed'))
          throw new Error(
            'Step contracts missing or not passed in ' + file + ': ' + JSON.stringify(reported),
          );
      }
      console.log('Step contracts passed ' + String(cases.length) + ' cases across both files.');
      const expected = stepCatalogueCases.flatMap(({ names }) => names);
      const selected = expected.map((name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
      const catalogue = await runBunCases(
        stepCatalogueCases.map(({ file }) => file),
        join(directory, 'catalogue.xml'),
        ['-t', selected.join('|')],
      );
      const reported = catalogue.filter(
        (test) => test.outcome !== 'skipped' || expected.includes(test.name),
      );
      if (
        reported.some(
          (test) =>
            !stepCatalogueCases.some(
              ({ file, names }) => test.file === file && names.includes(test.name),
            ),
        )
      ) {
        throw new Error('Step catalogue smoke reported a case outside its expected file');
      }
      assertSmokeCases('Step catalogue', expected, reported);
    } else if (lane === 'browser') {
      const { ordinaryBrowserConfig, runOrdinaryBrowser } =
        await import('@shared/browser-fixture/ordinary-browser');
      await run([process.execPath, 'run', 'tools/dev/setup.ts']);
      const browserReport = join(directory, 'browser.json');
      await runOrdinaryBrowser(
        [
          '--project=chromium',
          '--reporter=list,json',
          '(^|/)(home|scoped-step-settings)\\.spec\\.ts$',
        ],
        { ...process.env, CI: '1', PLAYWRIGHT_JSON_OUTPUT_FILE: browserReport },
      );
      const browser = decodeBrowserJson(
        await Bun.file(browserReport).json(),
        process.cwd(),
        ordinaryBrowserConfig,
        ['chromium'],
        'run',
        0,
      );
      assertSmokeCases(
        'Chromium',
        browserCases,
        browser.cases.map(({ titlePath, status }) => ({
          name: titlePath.join(' › '),
          outcome: status,
        })),
      );
    } else
      throw new Error(
        'Expected http, browser, steps, mcp-refresh, mcp-workflow-budget, remote-exec, performance or schema smoke',
      );
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

if (import.meta.main) {
  if (process.argv.length === 2) {
    await runSmoke('http');
    await runSmoke('browser');
  } else await runSmoke(process.argv[2]);
}
