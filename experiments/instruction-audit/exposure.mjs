import process from 'node:process';
import console from 'node:console';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';

import { format, resolveConfig } from 'prettier';

const trial = resolve(process.argv[2] ?? '/tmp/puni-instruction-trial');
const output = resolve(process.argv[3] ?? import.meta.dir);
const manifest = JSON.parse(
  readFileSync(resolve(process.argv[4] ?? join(import.meta.dir, 'conditions.json'))),
);
const preserved = new Set(manifest.preservedMachineInputsAndAliases ?? []);
const prefix = preserved.size ? 'strict-' : '';
const inventory = readFileSync(join(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1);
const arms = manifest.receipts.map((r) => r.arm);
const target = new Set([
  'libs/wbs/domain/domain/src/workday.ts',
  'libs/wbs/domain/domain/src/workday.test.ts',
]);
const builtin = [
  'cc-plugin-agents-md',
  'cc-plugin-telemetry',
  'cc-plugin-privacy',
  'cc-plugin-plugin-authoring',
  'cc-plugin-verbs',
];
const agents = ['claude', 'Explore', 'general-purpose', 'Plan', 'web-fetch'];
const byArm = {};
const sha = (s) => createHash('sha256').update(s).digest('hex');
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}
function guidance(path) {
  return (
    !preserved.has(path) &&
    path !== 'tools/harness-example/input-prompts/010.hello.md' &&
    (/\.md(?:\.txt)?$/.test(path) ||
      /^(\.agents\/|\.claude\/|openspec\/schemas\/)/.test(path) ||
      ['openspec/config.yaml', 'skills-lock.json'].includes(path))
  );
}
function within(cwd, path) {
  const rel = relative(cwd, resolve(cwd, path));
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel))
    throw Error('Read or Glob outside checkout');
  return rel;
}
for (const { arm, commit, tree, guidancePaths } of manifest.receipts) {
  const repo = join(trial, 'conditions', arm);
  const entries = git(repo, 'ls-tree', '-rz', 'HEAD').split('\0').filter(Boolean);
  const files = new Map(
    entries.map((row) => {
      const [prefix, path] = row.split('\t');
      return [path, prefix.split(' ')[2]];
    }),
  );
  if (
    git(repo, 'rev-parse', 'HEAD').trim() !== commit ||
    git(repo, 'rev-parse', 'HEAD^{tree}').trim() !== tree ||
    [...files.keys()].filter(guidance).length !== guidancePaths
  )
    throw Error('Condition manifest mismatch');
  const catalog = git(repo, 'ls-files', '*/SKILL.md').trim().split('\n').filter(Boolean);
  const injections = ['AGENTS.md', ...catalog].map((path, i) => {
    const source = git(repo, 'show', 'HEAD:' + path);
    const entry = i ? path + ' ' + (source.match(/^description:\s*(.+)$/m)?.[1] ?? '') : source;
    return { path, bytes: Buffer.byteLength(entry), sha256: sha(entry) };
  });
  byArm[arm] = { repo, files, injections, commit, counts: new Map() };
}
function tally(arm, path, kind) {
  const map = byArm[arm].counts;
  if (!map.has(path)) map.set(path, { full: 0, catalog: 0, read: 0, readers: 0, glob: 0 });
  map.get(path)[kind]++;
}

