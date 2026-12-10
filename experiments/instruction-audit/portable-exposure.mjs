import process from 'node:process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  realpathSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';

const directory = import.meta.dir;
const archive = join(directory, 'portable-exposure.json.gz');
const studies = [
  {
    name: 'original',
    reference: '/tmp/puni-instruction-trial',
    mode: 'generate',
    manifest: 'conditions.json',
    prefix: '',
  },
  {
    name: 'strict',
    reference: '/tmp/puni-instruction-strict',
    mode: 'generate-strict',
    manifest: 'strict-conditions.json',
    prefix: 'strict-',
  },
];
const scratch = mkdtempSync(join(tmpdir(), 'puni-exposure-replay-'));
const workloads = new Map();
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const jsonFile = (path) => JSON.parse(readFileSync(path, 'utf8'));

function bun(...args) {
  execFileSync(process.execPath, args, {
    cwd: resolve(directory, '../..'),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}
function equal(path, expected) {
  if (!readFileSync(path).equals(readFileSync(expected)))
    throw Error('Replay mismatch for ' + expected.split('/').at(-1));
}
function audit(study, trial, into) {
  bun(join(directory, 'exposure.mjs'), trial, into, join(directory, study.manifest));
  for (const file of ['exposure.json', 'exposure-paths.tsv.gz'])
    equal(join(into, study.prefix + file), join(directory, study.prefix + file));
}
function scoped(cwd, path) {
  const clean = relative(cwd, resolve(cwd, path));
  if (isAbsolute(clean) || clean === '..' || clean.startsWith('../'))
    throw Error('Unassigned tool path');
  return clean;
}
function only(source, keys) {
  return Object.fromEntries(
    keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]),
  );
}

// The full transcript has already passed the live auditor, including raw response byte checks.
// Only protocol fields needed to repeat those checks leave the local transcript directory.
function sanitize(events, cwd) {
  const operations = new Map();
  const reviewed = [];
  for (const event of events) {
    const base = { type: event.type, session_id: 'session' };
    if (event.type === 'system') {
      if (event.subtype === 'init') {
        if (event.cwd !== cwd || event.original_cwd !== cwd)
          throw Error('Initial checkout mismatch');
        reviewed.push({
          ...base,
          subtype: 'init',
          ...only(event, [
            'tools',
            'skills',
            'agents',
            'mcp_servers',
            'slash_commands',
            'model',
            'claude_code_version',
            'sandbox_enabled',
            'permissionMode',
            'additional_directories',
          ]),
          cwd: '.',
          original_cwd: '.',
          plugins: event.plugins.map((p) => only(p, ['name', 'path', 'source'])),
        });
      } else reviewed.push({ ...base, subtype: event.subtype });
    } else if (event.type === 'rate_limit_event') {
      reviewed.push(base);
    } else if (event.type === 'result') {
      reviewed.push({
        ...base,
        ...only(event, ['subtype', 'is_error', 'permission_denials']),
        subagent_stats: { spawned: event.subagent_stats.spawned },
      });
    } else if (event.type === 'assistant') {
      const parts = [];
      for (const part of event.message.content.filter((p) => p.type === 'tool_use')) {
        const id = 'call-' + (operations.size + 1);
        operations.set(part.id, id);
        const input = only(part.input, ['file_path', 'offset', 'limit', 'path', 'pattern']);
        if (input.file_path) input.file_path = scoped(cwd, input.file_path);
        if (input.path) input.path = scoped(cwd, input.path);
        parts.push({ type: 'tool_use', id, name: part.name, input });
      }
      reviewed.push({ ...base, parent_tool_use_id: null, message: { content: parts } });
    } else if (event.type === 'user') {
      const parts = event.message.content.map((part) => ({
        type: 'tool_result',
        tool_use_id: operations.get(part.tool_use_id),
        content: part.content,
        ...only(part, ['is_error']),
      }));
      let returned;
      if (event.tool_use_result.type === 'text') {
        const f = event.tool_use_result.file;
        returned = {
          type: 'text',
          file: {
            ...only(f, ['content', 'numLines', 'startLine', 'totalLines']),
            filePath: scoped(cwd, f.filePath),
          },
        };
      } else {
        const r = event.tool_use_result;
        returned = {
          ...only(r, ['numFiles', 'truncated', 'totalMatches', 'countIsComplete']),
          filenames: r.filenames.map((p) => scoped(cwd, p)),
        };
        if (parts.some((part) => part.content !== returned.filenames.join('\n')))
          throw Error('Glob output includes an absolute path');
      }
      reviewed.push({
        ...base,
        parent_tool_use_id: null,
        message: { content: parts },
        tool_use_result: returned,
      });
    } else throw Error('Cannot export undisclosed event type');
  }
  return reviewed;
}

