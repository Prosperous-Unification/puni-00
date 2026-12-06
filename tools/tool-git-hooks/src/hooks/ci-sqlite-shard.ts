import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

import { readJUnitReport } from '@shared/test-evidence';

/** Bun treats a missing or empty timings file as unweighted discovery. Require measured files before invoking it. */
function readTimings(path: string): string[] {
  const profile: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (
    typeof profile !== 'object' ||
    profile === null ||
    !('version' in profile) ||
    profile.version !== 1 ||
    !('files' in profile) ||
    typeof profile.files !== 'object' ||
    profile.files === null ||
    Array.isArray(profile.files)
  )
    throw new Error('Malformed SQLite timing profile ' + path);
  const entries = Object.entries(profile.files);
  if (
    entries.length === 0 ||
    !entries.every(
      ([file, ms]) => file.length > 0 && typeof ms === 'number' && Number.isFinite(ms) && ms >= 0,
    )
  )
    throw new Error('SQLite timing profile has no usable file inventory: ' + path);
  return Object.keys(profile.files).sort();
}

/** Run one native file shard and publish only its fresh coverage and measured file inventory. */
function runShard(shard: string | undefined): number {
  if (shard !== '1' && shard !== '2' && shard !== '3')
    throw new Error('Expected SQLite shard 1, 2 or 3');
  const profile = 'ci-test-timings.json';
  // Proof: accepting an empty baseline ran a healthy canonical test without the reviewed weights.
  readTimings(profile);
  const directory = mkdtempSync(join(tmpdir(), 'wbs-sqlite-ci-'));
  try {
    const timings = join(directory, 'timings.json');
    const junit = join(directory, 'junit.xml');
    copyFileSync(profile, timings);
    const child = Bun.spawnSync(
      [
        process.execPath,
        'test',
        '--coverage',
        '--coverage-reporter=lcov',
        '--coverage-dir=' + directory,
        '--timeout=30000',
        '--reporter=junit',
        '--reporter-outfile=' + junit,
        '--timings=' + timings,
        // Proof: omitting the update reported the baseline inventory, including its retired file.
        '--update-timings',
        // Proof: forcing every entry to 1/3 duplicated files in the native canonical union.
        '--shard=' + shard + '/3',
      ],
      { stdout: 'inherit', stderr: 'inherit' },
    );
    // Proof: Bun reported null exitCode for SIGTERM. Returning it made the cancelled leaf exit zero.
    if (child.signalCode) {
      const signal = Object.entries(constants.signals).find(([name]) => name === child.signalCode);
      if (!signal) throw new Error('Unknown SQLite shard signal ' + child.signalCode);
      return 128 + signal[1];
    }
    // Proof: suppressing this exit made the assigned file's actual assertion failure go green.
    if (child.exitCode !== 0) return child.exitCode;
    const cases = readJUnitReport(readFileSync(junit, 'utf8'));
    const passed = cases.filter((test) => test.outcome === 'passed').length;
    // Proof: an actual all-skipped file shard exited zero until its reported cases were checked.
    if (passed === 0 || cases.some((test) => test.outcome === 'failed'))
      throw new Error('SQLite shard has no successful test run');
    const files = readTimings(timings);
    const coverage = join(directory, 'lcov.info');
    if (statSync(coverage).size === 0) throw new Error('Missing SQLite shard coverage');
    const output = join('coverage', 'ci-' + shard);
    mkdirSync(output, { recursive: true });
    copyFileSync(coverage, join(output, 'lcov.info'));
    copyFileSync(timings, join(output, 'timings.json'));
    console.log(
      JSON.stringify({
        shard,
        head: process.env['GITHUB_SHA'],
        run: process.env['GITHUB_RUN_ID'],
        attempt: process.env['GITHUB_RUN_ATTEMPT'],
        files,
        passed,
        skipped: cases.length - passed,
      }),
    );
    return 0;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
if (import.meta.main) process.exitCode = runShard(process.argv[2]);