function audit(meta, transcript, label) {
  const arm = byArm[meta.arm];
  const cwd = realpathSync(join(trial, 'runs', meta.id));
  const issues = new Set();
  const check = (condition, reason) => {
    if (!condition) issues.add(reason);
  };
  const init = transcript[0],
    terminal = transcript.at(-1);
  check(
    arm && meta.head === arm.commit && git(cwd, 'rev-parse', 'HEAD').trim() === meta.head,
    'assignment identity',
  );
  check(
    meta.status === 0 &&
      terminal?.type === 'result' &&
      terminal.subtype === 'success' &&
      terminal.is_error === false,
    'unsuccessful worker',
  );
  check(
    init?.type === 'system' &&
      init.subtype === 'init' &&
      init.cwd === cwd &&
      init.original_cwd === cwd &&
      same(init.additional_directories, []),
    'initial checkout',
  );
  check(
    same(init.tools, ['Glob', 'Read']) &&
      same(init.skills, []) &&
      same(init.mcp_servers, []) &&
      same(init.slash_commands, []) &&
      same(init.agents, agents),
    'unexpected capability or instruction catalog',
  );
  check(
    same(
      init.plugins?.map((p) => p.name),
      builtin,
    ) && init.plugins?.every((p) => p.path === 'builtin' && p.source === p.name + '@builtin'),
    'unexpected plugin',
  );
  check(
    terminal?.subagent_stats?.spawned === 0 && same(terminal.permission_denials, []),
    'delegation or denial',
  );
  check(same(meta.injected, arm.injections), 'unverified injection');
  check(
    init.sandbox_enabled === false &&
      init.permissionMode === 'default' &&
      init.model === 'claude-sonnet-5-5' &&
      init.claude_code_version === '2.1.339',
    'harness version or mode differs',
  );
  const calls = new Map(),
    completed = new Set(),
    reads = [],
    globs = [];
  for (const event of transcript) {
    check(event.session_id === init.session_id, 'mixed sessions');
    if (event.type === 'system') {
      check(['init', 'thinking_tokens'].includes(event.subtype), 'additional system event');
      continue;
    }
    if (event.type === 'result' || event.type === 'rate_limit_event') continue;
    check(event.type === 'assistant' || event.type === 'user', 'additional transcript event');
    check(
      event.parent_tool_use_id === null || event.parent_tool_use_id === undefined,
      'nested tool',
    );
    for (const part of event.message?.content ?? []) {
      if (event.type === 'assistant' && part.type !== 'tool_use') {
        check(
          ['text', 'thinking', 'redacted_thinking'].includes(part.type),
          'external assistant content',
        );
        continue;
      }
      if (event.type === 'assistant') {
        check(!calls.has(part.id) && ['Read', 'Glob'].includes(part.name), 'unexpected tool');
        calls.set(part.id, part);
        continue;
      }
      check(part.type === 'tool_result', 'non-tool user injection');
      if (part.type !== 'tool_result') continue;
      const call = calls.get(part.tool_use_id);
      check(call && !completed.has(part.tool_use_id), 'unpaired tool response');
      completed.add(part.tool_use_id);
      if (!call) continue;
      if (part.is_error) {
        issues.add('tool error requires review');
        continue;
      }
      const returned = event.tool_use_result;
      if (call.name === 'Read') {
        const path = within(cwd, call.input.file_path);
        const f = returned?.file;
        if (
          !arm.files.has(path) ||
          !(target.has(path) || guidance(path)) ||
          !f ||
          within(cwd, f.filePath) !== path
        ) {
          issues.add('outside permitted corpus');
          continue;
        }
        const lines = git(arm.repo, 'show', 'HEAD:' + path).split('\n');
        const from = f.startLine,
          n = f.numLines;
        const selected = lines.slice(from - 1, from - 1 + n);
        const numbered = selected.map((line, index) => from + index + '\t' + line).join('\n');
        // Proof: appending a foreign line to a returned Read fails the transcript exposure test.
        check(
          Number.isInteger(from) &&
            Number.isInteger(n) &&
            n > 0 &&
            from > 0 &&
            from === Math.max(1, call.input.offset ?? 1) &&
            from + n - 1 <= lines.length &&
            f.totalLines === lines.length &&
            selected.join('\n') === f.content &&
            numbered === part.content,
          'Read bytes differ from condition',
        );
        reads.push({ path, from, to: from + n - 1, bytes: Buffer.byteLength(f.content) });
      } else if (call.name === 'Glob') {
        if (call.input.path) within(cwd, call.input.path);
        const names = returned?.filenames;
        if (!Array.isArray(names) || !names.every((p) => arm.files.has(within(cwd, p)))) {
          issues.add('Glob exposes unexpected paths');
          continue;
        }
        check(
          names.join('\n') === part.content && returned.numFiles === names.length,
          'Glob contains additional context',
        );
        globs.push({ names: names.map((p) => within(cwd, p)), truncated: returned.truncated });
      }
    }
  }
  check(
    calls.size === completed.size && completed.size === reads.length + globs.length,
    'incomplete tool trace',
  );
  const rootBytes = meta.injected[0].bytes;
  const catalogBytes = meta.injected.slice(1).reduce((sum, entry) => sum + entry.bytes, 0);
  const exposure = {
    worker: label,
    arm: meta.arm,
    issues: [...issues],
    rootBytes,
    catalogBytes,
    contextBytes: rootBytes + catalogBytes + arm.injections.length - 1,
    root: meta.injected[0],
    catalog: meta.injected.slice(1),
    reads,
    globs,
    model: init.model,
    client: init.claude_code_version,
  };
  return exposure;
}
const records = join(trial, 'records');
const pairs = readdirSync(records)
  .filter((n) => n.endsWith('.jsonl'))
  .sort();
const sessions = [],
  identities = new Set(),
  taskHashes = new Set();
