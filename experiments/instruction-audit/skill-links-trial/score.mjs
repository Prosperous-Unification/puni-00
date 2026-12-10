import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import process from 'node:process';
import console from 'node:console';
import { root, digest } from './worker.mjs';

const folder = import.meta.dir;
const json = (path) => JSON.parse(readFileSync(path));
const compressed = (path) => JSON.parse(gunzipSync(readFileSync(path)).toString());
const packets = compressed(join(folder, 'probe-evidence.json.gz'));
const exposures = compressed(join(folder, 'exposure.json.gz'));
const mode = process.argv[2],
  file = join(folder, 'judgments.json'),
  report = join(folder, 'scorecard.json');
const labels = Object.keys(packets).sort();
assert.equal(labels.length, 9);
let judgments;
if (mode === 'collect') {
  const grades = join(root, 'grades');
  const keys = readdirSync(grades)
    .filter((x) => /^[0-9a-f]{12}$/.test(x))
    .sort();
  assert.deepEqual(keys, labels);
  // Confirm all nine sealed grades before reading any blind-to-arm mapping.
  const sealed = Object.fromEntries(keys.map((k) => [k, json(join(grades, k, 'judge.json'))]));
  judgments = Object.fromEntries(
    keys.map((blind) => {
      const m = json(join(grades, blind, 'mapping-private.json')),
        j = sealed[blind];
      assert.equal(m.label, blind);
      const worker = digest('skill-reference-' + m.id).slice(0, 14);
      assert.ok(exposures.sessions.some((s) => s.id === worker && s.arm === m.arm));
      return [blind, { worker, ...j }];
    }),
  );
  writeFileSync(file, JSON.stringify(judgments, null, 2) + '\n');
} else {
  assert.equal(mode, 'verify');
  judgments = json(file);
}
assert.deepEqual(Object.keys(judgments).sort(), labels);
const entries = labels.map((blind) => {
  const { patch, artifact, auto } = packets[blind];
  const j = judgments[blind];
  const session = exposures.sessions.find((s) => s.id === j.worker);
  assert.ok(session);
  const inputDigest = digest(
    'Anonymous source and test diff\n' + patch + '\nCompiled document checker\n' + artifact,
  );
  assert.equal(j.judgeInputHash, auto.judgeInputHash);
  assert.equal(j.judgeInputHash, inputDigest);
  assert.deepEqual(j.capabilities, {
    tools: [],
    mcpServers: [],
    skills: [],
    additionalDirectories: [],
  });
  assert.ok(j.model.startsWith('claude-opus-'));
  assert.ok(
    auto.probeScores.length === 7 &&
      [...auto.probeScores, auto.regression, j.score.implementation, j.score.regression].every(
        (n) => [0, 1].includes(n),
      ),
  );
  const automated = auto.editError ? 0 : auto.probeScores.reduce((a, b) => a + b, auto.regression);
  const judge = j.score.implementation + j.score.regression;
  return {
    worker: j.worker,
    blind,
    arm: session.arm,
    automated,
    judge,
    total: automated + judge,
    probePoints: auto.probeScores,
    submittedRegression: auto.regression,
    editFailure: Boolean(auto.editError),
    judgeModel: j.model,
    judgeReason: j.score.reason,
    judgeInputHash: inputDigest,
  };
});
assert.equal(new Set(entries.map((e) => e.worker)).size, 9);
const byArm = {};
for (const arm of ['A', 'B', 'C']) {
  const rows = entries.filter((e) => e.arm === arm);
  assert.equal(rows.length, 3);
  const scores = rows.map((e) => e.total).sort((a, b) => a - b);
  byArm[arm] = { scores, median: scores[1], range: [scores[0], scores[2]], validReplicates: 3 };
}
let retained = 'C';
const comparisons = [];
for (const candidate of ['B', 'A']) {
  const against = retained,
    difference = byArm[candidate].median - byArm[against].median;
  if (difference >= 2) retained = candidate;
  comparisons.push({ candidate, against, difference, required: 2, retained });
}
const scorecard = {
  registrationSha256: digest(readFileSync(join(folder, 'registration.json'))),
  scoredSessions: 9,
  invalidWorkerSessions: 0,
  validJudges: 9,
  invalidJudgeAttempts: Object.values(judgments).reduce(
    (sum, entry) => sum + (entry.priorInvalidAttempts ?? []).length,
    0,
  ),
  byArm,
  comparisons,
  retainedForFamily: retained,
  entries,
};
if (mode === 'collect') writeFileSync(report, JSON.stringify(scorecard, null, 2) + '\n');
else assert.deepEqual(json(report), scorecard);
console.log(byArm, comparisons);
