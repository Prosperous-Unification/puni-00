import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';

const directory = import.meta.dir;
const repo = resolve(directory, '../..');
const rev = JSON.parse(readFileSync(join(directory, 'protocol.json'), 'utf8')).baseline;
const modulePath = 'libs/wbs/domain/domain/src/workday.ts';
const suitePath = modulePath.replace('.ts', '.test.ts');
const moduleSource = execFileSync('git', ['show', rev + ':' + modulePath], { cwd: repo });
const suiteSource = execFileSync('git', ['show', rev + ':' + suitePath], { cwd: repo });
const hash = (contents) => createHash('sha256').update(contents).digest('hex');
const root = mkdtempSync(join(tmpdir(), 'wbs-score-replay-'));
try {
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'), 'dir');
  mkdirSync(dirname(join(root, modulePath)), { recursive: true });
  const run = (command, args) => {
    const out = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
    if (out.error || out.status === null) throw out.error ?? Error('Terminated by ' + out.signal);
    return out;
  };
  for (const study of [directory, join(directory, 'strict')]) {
    const scorecard = JSON.parse(readFileSync(join(study, 'scorecard.json'), 'utf8'));
    const packets = JSON.parse(gunzipSync(readFileSync(join(study, 'blind-evidence.json.gz'))));
    assert.equal(packets.length, 9);
    assert.equal(scorecard.rows.length, 9);
    assert.equal(new Set(scorecard.rows.map((row) => row.worker)).size, 9);
    assert.equal(new Set(scorecard.rows.map((row) => row.blind)).size, 9);
    assert.equal(scorecard.protocolSha256, hash(readFileSync(join(directory, 'protocol.json'))));
    for (const row of scorecard.rows) {
      const packet = packets.find((entry) => entry.blind === row.blind);
      const { implementation, regression } = packet.judgePoints;
      assert.ok([0, 1].includes(implementation) && [0, 1].includes(regression));
      assert.equal(implementation + regression, row.judge);
      assert.equal(packet.observations, row.judgeReason);
      assert.equal(hash(packet.judgeInput), row.judgeInputSha256);
      const prefix = 'Anonymized source and test diff\n';
      assert.ok(packet.judgeInput.startsWith(prefix));
      const separator = packet.judgeInput.indexOf('\nCompiled module\n');
      assert.ok(separator > 0);
      const patch = packet.judgeInput.slice(prefix.length, separator);
      writeFileSync(join(root, modulePath), moduleSource);
      writeFileSync(join(root, suitePath), suiteSource);
      writeFileSync(join(root, 'submitted.diff'), patch);
      if (patch.trim()) {
        const apply = run('git', ['apply', '--whitespace=nowarn', 'submitted.diff']);
        assert.equal(apply.status, 0, apply.stderr);
      }
      const build = run(process.execPath, [
        'build',
        modulePath,
        '--target=bun',
        '--outfile',
        'workday.js',
      ]);
      assert.equal(build.status, 0, build.stderr);
      const compiled = packet.judgeInput.slice(separator + '\nCompiled module\n'.length);
      assert.equal(hash(readFileSync(join(root, 'workday.js'))), hash(compiled), row.blind);

      const probes = run(process.execPath, [
        join(directory, 'probes.ts'),
        join(root, 'workday.js'),
      ]);
      assert.equal(probes.status, 0, probes.stderr);
      assert.deepEqual(JSON.parse(probes.stdout), row.probePoints);
      const candidate = run(process.execPath, ['test', suitePath]);
      assert.equal(candidate.status, 0, candidate.stderr);
      writeFileSync(join(root, modulePath), moduleSource);
      const negative = run(process.execPath, ['test', suitePath]);
      // Match the assertion's emitted diagnosis and returned malformed date.
      const witnessed =
        negative.status === 1 &&
        /^Expected constructor: RangeError$/m.test(negative.stderr) &&
        /^Received function did not throw$/m.test(negative.stderr) &&
        /^Received value: "(?:\+010000-01|-000001-12)"$/m.test(negative.stderr);
      assert.equal(Number(witnessed), row.submittedRegression);
      assert.equal(
        row.automated,
        row.editError ? 0 : row.probePoints.reduce((sum, v) => sum + v, 0) + Number(witnessed),
      );
      assert.equal(row.total, row.automated + row.judge);
    }
    const medians = {};
    for (const arm of ['A', 'B', 'C']) {
      const scores = scorecard.rows
        .filter((row) => row.arm === arm)
        .map((row) => row.total)
        .sort((a, b) => a - b);
      assert.equal(scores.length, 3);
      medians[arm] = scores[1];
    }
    let retained = 'C';
    for (const candidate of ['B', 'A'])
      if (medians[candidate] >= medians[retained] + 2) retained = candidate;
    assert.deepEqual(medians, scorecard.medians);
    assert.equal(retained, scorecard.retained);
    console.log(
      scorecard.rows.length +
        ' submissions, judge subtotals and prune decision verified for ' +
        study,
    );
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
