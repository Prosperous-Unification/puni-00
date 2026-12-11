import process from 'node:process';
import console from 'node:console';
import { TextDecoder } from 'node:util';
import { Buffer } from 'node:buffer';
import { writeFileSync, readFileSync, mkdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';

import { isAgentRule, isDocument } from './document-paths.mjs';

const frozenBaseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const auditDir = import.meta.dir;
const args = process.argv.slice(2);
const [directory, revisionArg, mode] = args;
const revision = revisionArg?.match(/^--revision=([a-f0-9]{40})$/)?.[1];
if (
  args.length > 3 ||
  (mode !== undefined && (mode !== '--verify' || !revision)) ||
  directory?.startsWith('--') ||
  (revisionArg !== undefined && (!directory || !revision))
)
  throw Error('Usage: inventory.mjs [OUTPUT_DIRECTORY [--revision=COMMIT [--verify]]]');
const baseline = revision ?? frozenBaseline;
const output = resolve(directory ?? auditDir);
if (revision && git(['cat-file', '-t', revision]).toString().trim() !== 'commit')
  throw Error('Inventory revision must name a Git commit');
if (mode !== '--verify') mkdirSync(output, { recursive: true });
if (revision && realpathSync(output) === realpathSync(auditDir))
  throw Error('Revised inventory requires a separate output directory');

function git(args, input) {
  const run = spawnSync('git', ['--no-replace-objects', ...args], {
    input,
    maxBuffer: 96 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr.toString());
  return run.stdout;
}

const files = [];
function addFile(snapshot, path, mode, oid, bytes) {
  if (/[\r\n\t]/.test(path)) throw Error('Unrepresentable TSV path ' + JSON.stringify(path));
  files.push({ id: files.length + 1, snapshot, path, mode, oid, bytes, alias: '', spans: 0 });
}

for (const record of git(['ls-tree', '-rlz', baseline]).toString().split('\0').filter(Boolean)) {
  const match = /^(\d+) blob ([a-f0-9]{40}) +(\d+)\t(.+)$/s.exec(record);
  if (!match) throw Error('Unsupported Git tree entry ' + record);
  addFile('baseline', match[4], match[1], match[2], Number(match[3]));
}
function identifyRole({ path, mode }) {
  if (mode === '120000') return 'alias';
  if (isAgentRule(path)) return 'agent-rules';
  if (path.startsWith('.claude/commands/')) return 'generated-command';
  if (path.startsWith('.claude/skills/')) return 'generated-skill';
  if (path.startsWith('.agents/skills/')) return path.endsWith('.md') ? 'skill' : 'skill-metadata';
  if (path === 'skills-lock.json' || path === '.claude/settings.json') return 'agent-configuration';
  if (path === 'openspec/config.yaml' || path.startsWith('openspec/schemas/'))
    return 'workflow-schema';
  if (path === 'LLM_README.md') return 'agent-index';
  if (/^docs\/(wiki-policy|code-organization)\/.*\.json$/.test(path)) return 'policy-input';
  if (path === 'apps/website/be-01/src/conversation/system-prompt.ts')
    return 'embedded-product-prompt';
  if (isDocument(path)) {
    if (/^openspec\/changes\/archive\//.test(path)) return 'archived-change';
    if (/(?:^|\/)evidence(?:-|\/)|^\.superpowers\/|\/verify(?:[-.]|\/)/.test(path))
      return 'evidence-document';
    if (/^openspec\/specs\/|\/specs\/[^/]+\/spec\.md$/.test(path)) return 'behavior-spec';
    if (path.startsWith('openspec/changes/')) return 'change-document';
    if (path.startsWith('docs/adr/')) return 'decision-record';
    if (path.startsWith('docs/superpowers/') || path.startsWith('docs/plans/'))
      return 'plan-or-design';
    return 'document';
  }
  if (path.endsWith('.txt'))
    return /(?:^|\/)evidence(?:-|\/)|\/fixtures\//.test(path) ? 'text-record' : 'plain-text';
  if (path.endsWith('.log')) return 'log';
  return 'other';
}

for (const file of files) file.role = identifyRole(file);

function readBlobs(selected, visit) {
  let batch = [];
  let total = 0;
  function flush() {
    if (!batch.length) return;
    const pack = git(['cat-file', '--batch'], batch.map((file) => file.oid + '\n').join(''));
    let offset = 0;
    for (const file of batch) {
      const split = pack.indexOf(10, offset);
      if (split < 0 || pack.toString('ascii', offset, split) !== file.oid + ' blob ' + file.bytes)
        throw Error('Blob header mismatch for ' + file.path);
      const end = split + 1 + file.bytes;
      if (pack[end] !== 10) throw Error('Truncated blob ' + file.path);
      visit(file, pack.subarray(split + 1, end));
      offset = end + 1;
    }
    if (offset !== pack.length) throw Error('Unexpected Git batch suffix');
    batch = [];
    total = 0;
  }
  for (const file of selected) {
    batch.push(file);
    total += file.bytes;
    if (total >= 4 * 1024 * 1024 || batch.length >= 400) flush();
  }
  flush();
}

const code = new Map();
const codeStatement =
  /^(?:(?:export |declare |abstract |async )*(?:type|interface|enum|function|class|const|let|import)\s+[\w{*]|(?:throw|return)\s+\S|(?:CREATE (?:TABLE|INDEX)|ALTER TABLE)\s+\w)/i;
const source = files.filter(
  (file) =>
    file.snapshot === 'baseline' &&
    /^(?:apps|libs|tools|bin)\//.test(file.path) &&
    /\.(?:[cm]?[jt]sx?|sql)$/.test(file.path) &&
    !/\/(__tests__|fixtures|evidence)\/|\.(test|spec)\./.test(file.path),
);
readBlobs(source, (file, bytes) => {
  for (const [index, line] of bytes.toString().split('\n').entries()) {
    const literal = line.trim();
    if (literal.length >= 20 && codeStatement.test(literal) && !code.has(literal))
      code.set(literal, file.id + ':' + (index + 1));
  }
});

const structural =
  /^(?:\x60{3,}|~{3,}|[-=_*]+|\|[\s:|-]+\||<!--\s*|<\/?(?:details|summary)>\s*|#{1,6}\s+.{1,80}?:?)$/;
const judgment =
  /\b(?:trade-?offs?|use (?:your )?judg(?:e)?ment|when appropriate|where appropriate|if appropriate|when necessary|non[- ]trivial|hard to reverse|surprising|unclear|ambiguous|grill(?:ing)?|brainstorm|prefer|recommend(?:ed)?|rationale|shared understanding|fuzzy|reasonable|worthwhile)\b/i;
const obligation =
  /\b(?:MUST|SHALL|must(?:n.t)?|never|requires?|rejects?|refuses?|returns?|throws?|validates?|fails? (?:if|when|unless)|accepts? only|at most|at least|exits? (?:with|[0-9])|enforce[sd]?)\b/i;
const oracle =
  /(?:\x60[^\x60]+\x60|\b\d+\b|\b(?:file|path|manifest|schema|row|table|column|field|output|input|exit|flag|exception|invalid|empty|missing|SHA|hash|null|artifact|snapshot|command|tests?|CLI|API|HTTP|link|symlink|port)\b)/i;
const workflowAction =
  /^(?:Run|Parse|Load|List|Create|Write|Read|Append|Check|Fetch|Record|Verify|Mark|Set|Return|Select|Reject|Validate)\b/i;
function classify(file, content, kind) {
  const trimmed = content.trim();
  const bare = trimmed.replace(/^(?:[-*+] |\d+[.)] |#{1,6} )/, '').replace(/^\*\*|\*\*$/g, '');
  const owner = code.get(trimmed);
  if (owner) return ['R', 'source-line', owner];
  if (kind === 'fence') return ['X', 'fence-marker', ''];
  if (file.role === 'embedded-product-prompt' && kind === 'source')
    return ['X', 'prompt-container', ''];
  if (kind === 'example') return ['X', 'example-line', ''];
  if (kind === 'structured') return ['X', 'structured-input', ''];
  if (kind === 'record') return ['X', 'machine-record', ''];
  if (
    /^(?:[-*+]\s*)?\*{0,2}(?:WHEN|THEN|GIVEN|AND)\b/.test(trimmed) ||
    (/\bSHALL\b/.test(trimmed) && file.role === 'behavior-spec')
  )
    return ['M', 'scenario-or-contract', ''];
  if (judgment.test(bare)) return ['J', 'decision-language', ''];
  if (obligation.test(bare) && oracle.test(bare)) return ['M', 'constraint-and-observable', ''];
  if (
    ['skill', 'generated-skill', 'generated-command', 'workflow-schema'].includes(file.role) &&
    workflowAction.test(bare) &&
    oracle.test(bare)
  )
    return ['M', 'workflow-transition', ''];
  if (structural.test(trimmed) || /^\[.*\]:\s+\S+$/.test(trimmed))
    return ['X', 'markup-or-heading', ''];
  if (/^[-*+] \[x\]/i.test(trimmed)) return ['U', 'task-record-review', ''];
  return ['U', 'semantic-review', ''];
}

const claimColumns = [
  'file_id',
  'start_line',
  'end_line',
  'start_byte',
  'end_byte',
  'class',
  'basis',
  'source_file_id:line',
];
const claims = [claimColumns.join('\t') + '\n'];
const totals = {};
const roleTotals = {};
function addSpan(file, first, last, start, end, decision) {
  if (!(end > start && start >= 0 && end <= file.bytes))
    throw Error('Invalid byte range in ' + file.path);
  const [label, basis] = decision;
  const key = file.snapshot + '/' + label + '/' + basis;
  totals[key] = (totals[key] ?? 0) + 1;
  file.spans++;
  claims.push([file.id, first, last, start, end, ...decision].join('\t') + '\n');
}

const structuredRoles = ['agent-configuration', 'policy-input', 'skill-metadata'];
const textDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function indexSpans(file, bytes) {
  if (file.role === 'alias') {
    file.alias = bytes.toString();
    return;
  }
  let document;
  try {
    document = textDecoder.decode(bytes);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    const count = 1 + bytes.reduce((lines, octet) => lines + Number(octet === 10), 0);
    addSpan(file, 1, count, 0, file.bytes, ['X', 'non-utf8-bytes', '']);
    return;
  }
  if (!document.length) return;
  const lines = document.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let offset = 0;
  let start = 0;
  let first = 1;
  let paragraph = '';
  let fence = '';
  let proseFence = false;
  let frontmatter = false;
  let productPrompt = false;
  function flush() {
    if (!paragraph.length) return;
    // Leave inline code and Markdown links intact while splitting sentence and clause boundaries.
    const breaks =
      /\x60[^\x60\n]*\x60|\]\([^()\s]+\)|[.!?](?=\s+[A-Z*\x60])|;(?=\s+[a-zA-Z*\x60])/g;
    let cursor = 0;
    let line = first;
    let position = start;
    function write(end) {
      const fragment = paragraph.slice(cursor, end);
      const newlineCount = fragment.match(/\n/g)?.length ?? 0;
      const limit = position + Buffer.byteLength(fragment);
      if (fragment.trim()) {
        const leading = fragment.match(/^\s*/)[0];
        const trailing = fragment.match(/\s*$/)[0];
        addSpan(
          file,
          line + (leading.match(/\n/g)?.length ?? 0),
          line + newlineCount - (trailing.match(/\n/g)?.length ?? 0),
          position + Buffer.byteLength(leading),
          limit - Buffer.byteLength(trailing),
          classify(file, fragment, 'prose'),
        );
      }
      position = limit;
      line += newlineCount;
      cursor = end;
    }
    for (const match of paragraph.matchAll(breaks))
      if (match[0].length === 1) write(match.index + 1);
    if (cursor < paragraph.length) write(paragraph.length);
    paragraph = '';
  }
  for (const [index, raw] of lines.entries()) {
    const text = raw.trim();
    const line = index + 1;
    const size = Buffer.byteLength(raw);
    let kind;
    if (file.role === 'embedded-product-prompt') {
      // Every template literal in this file can contain privileged product dialogue guidance.
      const markCount = (raw.match(/(?<!\\)\x60/g) ?? []).length;
      if (
        !productPrompt &&
        !raw.includes('= ' + String.fromCharCode(96)) &&
        !raw.includes('return ' + String.fromCharCode(96))
      )
        kind = 'source';
      if ((productPrompt || !kind) && markCount % 2 === 1) productPrompt = !productPrompt;
    }
    const opening = /^\s*(\x60{3,}|~{3,})(\S*)/.exec(raw);
    const delimiter = opening?.[1];
    const proseField =
      /^\s*"?(?:short_description|description|rationale|reason|instructions?|guidance)"?\s*:\s*\S/.test(
        raw,
      );
    if (delimiter && (!fence || (delimiter[0] === fence[0] && delimiter.length >= fence.length))) {
      kind = 'fence';
      fence = fence ? '' : delimiter;
      proseFence = Boolean(fence && /^(?:md|markdown|txt|text)$/.test(opening[2]));
    } else if (fence)
      kind = proseFence || /^\s*(?:\/\/|#|\*)\s+[A-Z][a-z]/.test(raw) ? 'prose' : 'example';
    else if (structuredRoles.includes(file.role)) kind = proseField ? 'prose' : 'structured';
    else if (file.path.endsWith('.md') && text === '---' && (index === 0 || frontmatter)) {
      frontmatter = !frontmatter;
      kind = 'structured';
    } else if (frontmatter) kind = proseField ? 'prose' : 'structured';
    else if (
      file.role === 'text-record' &&
      (raw.trimStart().startsWith(String.fromCharCode(27) + '[') ||
        /^\s*(?:[{}[\]]|"(?:[^"]+)"\s*:|\d{4}-\d\d-\d\d[T ]|\(pass\)|\(fail\)|\$ |[✅✓✗])/.test(
          raw,
        ))
    )
      kind = 'record';
    const independently = /^\s*(?:#{1,6} |[-*+] |\d+[.)] |\||>)/.test(raw);
    if (!text || kind || independently || paragraph.length > 12000) flush();
    if (kind && text) addSpan(file, line, line, offset, offset + size, classify(file, raw, kind));
    else if (text) {
      if (!paragraph) {
        first = line;
        start = offset;
      }
      paragraph += raw;
      if (/^\s*(?:#{1,6} |\||>)/.test(raw)) flush();
    }
    offset += size;
  }
  flush();
  if (offset !== bytes.length) throw Error('UTF-8 offsets diverged in ' + file.path);
}

readBlobs(
  files.filter((file) => !['other', 'log'].includes(file.role)),
  indexSpans,
);
const fileColumns = [
  'file_id',
  'snapshot',
  'path',
  'git_mode',
  'git_blob',
  'bytes',
  'role',
  'alias_target',
  'spans',
];
const ledger = [fileColumns.join('\t')];
for (const file of files) {
  ledger.push(
    [
      file.id,
      file.snapshot,
      file.path,
      file.mode,
      file.oid,
      file.bytes,
      file.role,
      file.alias,
      file.spans,
    ].join('\t'),
  );
  const key = file.snapshot + '/' + file.role;
  const count = (roleTotals[key] ??= { paths: 0, bytes: 0, spans: 0 });
  count.paths++;
  count.bytes += file.bytes;
  count.spans += file.spans;
}
const summary = {
  baseline,
  files: files.length,
  spans: claims.length - 1,
  bySnapshotAndRole: roleTotals,
  bySnapshotClassAndBasis: totals,
};
for (const [name, contents] of [
  ['files.tsv', ledger.join('\n') + '\n'],
  ['claims.tsv.gz', claims.join('')],
  ['inventory-summary.json', JSON.stringify(summary, null, 2) + '\n'],
]) {
  const path = resolve(output, name);
  if (mode === '--verify') {
    const published = readFileSync(path);
    const decoded = name.endsWith('.gz') ? gunzipSync(published) : published;
    if (!decoded.equals(Buffer.from(contents))) throw Error('Inventory differs: ' + name);
  } else {
    writeFileSync(path, name.endsWith('.gz') ? gzipSync(contents, { level: 9 }) : contents);
  }
}
console.log(JSON.stringify({ files: files.length, spans: claims.length - 1 }));