function pack() {
  const sealed = [];
  for (const study of studies) {
    const trial = study.reference;
    const into = join(scratch, study.name);
    mkdirSync(into);
    audit(study, trial, into);
    const sessionKeys = [];
    const files = readdirSync(join(trial, 'records'))
      .filter((n) => n.endsWith('.jsonl'))
      .sort();
    for (const name of files) {
      const transcript = readFileSync(join(trial, 'records', name));
      const receipt = readFileSync(join(trial, 'records', name.slice(0, -1)));
      const key = hash(transcript);
      sessionKeys.push(key);
      if (workloads.has(key)) {
        if (workloads.get(key).controllerSha256 !== hash(receipt))
          throw Error('Reused session has inconsistent controller receipt');
        continue;
      }
      const meta = JSON.parse(receipt);
      const events = transcript
        .toString()
        .trimEnd()
        .split('\n')
        .map((row) => JSON.parse(row));
      const cwd = realpathSync(join(trial, 'runs', meta.id));
      workloads.set(key, {
        rawTranscriptSha256: key,
        controllerSha256: hash(receipt),
        metadata: only(meta, ['arm', 'status', 'head', 'taskHash', 'injected']),
        events: sanitize(events, cwd),
      });
    }
    sealed.push({ name: study.name, sessions: sessionKeys });
  }
  const corpus = {
    version: 1,
    baseline: jsonFile(join(directory, 'conditions.json')).base,
    disclosure:
      'Raw transcript and controller SHA-256 hashes bind the private originals. This transcript projection preserves actual Read text, paired tool calls and responses, observed initialization capability lists and assigned repository injections. It omits provider/account/session identifiers, ordinary model text, reasoning, final answers, usage, network metadata and timings. Opaque IDs, working directories and absolute paths are normalized.',
    studies: sealed,
    sessions: [...workloads.values()],
  };
  writeFileSync(archive, gzipSync(JSON.stringify(corpus) + '\n', { level: 9 }));
  console.log(
    'Saved ' + corpus.sessions.length + ' distinct sessions across ' + sealed.length + ' studies.',
  );
}
function verify() {
  const corpus = JSON.parse(gunzipSync(readFileSync(archive)));
  const indexed = new Map(corpus.sessions.map((s) => [s.rawTranscriptSha256, s]));
  if (indexed.size !== 15 || corpus.studies.length !== 2 || corpus.version !== 1)
    throw Error('Unknown receipt shape');
  for (const study of studies) {
    const trial = join(scratch, study.name);
    mkdirSync(trial);
    const templates = join(trial, 'conditions');
    bun(join(directory, 'conditions.ts'), study.mode, resolve(directory, '../..'), templates);
    equal(join(templates, 'conditions.json'), join(directory, study.manifest));
    const recordRoot = join(trial, 'records'),
      runRoot = join(trial, 'runs');
    mkdirSync(recordRoot);
    mkdirSync(runRoot);
    const keys = corpus.studies.find((s) => s.name === study.name)?.sessions;
    if (keys?.length !== 9 || new Set(keys).size !== 9)
      throw Error('Study requires nine distinct sessions');
    for (const [position, key] of keys.entries()) {
      const session = indexed.get(key),
        id = 'session-' + String(position + 1).padStart(2, '0');
      if (!session) throw Error('Unknown archived session');
      const meta = { ...session.metadata, id };
      const cwd = realpathSync(join(templates, meta.arm));
      symlinkSync(cwd, join(runRoot, id));
      const events = session.events.map((e) => {
        const restored = { ...e, session_id: id };
        if (e.subtype === 'init') {
          if (e.cwd !== '.' || e.original_cwd !== '.')
            throw Error('Foreign archived initial checkout');
          restored.cwd = cwd;
          restored.original_cwd = cwd;
        }
        return restored;
      });
      writeFileSync(join(recordRoot, id + '.json'), JSON.stringify(meta));
      writeFileSync(
        join(recordRoot, id + '.jsonl'),
        events.map((e) => JSON.stringify(e)).join('\n') + '\n',
      );
    }
    audit(study, trial, join(trial, 'audit'));
  }
  console.log(
    'Rebuilt six condition snapshots and reproduced both exposure reports and both per-path ledgers byte for byte from 15 published sessions.',
  );
}
const command = process.argv[2];
try {
  if (command === 'pack') pack();
  else if (command === 'verify') verify();
  else throw Error('Usage: bun portable-exposure.mjs pack|verify');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
