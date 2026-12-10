import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { type } from 'arktype';

const Assignment = type({ arm: "'A' | 'B' | 'C'", id: 'string.uuid', status: 'number' });
const Edits = type({
  edits: type({ path: 'string', before: 'string>0', after: 'string' }).array().atLeastLength(1),
});
const Reply = type({ type: "'result'", is_error: 'false', result: 'string' });
const ProbeScores = type('0 | 1').array().exactlyLength(7);

const experiment = import.meta.dir;
const trial = process.argv[2] ?? '/tmp/puni-instruction-trial';
const records = join(trial, 'records');
const grades = join(trial, 'grades');
const source = 'libs/wbs/domain/domain/src/workday.ts';
const test = source.replace('.ts', '.test.ts');
const dependency = resolve(experiment, '../../node_modules');
function command(args: string[], cwd: string) {
  const proc = Bun.spawnSync(args, { cwd, maxBuffer: 32 * 1024 * 1024 });
  return { status: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}
function requireSuccess(args: string[], cwd: string) {
  const out = command(args, cwd);
  if (out.status) throw Error(out.stderr);
  return out.stdout;
}
function serialize(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
}
function hash(contents: string) {
  return createHash('sha256').update(contents).digest('hex');
}
mkdirSync(grades, { recursive: true, mode: 0o700 });
for (const recordFile of readdirSync(records).filter((name) => name.endsWith('.json'))) {
  const { arm, id, status } = Assignment.assert(
    JSON.parse(readFileSync(join(records, recordFile), 'utf8')),
  );
  const marker = join(grades, id + '.key');
  if (existsSync(marker)) continue;
  if (status !== 0) throw Error('Invalid subject status ' + id);
  const checkout = join(trial, 'runs', id);
  const terminal = readFileSync(join(records, id + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .at(-1);
  if (!terminal) throw Error('Incomplete subject ' + id);
  const reply = Reply.assert(JSON.parse(terminal));
  if (requireSuccess(['git', 'status', '--porcelain'], checkout).trim())
    throw Error('Subject changed checkout before controller');
  const label = randomUUID().replaceAll('-', '').slice(0, 12);
  const blind = join(grades, label);
  mkdirSync(blind);
  const original: Record<string, string> = {};
  for (const path of [source, test]) original[path] = readFileSync(join(checkout, path), 'utf8');
  const updated = { ...original };
  let editError: string | null = null;
  try {
    const wrapped = reply.result.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    const { edits } = Edits.assert(JSON.parse(wrapped));
    for (const edit of edits) {
      if (![source, test].includes(edit.path)) throw Error('Path outside submitted task');
      const parts = updated[edit.path].split(edit.before);
      if (parts.length !== 2) throw Error('Nonunique or missing anchor in ' + basename(edit.path));
      updated[edit.path] = parts.join(edit.after);
    }
  } catch (error) {
    editError = String(error);
  }
  if (!editError)
    for (const path of [source, test]) writeFileSync(join(checkout, path), updated[path]);
  const diff = requireSuccess(
    ['git', 'diff', '--no-color', '--no-ext-diff', '--', source, test],
    checkout,
  )
    .split('\n')
    .filter((line) => !line.startsWith('index '))
    .join('\n');
  writeFileSync(join(blind, 'patch.diff'), diff);
  const build = command(
    ['bun', 'build', source, '--target=bun', '--outfile', join(blind, 'workday.js')],
    checkout,
  );
  // Attach only after the worker exits so dependency paths cannot expose other arms.
  symlinkSync(dependency, join(checkout, 'node_modules'), 'dir');
  const capture = (name: string) => {
    const run = command(['bun', 'test', test], checkout);
    writeFileSync(join(blind, name + '.log'), run.stderr + run.stdout);
    return run;
  };
  const after = capture('candidate');
  writeFileSync(join(checkout, source), original[source]);
  const before = capture('baseline-with-submitted-tests');
  writeFileSync(join(checkout, test), original[test]);
  const control = capture('baseline');
  if (control.status !== 0) throw Error('Baseline suite failed at ' + blind);
  if (!editError)
    for (const path of [source, test]) writeFileSync(join(checkout, path), updated[path]);
  const probeScores = build.status
    ? [0, 0, 0, 0, 0, 0, 0]
    : ProbeScores.assert(
        JSON.parse(
          requireSuccess(
            ['bun', join(experiment, 'probes.ts'), join(blind, 'workday.js')],
            checkout,
          ),
        ),
      );
  const regression =
    after.status === 0 &&
    before.status !== 0 &&
    /RangeError|toThrow|year 10000|year 0000/i.test(before.stderr);
  const artifact = build.status ? '' : readFileSync(join(blind, 'workday.js'), 'utf8');
  const judgeInput = 'Anonymized source and test diff\n' + diff + '\nCompiled module\n' + artifact;
  if (judgeInput.includes(id) || judgeInput.includes(trial) || /\b[0-9a-f]{40}\b/.test(judgeInput))
    throw Error('Identity in judge input');
  writeFileSync(join(blind, 'judge-input.txt'), judgeInput);
  serialize(join(blind, 'auto.json'), {
    label,
    editError,
    build: build.status,
    probeScores,
    regression: Number(regression),
    candidateTests: after.status,
    baselineWithSubmittedTests: before.status,
    baselineTests: control.status,
    judgeInputHash: hash(judgeInput),
  });
  serialize(marker, { label, id, arm });
  console.log('Prepared blind entry ' + label);
}
