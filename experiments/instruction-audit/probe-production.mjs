import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { probeSkills, requireCommand, runCandidate } from './skill-links-trial/probes.mjs';

const checkout = resolve(process.argv[2] ?? '.');
const build = mkdtempSync(join(checkout, '.instruction-probes-'));
// The document checker resolves its sibling workspace tools relative to its own entry point.
const checkerPath = join(
  checkout,
  'tools/tool-devsync/src',
  '.instruction-probe-' + randomUUID() + '.js',
);
let createdChecker = false;
try {
  const checker = runCandidate(
    ['build', 'tools/tool-devsync/src/check-documents.ts', '--target=bun', '--packages=external'],
    checkout,
  );
  assert.equal(checker.status, 0, checker.stderr);
  writeFileSync(checkerPath, checker.stdout, { flag: 'wx' });
  createdChecker = true;
  const { probeScores: document, observations } = probeSkills(checkerPath, checkout);
  if (document.includes(0)) process.stderr.write(JSON.stringify(observations) + '\n');

  const calendarPath = join(build, 'workday.js');
  requireCommand(
    [
      process.execPath,
      'build',
      'libs/wbs/domain/domain/src/workday.ts',
      '--target=bun',
      '--outfile',
      calendarPath,
    ],
    checkout,
  );
  const calendar = JSON.parse(
    requireCommand([process.execPath, join(import.meta.dir, 'probes.ts'), calendarPath], checkout),
  );
  process.stdout.write(JSON.stringify({ calendar, document }) + '\n');
  for (const scores of [calendar, document]) assert.deepEqual(scores, Array(7).fill(1));
} finally {
  if (createdChecker) rmSync(checkerPath);
  rmSync(build, { recursive: true, force: true });
}
