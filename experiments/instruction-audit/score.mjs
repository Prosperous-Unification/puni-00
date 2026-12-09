import process from 'node:process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { format, resolveConfig } from 'prettier';

const base = process.argv[2] ?? '/tmp/puni-instruction-trial';
const output = process.argv[3] ?? import.meta.dir;
const grades = join(base, 'grades');
const read = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));
const protocol = read(join(import.meta.dir, 'protocol.json'));
const digest = (source) => createHash('sha256').update(source).digest('hex');
const protocolDigest = '2d3e291cef4dbdf8745537c3dfbd8e2bd9b967d37245175b3ceced91b97497fc';
if (digest(protocol) !== protocolDigest) throw Error('Scoring protocol changed since registration');
const exposure = json(process.argv[4] ?? join(output, 'exposure.json'));
if (
  exposure.conditions.length !== 3 ||
  exposure.conditions.some((arm) => arm.completed !== 3 || arm.valid !== 3)
)
  throw Error('Exposure audit incomplete');
const keys = readdirSync(grades)
  .filter((name) => name.endsWith('.key'))
  .map((name) => json(join(grades, name)));
if (keys.length !== 9 || new Set(keys.map((key) => key.label)).size !== 9)
  throw Error('Expected nine unique blinded packets');
const byWorker = new Map();
const assignments = readdirSync(join(base, 'records'))
  .filter((name) => name.endsWith('.jsonl'))
  .sort();
for (const [index, name] of assignments.entries()) {
  const assignment = json(join(base, 'records', name.slice(0, -1)));
  const observation = exposure.sessions[index];
  if (
    observation.arm !== assignment.arm ||
    name !== assignment.id + '.jsonl' ||
    observation.issues.length
  )
    throw Error('Exposure identity mismatch');
  byWorker.set(assignment.id, observation.worker);
}
const sealed = keys.map((key) => {
  const folder = join(grades, key.label);
  const auto = json(join(folder, 'auto.json'));
  const judge = json(join(folder, 'judge.json'));
  const input = read(join(folder, 'judge-input.txt'));
  if (
    auto.judgeInputHash !== digest(input) ||
    judge.model.length !== 1 ||
    !judge.model.every((name) => name.startsWith('claude-opus'))
  )
    throw Error('Grade identity mismatch');
  return { key, folder, auto, judge, input };
});
if (new Set(sealed.map((entry) => entry.judge.session)).size !== 9)
  throw Error('Reused judgment session');
const packets = [];
const rows = sealed
  .map(({ key, folder, auto, judge, input }) => {
    packets.push({
      blind: key.label,
      judgeInput: input,
      observations: judge.score.reason,
      judgePoints: {
        implementation: judge.score.implementation,
        regression: judge.score.regression,
      },
      probes: auto.probeScores,
      candidateTest: read(join(folder, 'candidate.log')),
      originalWithSubmittedTest: read(join(folder, 'baseline-with-submitted-tests.log')),
      baselineTest: read(join(folder, 'baseline.log')),
    });
    const automated = auto.editError
      ? 0
      : auto.probeScores.reduce((sum, point) => sum + point, 0) + auto.regression;
    const subjective = judge.score.implementation + judge.score.regression;
    return {
      worker: byWorker.get(key.id),
      arm: key.arm,
      blind: key.label,
      automated,
      judge: subjective,
      total: automated + subjective,
      probePoints: auto.probeScores,
      submittedRegression: auto.regression,
      editError: auto.editError,
      judgeModel: judge.model,
      judgeReason: judge.score.reason,
      judgeInputSha256: auto.judgeInputHash,
    };
  })
  .sort(
    (left, right) => left.arm.localeCompare(right.arm) || left.blind.localeCompare(right.blind),
  );
const medians = {};
for (const arm of ['A', 'B', 'C']) {
  const scores = rows
    .filter((row) => row.arm === arm)
    .map((row) => row.total)
    .sort((a, b) => a - b);
  if (scores.length !== 3) throw Error('Expected three scored workers per arm');
  medians[arm] = scores[1];
}
let retained = 'C';
for (const candidate of ['B', 'A'])
  if (medians[candidate] >= medians[retained] + 2) retained = candidate;
writeFileSync(
  join(output, 'scorecard.json'),
  await format(JSON.stringify({ protocolSha256: protocolDigest, retained, medians, rows }), {
    ...(await resolveConfig(import.meta.filename)),
    parser: 'json',
  }),
);
writeFileSync(
  join(output, 'blind-evidence.json.gz'),
  gzipSync(JSON.stringify(packets), { level: 9 }),
);
console.log({ medians, retained, replicates: rows.length });
