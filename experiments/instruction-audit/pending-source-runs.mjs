import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import { visit } from 'unist-util-visit';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const location = (name) => join(import.meta.dir, name);
const readTable = (name) => {
  const bytes = readFileSync(location(name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
};
const files = readTable('files.tsv').map((row) => row.split('\t'));
const frozen = gunzipSync(readFileSync(location('pending-sample-frame.bits.gz')));
assert.equal(
  createHash('sha256').update(frozen).digest('hex'),
  'aeb267cf34c9b3ea573b48605aa48f1439260350309cc81f793f8b16d7671f53',
);
const markdownRoles = new Set([
  'change-document',
  'document',
  'evidence-document',
  'plan-or-design',
]);
const readers = new Map();
let seen = 0,
  pendingTotal = 0;
for (const line of readTable('claims.tsv.gz')) {
  const [id, first, last, low, high, kind] = line.split('\t');
  const file = files[Number(id) - 1];
  if (file[1] !== 'baseline' || kind !== 'U') continue;
  const pending = Boolean(frozen[Math.floor(seen / 8)] & (1 << (seen % 8)));
  seen++;
  if (pending) pendingTotal++;
  if (file[6] !== 'text-record' && !(markdownRoles.has(file[6]) && file[2].endsWith('.md')))
    continue;
  if (!readers.has(id)) readers.set(id, []);
  readers.get(id).push({ first: +first, last: +last, low: +low, high: +high, pending });
}
assert.equal(seen, 400003);
assert.equal(pendingTotal, 299204);
const tree = new Map(
  execFileSync('git', ['ls-tree', '-rz', baseline], { maxBuffer: 64 * 1024 * 1024 })
    .toString()
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const [metadata, path] = entry.split('\t');
      return [path, metadata.split(' ')];
    }),
);
function blobs(selected, visitBlob) {
  for (let i = 0; i < selected.length; i += 32) {
    const batch = selected.slice(i, i + 32);
    const packed = execFileSync('git', ['cat-file', '--batch'], {
      input: batch.map((row) => row[4] + '\n').join(''),
      maxBuffer: 100 * 1024 * 1024,
    });
    let at = 0;
    for (const row of batch) {
      assert.deepEqual(tree.get(row[2]), [row[3], 'blob', row[4]]);
      const newline = packed.indexOf(10, at),
        end = newline + 1 + Number(row[5]);
      assert.equal(packed.toString('ascii', at, newline), row[4] + ' blob ' + row[5]);
      assert.equal(packed[end], 10);
      const bytes = packed.subarray(newline + 1, end),
        source = bytes.toString();
      at = end + 1;
      if (!Buffer.from(source).equals(bytes) || source.includes('\0')) continue;
      visitBlob(row, source);
    }
    assert.equal(at, packed.length);
  }
}
function offsets(lines) {
  const column = [0];
  for (const line of lines) column.push(column.at(-1) + Buffer.byteLength(line) + 1);
  return column;
}
const owners = files.filter(
  (row) =>
    row[1] === 'baseline' &&
    row[3].startsWith('100') &&
    /^(apps|libs|tools|bin|infra)\//.test(row[2]) &&
    /\.(?:[cm]?[jt]sx?|py|go|rs|[ch]|cpp|sql|sh|bash)$/.test(row[2]) &&
    !/(^|\/)(?:fixtures?|__fixtures__|evidence|vendor|dist|node_modules|generated|coverage|testdata)\/|\.d\.[cm]?ts$/.test(
      row[2],
    ),
);
const seed = new Map(),
  originals = new Map();