for (const filename of pairs) {
  const raw = readFileSync(join(records, filename), 'utf8');
  const transcript = raw
    .trimEnd()
    .split('\n')
    .map((s) => JSON.parse(s));
  const meta = JSON.parse(readFileSync(join(records, filename.slice(0, -1))));
  if (
    meta.id !== filename.slice(0, -6) ||
    !Object.hasOwn(byArm, meta.arm) ||
    identities.has(transcript[0].session_id)
  )
    throw Error('Mismatched or repeated worker');
  identities.add(transcript[0].session_id);
  taskHashes.add(meta.taskHash);
  const label = meta.arm + String(1 + sessions.filter((s) => s.arm === meta.arm).length);
  const session = audit(meta, transcript, label);
  sessions.push(session);
  if (session.issues.length) continue;
  tally(meta.arm, session.root.path, 'full');
  for (const entry of session.catalog) tally(meta.arm, entry.path, 'catalog');
  for (const read of session.reads) tally(meta.arm, read.path, 'read');
  for (const path of new Set(session.reads.map((r) => r.path))) tally(meta.arm, path, 'readers');
  for (const glob of session.globs) for (const path of glob.names) tally(meta.arm, path, 'glob');
}
if (taskHashes.size !== 1) throw Error('Worker task identity differs');
const rows = [
  'file_id\tsnapshot\tpath\trole\t' +
    arms
      .flatMap((a) =>
        [
          'availability',
          'read_calls',
          'reader_sessions',
          'root_injections',
          'catalog_entries',
          'glob_names',
        ].map((k) => a + '_' + k),
      )
      .join('\t') +
    '\tnever_explicitly_read',
];
for (const line of inventory) {
  const [id, snapshot, path, , blob, , role] = line.split('\t');
  let anyRead = false;
  const fields = arms.flatMap((arm) => {
    const available = snapshot === 'baseline' && byArm[arm].files.has(path);
    const counts = available ? byArm[arm].counts.get(path) : undefined;
    const read = counts?.read ?? 0;
    anyRead ||= read > 0;
    return [
      available
        ? byArm[arm].files.get(path) === blob
          ? 'baseline'
          : 'condition-variant'
        : 'absent',
      read,
      counts?.readers ?? 0,
      counts?.full ?? 0,
      counts?.catalog ?? 0,
      counts?.glob ?? 0,
    ];
  });
  rows.push([id, snapshot, path, role, ...fields, anyRead ? 0 : 1].join('\t'));
}
const conditions = arms.map((arm) => {
  const matched = sessions.filter((s) => s.arm === arm),
    valid = matched.filter((s) => s.issues.length === 0);
  const guides = [...byArm[arm].files.keys()].filter(guidance);
  return {
    arm,
    completed: matched.length,
    valid: valid.length,
    guidancePaths: guides.length,
    explicitlyReadGuidancePaths: guides.filter((p) => byArm[arm].counts.get(p)?.read > 0).length,
    presentNeverExplicitlyReadGuidancePaths: guides.filter(
      (p) => !(byArm[arm].counts.get(p)?.read > 0),
    ).length,
    completelyInjectedPathsPerWorker: [...new Set(valid.map((s) => s.root.path))],
    catalogOnlyPaths: [...new Set(valid.flatMap((s) => s.catalog.map((c) => c.path)))].length,
    readCalls: valid.reduce((n, s) => n + s.reads.length, 0),
    globCalls: valid.reduce((n, s) => n + s.globs.length, 0),
    bytesPerWorker: [...new Set(valid.map((s) => s.contextBytes))],
  };
});
mkdirSync(output, { recursive: true });
writeFileSync(
  join(output, prefix + 'exposure-paths.tsv.gz'),
  gzipSync(rows.join('\n') + '\n', { level: 9 }),
);
const summary = {
  conditions,
  builtinPlugins: builtin,
  registeredAgents: agents,
  registeredTools: ['Glob', 'Read'],
  registeredSkills: [],
  registeredMcp: [],
  registeredSlashCommands: [],
  filesystemSandboxReported: false,
  attribution:
    'Read ranges checked against the assigned Git tree and the numbered text returned to the model. Injections independently reconstructed from source and matched to controller hashes. Provider-internal context and caching are unobservable.',
  sessions: sessions.map(({ catalog, root, ...s }) => ({
    ...s,
    root,
    catalogEntries: catalog.length,
  })),
  catalogs: Object.fromEntries(arms.map((a) => [a, byArm[a].injections.slice(1)])),
};
writeFileSync(
  join(output, prefix + 'exposure.json'),
  await format(JSON.stringify(summary), {
    ...(await resolveConfig(import.meta.filename)),
    parser: 'json',
  }),
);
console.log(JSON.stringify(conditions));
if (sessions.some((s) => s.issues.length) || conditions.some((a) => a.valid !== 3))
  throw Error('Exposure audit requires review');
