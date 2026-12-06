import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readJUnitReport } from '@shared/test-evidence';

const architecture = [
  'src/module-boundaries.test.ts',
  'src/ports/event-port-boundaries.test.ts',
  'src/ports/sideways-type-boundaries.test.ts',
];

/** Join each Bun child before starting the next so ordinary LCOV and the TypeScript checkers occupy separate heaps. */
async function runCases(args: string[], report: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      'test',
      ...args,
      '--timeout=10000',
      '--reporter=junit',
      '--reporter-outfile=' + report,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  // Proof: ignoring the child exit accepted a failing ordinary case alongside a passing one.
  if ((await child.exited) !== 0) throw new Error('Core test run failed: ' + args.join(' '));
  return readJUnitReport(await Bun.file(report).text());
}

const directory = await mkdtemp(join(tmpdir(), 'core-test-reports-'));
try {
  const ordinary = await runCases(
    [
      'src',
      '--coverage',
      '--coverage-reporter=lcov',
      '--path-ignore-patterns={' + architecture.join(',') + '}',
    ],
    join(directory, 'ordinary.xml'),
  );
  // Proof: omitting the ordinary outcome guard admitted a native run with only a skipped ordinary case.
  if (!ordinary.some((test) => test.outcome === 'passed'))
    throw new Error('No ordinary core case passed');
  const cases = await runCases(
    architecture.map((file) => './' + file),
    join(directory, 'architecture.xml'),
  );
  for (const file of architecture) {
    const reported = cases.filter((test) => test.file === file);
    // Proof: omitting this guard accepted the real Bun report with a skipped architecture file.
    if (reported.length === 0 || reported.some((test) => test.outcome !== 'passed'))
      throw new Error('Architecture cases missing or not passed in ' + file);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