function signature(lines, i) {
  return lines.slice(i, i + 4).join('\n');
}
function distinctive(lines, i) {
  const sample = lines.slice(i, i + 4);
  return (
    sample.filter((line) => /[A-Za-z_][\w.]{4,}/.test(line)).length >= 3 &&
    sample.join('').trim().length >= 96 &&
    sample.some((line) =>
      /^\s*(?:export |import |(?:async )?function |(?:const|let|def|class|return|await|fn|impl|test|expect|assert|if|for|while|case)\b|[A-Za-z_$][\w.$]*\(|(?:CREATE|ALTER|SELECT|INSERT|UPDATE) )/.test(
        line,
      ),
    )
  );
}
blobs(owners, (row, source) => {
  const lines = source.split('\n');
  originals.set(row[0], { lines, offsets: offsets(lines), oid: row[4] });
  for (let i = 0; i + 4 <= lines.length; i++)
    if (distinctive(lines, i)) {
      const key = signature(lines, i);
      seed.set(key, seed.has(key) ? null : [row[0], i]);
    }
});
const stats = {
  owners: owners.length,
  gross: 0,
  previouslyCovered: 0,
  pending: 0,
  ambiguousSeedWindows: 0,
  contexts: {},
};
const output = [
  'span\tcontext\tsource_file_id\tsource_blob\tsource_start_byte\tsource_end_byte\tdoc_run_line\tsource_run_line\trun_lines\tunique_seed_doc_line',
];
const columnNames = new Set(
  'check|command|result|injected fault|fault|observed|observed failure|fault injected|file|#|finding|slice|test that observed it|id|evidence|observed result|disposition|why|where|observed production-path failure|status|sha256|deliberate one-at-a-time fault|observed outcome|item|value|boundary|path|injected production fault|run|guard|scope|expected|field|note|observation|exit|responsibility|comment above|observed negative|observed red|verdict|observed output|named test|proof|r5 fault (watched)|fix|fact|capability|source|observed failing test|bytes|after|requirement|test|sha-256|change|test that observed the failure|today|point|dev estimate|case|state|outcome|restored green|task|watched failure|production-path test|test that went red|test that observed it failing|what|depends on|receipt|owner|action|what changed|check (file)|method and path|endpoint|paths|suite › test|log|before|subject|create or modify|create/modify|where this packet meets it|sync status|deliberate fault|plan|model|mutation|candidate|literal fragment observed|date|artifact|loc|criterion|tree|production fault|consuming assertion observed failing'.split(
    '|',
  ),
);
const labelRows = ['span\tstructure\tline\tcolumn_count\tline_sha256'];
stats.labels = { gross: 0, previouslyCovered: 0, pending: 0, rejectedHeaderRows: 0, contexts: {} };
function structuralLabels(ast) {
  const labels = new Map();
  let rejected = 0;
  visit(ast, 'table', (node) => {
    const header = node.children[0];
    if (header.position.start.line !== header.position.end.line || header.children.length < 2)
      return;
    const accepted = header.children.every(
      (cell) =>
        cell.children.length === 1 &&
        cell.children[0].type === 'text' &&
        columnNames.has(cell.children[0].value.toLowerCase()),
    );
    if (accepted) labels.set(header.position.start.line, ['table-header', header.children.length]);
    else rejected++;
  });
  visit(ast, 'paragraph', (node) => {
    if (node.position.start.line !== node.position.end.line || node.children.length !== 1) return;
    const strong = node.children[0];
    if (
      strong.type === 'strong' &&
      strong.children.length === 1 &&
      strong.children[0].type === 'text' &&
      /^Step [0-9]+[.]?$/.test(strong.children[0].value)
    )
      labels.set(node.position.start.line, ['step-number', 0]);
  });
  return { labels, rejected };
}
function markdown(source) {
  return fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
}
const control = structuralLabels(
  markdown(
    '| Command | Result |\n| --- | --- |\n| Check | Status |\n\n| Command | Must retain all originals |\n| --- | --- |\n| Run | Yes |\n\n**Step 0.**\n\n**Step 0. Delete originals.**',
  ),
);
assert.deepEqual([...control.labels.keys()], [1, 9]);
assert.equal(control.rejected, 1);
function regions(row, ast, lines) {
  if (row[6] === 'text-record') return [[0, lines.length, 'text-record']];
  const intervals = [];
  visit(ast, 'code', (node) => {
    const lo = node.position.start.line - 1,
      hi = node.position.end.line - 1;
    if (
      !/^(?:ts|tsx|typescript|js|jsx|javascript|mjs|cjs|sh|bash|shell|py|python|go|rs|rust|c|cpp|sql)$/i.test(
        node.lang ?? '',
      )
    )
      return;
    // Only literal top-level fences: no Markdown deindentation, unclosed tails or blockquote prefixes.
    const marker = /^(`{3,}|~{3,})[^\s`~][^\n]*$/.exec(lines[lo]);
    if (
      marker &&
      new RegExp('^' + marker[1][0] + '{' + marker[1].length + ',}[ \\t]*\\r?$').test(lines[hi])
    )
      intervals.push([lo + 1, hi, 'typed-fence']);
  });
  return intervals;
}
blobs(
  files.filter((row) => readers.has(row[0])),
  (row, source) => {
    const lines = source.split('\n'),
      starts = offsets(lines),
      runs = [];
    const ast = row[6] === 'text-record' ? undefined : markdown(source);
    const { labels, rejected } = ast ? structuralLabels(ast) : { labels: new Map(), rejected: 0 };
    stats.labels.rejectedHeaderRows += rejected;
    for (const [lo, hi, context] of regions(row, ast, lines)) {
      for (let i = lo; i + 4 <= hi; i++) {
        if (!distinctive(lines, i)) continue;
        const entry = seed.get(signature(lines, i));
        if (entry === null) stats.ambiguousSeedWindows++;
        if (!entry) continue;
        const [id, anchor] = entry,
          owner = originals.get(id);
        let begin = i,
          from = anchor,
          end = i + 4,
          to = anchor + 4;
        while (begin > lo && from > 0 && lines[begin - 1] === owner.lines[from - 1]) {
          begin--;
          from--;
        }
        while (end < hi && to < owner.lines.length && lines[end] === owner.lines[to]) {
          end++;
          to++;
        }
        runs.push({ begin, end, from, id, context, anchor: i });
        i = end - 1;
      }
    }
    let firstRun = 0;
    for (const claim of readers.get(row[0])) {
      while (firstRun < runs.length && runs[firstRun].end < claim.first) firstRun++;
      let match;
      for (let pos = firstRun; pos < runs.length && runs[pos].begin < claim.first; pos++) {
        const run = runs[pos];
        if (
          claim.last <= run.end &&
          claim.low >= starts[run.begin] &&
          claim.high <= Math.min(Buffer.byteLength(source), starts[run.end])
        ) {
          match = run;
          break;
        }
      }
      if (claim.first === claim.last && labels.has(claim.first)) {
        assert.ok(!match);
        const [kind, columns] = labels.get(claim.first),
          line = lines[claim.first - 1];
        // Require the whole physical line to be the structural construct; reject list markers or neighboring prose.
        if (
          (kind === 'table-header' && /^\s*\|.*\|\s*$/.test(line)) ||
          (kind === 'step-number' && /^\s*\*\*Step [0-9]+\.?\*\*\s*$/.test(line))
        ) {
          stats.labels.gross++;
          if (claim.pending) {
            stats.labels.pending++;
            stats.labels.contexts[kind] = (stats.labels.contexts[kind] ?? 0) + 1;
            labelRows.push(
              [
                row[0] + ':' + claim.low + '-' + claim.high,
                kind,
                claim.first,
                columns,
                createHash('sha256').update(line).digest('hex'),
              ].join('\t'),
            );
          } else stats.labels.previouslyCovered++;
        }
      }
      if (!match) continue;
      const { begin, end, from, id, context, anchor } = match,
        owner = originals.get(id);
      const start = owner.offsets[from] + claim.low - starts[begin],
        finish = start + claim.high - claim.low;
      // The last shared line may have a newline at only one endpoint. Check exact bytes, including that case.
      const literal = Buffer.from(
        lines.slice(claim.first - 1, claim.last).join('\n') +
          (claim.last < lines.length ? '\n' : ''),
      ).subarray(claim.low - starts[claim.first - 1], claim.high - starts[claim.first - 1]);
      const ofirst = from + claim.first - 1 - begin,
        olast = from + claim.last - begin;
      const counterpart = Buffer.from(
        owner.lines.slice(ofirst, olast).join('\n') + (olast < owner.lines.length ? '\n' : ''),
      ).subarray(start - owner.offsets[ofirst], finish - owner.offsets[ofirst]);
      if (literal.length !== claim.high - claim.low || !literal.equals(counterpart)) continue;
      stats.gross++;
      if (!claim.pending) {
        stats.previouslyCovered++;
        continue;
      }
      output.push(
        [
          row[0] + ':' + claim.low + '-' + claim.high,
          context,
          id,
          owner.oid,
          start,
          finish,
          begin + 1,
          from + 1,
          end - begin,
          anchor + 1,
        ].join('\t'),
      );
      stats.pending++;
      stats.contexts[context] = (stats.contexts[context] ?? 0) + 1;
    }
  },
);
const [mode, folder] = process.argv.slice(2);
assert.ok(mode === undefined || mode === '--write' || mode === '--verify');
assert.ok(!folder || mode === '--verify');
for (const [name, rows] of [
  ['pending-source-runs.tsv.gz', output],
  ['pending-structural-labels.tsv.gz', labelRows],
]) {
  const bytes = Buffer.from(rows.join('\n') + '\n'),
    file = folder ? join(folder, name) : location(name);
  if (mode === '--write') writeFileSync(file, gzipSync(bytes));
  else assert.ok(gunzipSync(readFileSync(file)).equals(bytes), 'Ledger differs: ' + name);
}
process.stdout.write(JSON.stringify(stats) + '\n');
