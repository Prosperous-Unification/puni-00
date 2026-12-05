import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeBrowserJson, readJUnitReport } from '@shared/test-evidence';

const backendFile = 'apps/wbs/be-01/src/controller/work-package.controller.db.test.ts';
const backendCases = [
  'reads UTC until set, stores Europe/Kyiv, and the read carries it',
  'refuses Kyiv 422 invalid_timezone and keeps the zone',
  'writes a zone with another setting in one PATCH',
];
const browserConfig = 'apps/wbs/fe-01/playwright.config.ts';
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

/** Runs the real mounted HTTP/SQLite tests and the ordinary three-process Chromium stack. */
async function runSmoke(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), 'puni-functional-smoke-'));
  try {
    const backendReport = join(directory, 'backend.xml');
    await run([
      process.execPath,
      'test',
      `./${backendFile}`,
      '--reporter=junit',
      `--reporter-outfile=${backendReport}`,
    ]);
    const backend = readJUnitReport(await Bun.file(backendReport).text());
    assertSmokeCases(
      'HTTP/SQLite',
      backendCases,
      backend.filter(({ file }) => file === backendFile),
    );

    await run([process.execPath, 'run', 'tools/dev/setup.ts']);
    const browserReport = join(directory, 'browser.json');
    await run(
      [
        process.execPath,
        'x',
        'playwright',
        'test',
        '--config',
        browserConfig,
        '--project=chromium',
        '--reporter=list,json',
        '(^|/)(home|scoped-step-settings)\\.spec\\.ts$',
      ],
      { ...process.env, CI: '1', PLAYWRIGHT_JSON_OUTPUT_FILE: browserReport },
    );
    const browser = decodeBrowserJson(
      await Bun.file(browserReport).json(),
      process.cwd(),
      browserConfig,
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
    console.log(
      `Functional smoke passed ${String(backendCases.length)} HTTP/SQLite and ${String(browserCases.length)} Chromium cases.`,
    );
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

if (import.meta.main) await runSmoke();
