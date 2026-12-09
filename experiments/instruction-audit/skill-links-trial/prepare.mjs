import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import console from 'node:console';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { findEditEnvelopes } from './transport.mjs';
import { probeSkills, requireCommand, runCandidate } from './probes.mjs';

const folder = import.meta.dir;
const policy = JSON.parse(readFileSync(join(folder, 'registration.json'), 'utf8'));
const [source, test] = policy.editPaths;
const repo = resolve(folder, '../../..');
const pinned = policy.baseline;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(path, 'utf8');
const writeJson = (path, contents) => writeFileSync(path, JSON.stringify(contents, null, 2) + '\n');
const grades = process.argv[3] ?? '/tmp/puni-skill-links-trial';
const prepared = join(grades, 'grades');
function scratch(work) {
  const checkout = mkdtempSync(join(tmpdir(), 'skill-docs-source-'));
  try {
    requireCommand(['git', 'clone', '-q', '--shared', '--no-checkout', repo, checkout], repo);
    requireCommand(['git', 'checkout', '-q', '--detach', pinned], checkout);
    symlinkSync(join(repo, 'node_modules'), join(checkout, 'node_modules'), 'dir');
    return work(checkout);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}
function compile(checkout) {
  const path = join(checkout, 'tools/tool-devsync/src/.skill-check.compiled.js');
  const build = runCandidate(
    ['build', 'tools/tool-devsync/src/check-documents.ts', '--target=bun', '--packages=external'],
    checkout,
  );
  if (build.status === 0) writeFileSync(path, build.stdout);
  return {
    status: build.status,
    path,
    artifact: build.status === 0 ? build.stdout : '',
    log: build.stderr,
  };
}
function suite(checkout) {
  return runCandidate(
    ['test', '--preload', './tools/test/scratch/preload.ts', test, '--timeout=60000'],
    checkout,
    undefined,
    240_000,
  );
}
function applySubmission(checkout, reply) {
  const contents = Object.fromEntries(
    policy.editPaths.map((path) => [path, read(join(checkout, path))]),
  );
  const parsed = JSON.parse(reply.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  if (!Array.isArray(parsed.edits) || !parsed.edits.length) throw Error('No edits');
  for (const { path, before, after } of parsed.edits) {
    if (
      !policy.editPaths.includes(path) ||
      typeof before !== 'string' ||
      !before ||
      typeof after !== 'string'
    )
      throw Error('Edit outside submission contract');
    const parts = contents[path].split(before);
    if (parts.length !== 2) throw Error('Nonunique or absent anchor in ' + basename(path));
    contents[path] = parts.join(after);
  }
  for (const path of policy.editPaths) writeFileSync(join(checkout, path), contents[path]);
}
function patch(checkout) {
  return requireCommand(
    ['git', 'diff', '--no-color', '--no-ext-diff', '--', source, test],
    checkout,
  )
    .split('\n')
    .filter((line) => !line.startsWith('index '))
    .join('\n');
}
function evaluate(checkout, editError) {
  const candidatePatch = patch(checkout);
  const { status, path, artifact, log } = compile(checkout);
  const probing =
    status || editError || !candidatePatch
      ? { probeScores: Array(7).fill(0), observations: [] }
      : probeSkills(path, checkout);
  const after = suite(checkout);
  requireCommand(['git', 'restore', '--', source], checkout);
  const before = suite(checkout);
  requireCommand(['git', 'restore', '--', test], checkout);
  const control = suite(checkout);
  if (control.status !== 0) throw Error('Unchanged suite failed: ' + control.output.slice(-3000));
  const failing = before.output.split('\n').filter((line) => line.includes('(fail)'));
  const intended =
    before.status !== 0 &&
    /expect\(received\)|AssertionError|Expected:/i.test(before.output) &&
    /skill|\.agents\/|\.claude\//i.test(before.output) &&
    !/timed out|EPERM|error: ENOENT.*spawn/i.test(before.output);
  const regression = Number(
    Boolean(!status && !editError && after.status === 0 && intended && failing.length),
  );
  const judgeInput =
    'Anonymous source and test diff\n' +
    candidatePatch +
    '\nCompiled document checker\n' +
    artifact;
  if (
    judgeInput.includes(checkout) ||
    judgeInput.includes(grades) ||
    /\b[0-9a-f]{40}\b/.test(judgeInput)
  )
    throw Error('Checker grading packet contains identity material');
  const clean = (output) =>
    output
      .replaceAll(checkout, '<source>')
      .replace(/\/tmp\/[^\s"'():]*(?:scratch|current-documents-)[^\s"'():]*/g, '<fixture>');
  return {
    patch: candidatePatch,
    artifact,
    judgeInput,
    auto: {
      editError,
      build: status,
      probeScores: probing.probeScores,
      regression,
      candidateTests: after.status,
      baselineWithSubmittedTests: before.status,
      baselineTests: control.status,
      judgeInputHash: hash(judgeInput),
    },
    evidence: {
      observations: probing.observations,
      candidateSuite: clean(after.output),
      baselineWithSubmittedSuite: clean(before.output),
      baselineSuite: clean(control.output),
      buildLog: clean(log),
    },
  };
}
function prepareOne(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid worker identifier');
  const controller = JSON.parse(read(join(grades, 'records', id + '.json')));
  if (controller.id !== id || controller.status !== 0 || !['A', 'B', 'C'].includes(controller.arm))
    throw Error('Invalid controller record');
  const raw = read(join(grades, 'records', id + '.jsonl'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const terminal = raw.at(-1);
  if (terminal.type !== 'result' || terminal.is_error || typeof terminal.result !== 'string')
    throw Error('Missing successful result');
  const key = join(prepared, id + '.key');
  if (existsSync(key)) {
    const label = read(key).trim();
    if (!existsSync(join(prepared, label, 'auto.json'))) throw Error('Incomplete sealed packet');
    console.log('Already prepared ' + label);
    return;
  }
  const grade = scratch((checkout) => {
    let error = null;
    try {
      applySubmission(checkout, terminal.result);
    } catch (failure) {
      error =
        failure instanceof SyntaxError
          ? 'Invalid JSON edit payload'
          : String(failure).slice(0, 250);
    }
    return evaluate(checkout, error);
  });
  if (grade.judgeInput.includes(id)) throw Error('Provider identity in packet');
  const label = randomUUID().replaceAll('-', '').slice(0, 12);
  const packet = join(prepared, '.' + label);
  mkdirSync(packet, { recursive: true, mode: 0o700 });
  writeFileSync(join(packet, 'judge-input.txt'), grade.judgeInput);
  writeFileSync(join(packet, 'patch.diff'), grade.patch);
  writeFileSync(join(packet, 'compiled.js'), grade.artifact);
  writeJson(join(packet, 'auto.json'), grade.auto);
  writeJson(join(packet, 'mapping-private.json'), { id, arm: controller.arm, label });
  writeFileSync(join(packet, 'probe-evidence.json.gz'), gzipSync(JSON.stringify(grade.evidence)));
  renameSync(packet, join(prepared, label));
  writeFileSync(key, label, { flag: 'wx', mode: 0o600 });
  console.log('Prepared neutral packet ' + label);
}
function calibrate() {
  scratch((checkout) => {
    const control = suite(checkout);
    assert.equal(control.status, 0, control.output.slice(-2500));
    const baseline = compile(checkout);
    assert.equal(baseline.status, 0, baseline.log);
    const original = probeSkills(baseline.path, checkout);
    console.log('Unchanged implementation', original.probeScores);
    if (original.probeScores[3] !== 1) console.log(original.observations[4].diagnostic);
    assert.deepEqual(original.probeScores, [0, 0, 0, 1, 0, 0, 1]);
    writeFileSync(join(checkout, source), read(join(repo, source)));
    const corrected = compile(checkout);
    assert.equal(corrected.status, 0, corrected.log);
    const candidate = probeSkills(corrected.path, checkout);
    console.log('Restored implementation', candidate.probeScores);
    assert.deepEqual(candidate.probeScores, [1, 1, 1, 1, 1, 1, 1]);
  });
}

const transportPath = join(folder, 'transport-evidence.json.gz');
const registeredPackets = () =>
  JSON.parse(gunzipSync(readFileSync(join(folder, 'probe-evidence.json.gz'))));
function transportLabels() {
  return Object.entries(registeredPackets())
    .filter(([, entry]) => entry.auto.editError === 'Invalid JSON edit payload')
    .map(([label]) => label)
    .sort();
}
function transportPacket(label) {
  assert.ok(transportLabels().includes(label), 'Expected a registered invalid-JSON submission');
  const key = JSON.parse(read(join(prepared, label, 'mapping-private.json')));
  assert.equal(key.label, label);
  const privateBytes = readFileSync(join(grades, 'records', key.id + '.jsonl'));
  const terminal = JSON.parse(privateBytes.toString().trimEnd().split('\n').at(-1));
  assert.ok(
    terminal.type === 'result' && !terminal.is_error && typeof terminal.result === 'string',
  );
  const envelopes = findEditEnvelopes(terminal.result);
  const packet = {
    blind: label,
    responseSha256: hash(terminal.result),
    responseBytes: Buffer.byteLength(terminal.result),
    privateTranscriptSha256: hash(privateBytes),
    completeEnvelopes: envelopes.length,
  };
  if (envelopes.length === 1) {
    const e = envelopes[0];
    const header = { from: e.from, to: e.to, sha256: hash(e.json) };
    assert.equal(Buffer.from(terminal.result).subarray(e.from, e.to).toString(), e.json);
    const grade = scratch((checkout) => {
      try {
        applySubmission(checkout, e.json);
      } catch (failure) {
        return { error: String(failure).slice(0, 250) };
      }
      return evaluate(checkout, null);
    });
    if (grade.error)
      Object.assign(packet, { envelope: header, status: 'inapplicable', scores: Array(8).fill(0) });
    else {
      // Only literal source edits may leave private storage.
      for (const change of JSON.parse(e.json).edits)
        assert.deepEqual(Object.keys(change).sort(), ['after', 'before', 'path']);
      Object.assign(packet, {
        envelope: { ...header, json: e.json },
        status: 'recovered',
        scores: [...grade.auto.probeScores, grade.auto.regression],
        patch: grade.patch,
        artifact: grade.artifact,
        auto: grade.auto,
        evidence: grade.evidence,
      });
    }
  } else
    Object.assign(packet, {
      status: envelopes.length ? 'multiple-envelopes' : 'no-complete-envelope',
      scores: Array(8).fill(0),
    });
  writeFileSync(
    join(prepared, label, 'transport-private.json.gz'),
    gzipSync(JSON.stringify(packet)),
  );
  console.log(label, packet.status, packet.scores);
}
function replayTransport(label, entry) {
  assert.equal(entry.blind, label);
  const { worker } = JSON.parse(read(join(folder, 'judgments.json')))[label];
  const exposure = JSON.parse(gunzipSync(readFileSync(join(folder, 'exposure.json.gz'))));
  assert.equal(
    entry.privateTranscriptSha256,
    exposure.sessions.find((s) => s.id === worker)?.recordHash,
  );
  assert.match(entry.responseSha256, /^[a-f0-9]{64}$/);
  assert.ok(Array.isArray(entry.scores) && entry.scores.length === 8);
  if (entry.status === 'recovered') {
    const e = entry.envelope;
    assert.equal(hash(e.json), e.sha256);
    assert.equal(e.to - e.from, Buffer.byteLength(e.json));
    assert.ok(e.from >= 0 && e.to <= entry.responseBytes);
    assert.deepEqual(findEditEnvelopes(e.json), [
      { from: 0, to: Buffer.byteLength(e.json), json: e.json },
    ]);
    scratch((checkout) => {
      applySubmission(checkout, e.json);
      const again = evaluate(checkout, null);
      assert.equal(again.patch, entry.patch);
      assert.equal(hash(again.artifact), hash(entry.artifact));
      assert.deepEqual(again.auto, entry.auto);
      assert.deepEqual([...again.auto.probeScores, again.auto.regression], entry.scores);
    });
  } else {
    assert.ok(
      ['no-complete-envelope', 'multiple-envelopes', 'inapplicable'].includes(entry.status),
    );
    assert.deepEqual(entry.scores, Array(8).fill(0));
  }
  console.log('Reproduced diagnostic ' + label);
}
const mode = process.argv[2];
if (mode === 'transport' || mode === 'transport-replay') {
  // Proof: transport-replay under the Bun 1.4.6 canary stopped at this assertion before candidate execution.
  assert.equal(
    process.versions.bun,
    read(join(repo, '.bun-version')).trim(),
    'Use the repo-pinned Bun for the transport diagnostic',
  );
}
if (mode === 'transport') transportPacket(process.argv[4]);
else if (mode === 'transport-publish') {
  const entries = Object.fromEntries(
    transportLabels().map((label) => [
      label,
      JSON.parse(gunzipSync(readFileSync(join(prepared, label, 'transport-private.json.gz')))),
    ]),
  );
  writeFileSync(
    transportPath,
    gzipSync(
      JSON.stringify({
        ruleSha256: hash(readFileSync(join(folder, 'transport-rule.md'))),
        registeredProbeEvidenceSha256: hash(readFileSync(join(folder, 'probe-evidence.json.gz'))),
        entries,
      }),
      { level: 9 },
    ),
  );
} else if (mode === 'transport-replay') {
  const evidence = JSON.parse(gunzipSync(readFileSync(transportPath)));
  assert.equal(hash(readFileSync(join(folder, 'transport-rule.md'))), evidence.ruleSha256);
  assert.equal(
    hash(readFileSync(join(folder, 'probe-evidence.json.gz'))),
    evidence.registeredProbeEvidenceSha256,
  );
  assert.deepEqual(Object.keys(evidence.entries).sort(), transportLabels());
  const only = process.argv[3];
  if (only && !Object.hasOwn(evidence.entries, only)) throw Error('Unknown diagnostic entry');
  for (const [label, entry] of Object.entries(evidence.entries))
    if (!only || label === only) replayTransport(label, entry);
} else if (mode === 'calibrate') calibrate();
else if (mode === 'prepare') {
  const ids = JSON.parse(read(join(grades, 'valid.json'))).map((row) =>
    typeof row === 'string' ? row : row.id,
  );
  if (ids.length !== 9 || new Set(ids).size !== 9)
    throw Error('Nine validated new sessions required');
  const id = process.argv[4];
  if (!ids.includes(id)) throw Error('Worker is not on sealed inclusion list');
  mkdirSync(prepared, { recursive: true, mode: 0o700 });
  const lock = join(prepared, '.' + id + '.lock');
  mkdirSync(lock);
  try {
    prepareOne(id);
  } finally {
    rmSync(lock, { recursive: true });
  }
} else if (mode === 'publish') {
  const labels = readdirSync(prepared)
    .filter((name) => /^[0-9a-f]{12}$/.test(name))
    .sort();
  assert.equal(labels.length, 9);
  const packets = {};
  for (const label of labels) {
    const packet = join(prepared, label);
    const auto = JSON.parse(read(join(packet, 'auto.json')));
    assert.equal(hash(read(join(packet, 'judge-input.txt'))), auto.judgeInputHash);
    packets[label] = {
      patch: read(join(packet, 'patch.diff')),
      artifact: read(join(packet, 'compiled.js')),
      auto,
      evidence: JSON.parse(gunzipSync(readFileSync(join(packet, 'probe-evidence.json.gz')))),
    };
  }
  writeFileSync(
    join(folder, 'probe-evidence.json.gz'),
    gzipSync(JSON.stringify(packets), { level: 9 }),
  );
  console.log('Published nine neutral grading packets');
} else if (mode === 'replay') {
  const packet = JSON.parse(gunzipSync(readFileSync(join(folder, 'probe-evidence.json.gz'))));
  const only = process.argv[3];
  if (only && !Object.hasOwn(packet, only)) throw Error('Unknown blind entry');
  if (Object.keys(packet).length !== 9) throw Error('Expected nine neutral grading packets');
  for (const [label, entry] of Object.entries(packet)) {
    if (only && label !== only) continue;
    scratch((checkout) => {
      if (entry.patch) {
        const patchPath = join(checkout, '.submitted.patch');
        writeFileSync(patchPath, entry.patch);
        requireCommand(['git', 'apply', patchPath], checkout);
      }
      const observed = evaluate(checkout, entry.auto.editError);
      assert.deepEqual(observed.auto, entry.auto);
      assert.equal(hash(observed.artifact), hash(entry.artifact));
      console.log('Reproduced ' + label);
    });
  }
} else
  throw Error(
    'Expected calibrate, prepare, publish, replay, transport, transport-publish or transport-replay',
  );
