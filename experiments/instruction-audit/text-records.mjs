import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { parseTree } from 'jsonc-parser';
import ts from 'typescript';

const folder = import.meta.dir;
const verify = process.argv[2] === '--verify';
if (process.argv.length !== (verify ? 3 : 2))
  throw new Error('usage: bun text-records.mjs [--verify]');
function table(name) {
  const bytes = readFileSync(join(folder, name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
}
const files = table('files.tsv')
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline');
const sourceOids = new Set(
  files.filter((row) => row[6] === 'other' && Number(row[5]) > 40).map((row) => row[4]),
);
const historical = new Set(
  table('historical-source-copies.tsv').map((line) => line.split('\t')[0]),
);
const records = new Map(
  files
    .filter((row) => row[6] === 'text-record')
    .map(([id, , path, , oid]) => [id, { id, path, oid, spans: [] }]),
);
for (const row of table('claims.tsv.gz')) {
  const [id, first, last, start, end, label] = row.split('\t');
  if (label === 'U' && records.has(id)) records.get(id).spans.push([+first, +last, +start, +end]);
}
const wanted = new Set([...records.values()].map((record) => record.path));
const manifests = new Map();
const custodyReadme = 'evidence/cross-project-dependencies-original-custody/README.md';
const blobs = new Map();
for (const [, , path, , oid] of files) {
  if (
    wanted.has(path) ||
    path === custodyReadme ||
    /\/(?:manifest|artifact-index)\.json$/.test(path)
  )
    blobs.set(oid, null);
}
const oids = [...blobs.keys()];
for (let i = 0; i < oids.length; i += 128) {
  const batch = oids.slice(i, i + 128);
  const pack = execFileSync('git', ['cat-file', '--batch'], {
    input: batch.join('\n') + '\n',
    maxBuffer: 64 * 1024 * 1024,
  });
  let offset = 0;
  for (const oid of batch) {
    const split = pack.indexOf(10, offset);
    const [key, type, length] = pack.subarray(offset, split).toString().split(' ');
    if (key !== oid || type !== 'blob') throw new Error('Invalid baseline blob ' + oid);
    blobs.set(oid, pack.subarray(split + 1, split + 1 + Number(length)));
    offset = split + 2 + Number(length);
  }
}
for (const [id, , path, , oid] of files.filter((row) =>
  /\/(?:manifest|artifact-index)\.json$/.test(row[2]),
)) {
  const manifest = JSON.parse(blobs.get(oid).toString());
  const archive = manifest.format === 'ordinary-historical-source-archive';
  const entries = archive ? manifest.sources : manifest.entries;
  if (!Array.isArray(entries)) continue;
  for (const [i, entry] of entries.entries()) {
    const name = archive ? entry.relative + '.txt' : (entry.carrier ?? entry.file);
    if (typeof name !== 'string') continue;
    const target = join(dirname(path), name);
    if (!wanted.has(target)) continue;
    const sha =
      entry.sha256 ?? entry.testedSHA256 ?? entry.semanticEpochSHA256 ?? entry.proofEpochSHA256;
    const origin = archive ? entry.relative : entry.originalPath;
    if (typeof origin !== 'string' || !Number.isInteger(entry.bytes) || !/^[a-f0-9]{64}$/.test(sha))
      throw new Error('Incomplete capture metadata ' + id + ':' + i);
    const refs = manifests.get(target) ?? [];
    refs.push({ id, index: i, sha, bytes: entry.bytes, origin });
    manifests.set(target, refs);
  }
}
const [custodyId, , , , custodyOid] = files.find((row) => row[2] === custodyReadme);
let custodyPins = 0;
for (const [i, line] of blobs.get(custodyOid).toString().split('\n').entries()) {
  const pin = /^- \[[^\]]+\]\(([^)]+)\), from `([^`]+)`: `([a-f0-9]{64})`\.$/.exec(line);
  if (!pin) continue;
  const target = join(dirname(custodyReadme), pin[1]);
  if (!wanted.has(target)) throw new Error('Custody capture absent from file inventory');
  manifests.set(target, [{ id: custodyId, index: 'L' + (i + 1), sha: pin[3], origin: pin[2] }]);
  custodyPins++;
}
if (custodyPins !== 4) throw new Error('Expected four custody entries with published digests');
function safeString(key, value) {
  if (/^(?:[a-f\d]{40}|[a-f\d]{64}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(value))
    return true;
  if (/^(?:id|[a-zA-Z]*Id|code|scope|metric|status)$/.test(key)) {
    return (
      /^[a-z]$|^(?:[A-Za-z]+-?)?\d+(?:-\d+)*$/.test(value) ||
      /^(?:whole|node|step|days|hours|tokens|pending|optimal|failed|passed|running|queued)$/.test(
        value,
      )
    );
  }
  return false;
}
function jsonRanges(source) {
  if (!/^\s*[[{]/.test(source)) return;
  try {
    JSON.parse(source);
  } catch {
    return;
  }
  const errors = [];
  const root = parseTree(source, errors, { disallowComments: true });
  if (!root || errors.length) throw new Error('JSON parsers disagree');
  const ranges = [];
  function visit(node, key = '') {
    if (node.type === 'property') {
      const [name, value] = node.children;
      if (!/^[A-Za-z_$][\w$.-]*$/.test(name.value))
        ranges.push([name.offset, name.offset + name.length]);
      visit(value, name.value);
    } else if (node.type === 'string') {
      if (!safeString(key, node.value)) ranges.push([node.offset, node.offset + node.length]);
    } else for (const child of node.children ?? []) visit(child);
  }
  visit(root);
  return ranges;
}
function codeRanges(source, origin) {
  const file = ts.createSourceFile(origin, source, ts.ScriptTarget.Latest, true);
  if (
    file.parseDiagnostics.length ||
    !file.statements.some(
      (node) =>
        ts.isImportDeclaration(node) ||
        (ts.canHaveModifiers(node) &&
          ts.getModifiers(node)?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword)),
    )
  )
    return;
  const ranges = [];
  let previous = 0;
  function visit(node) {
    const children = node.getChildren(file);
    if (children.length && !ts.isJSDoc(node) && !ts.isTemplateExpression(node)) {
      children.forEach(visit);
      return;
    }
    const start = node.getStart(file);
    if (start < previous) return;
    if (source.slice(previous, start).trim()) ranges.push([previous, start]);
    const imported =
      ts.isStringLiteral(node) &&
      ts.isImportDeclaration(node.parent) &&
      node.parent.moduleSpecifier === node &&
      /^[\w@./:-]+$/.test(node.text);
    if (
      !imported &&
      (ts.isStringLiteralLike(node) ||
        ts.isTemplateExpression(node) ||
        ts.isJSDoc(node) ||
        node.kind === ts.SyntaxKind.JsxText ||
        node.kind === ts.SyntaxKind.RegularExpressionLiteral)
    )
      ranges.push([start, node.end]);
    previous = node.end;
  }
  visit(file);
  return ranges;
}
const field = /^(?:([A-Za-z_$][\w$]*)|"([A-Za-z_$][\w$.-]*)"):\s*(.*?)\s*,?$/;
function diagnosticLine(raw) {
  const text = raw.trim();
  if (!text) return true;
  if (
    /^(?:bun test v\d+\.\d+\.\d+[^ ]* \([a-f\d]+\)|\d+ (?:pass|fail|skip|todo|expect\(\) calls)|Ran \d+ tests? across \d+ files?\. \[[\d.ms]+\]|@@ -[\d,]+ \+[\d,]+ @@|[-+] (?:Expected|Received)\s+[-+] \d+|[+-]?\s*\d+\s*[+-])$/.test(
      text,
    )
  )
    return true;
  if (/^at (?:[^\n]*\()?[^\s()]+:\d+:\d+\)?$/.test(text)) return true;
  const value = text.replace(/^[-+]\s+/, '').trim();
  if (/^[[\]{},\s]+$/.test(value)) return true;
  const m = field.exec(value);
  if (!m) return false;
  const v = m[3],
    key = m[1] ?? m[2];
  if (/^(?:null|true|false|undefined|-?\d+(?:\.\d+)?|[[\]{},\s]+)$/.test(v)) return true;
  if (v.startsWith('"')) {
    try {
      const literal = JSON.parse(v);
      return typeof literal === 'string' && safeString(key, literal);
    } catch {
      return false;
    }
  }
  return false;
}
function toBytes(source, ranges) {
  const boundaries = [...new Set(ranges.flat())].sort((a, b) => a - b);
  const positions = new Map();
  let offset = 0,
    byte = 0;
  for (const to of boundaries) {
    byte += Buffer.byteLength(source.slice(offset, to));
    positions.set(to, byte);
    offset = to;
  }
  return ranges.map(([a, b]) => [positions.get(a), positions.get(b)]).sort((a, b) => a[0] - b[0]);
}
const outs = ['claim_id\treading'],
  byFile = [
    'file_id\tformat_or_provenance\tprovenance_locators\tinitial_U\tprior_copy_U\tnewly_located_U\tremaining_U',
  ];
for (const { id, path, oid, spans } of records.values()) {
  const bytes = blobs.get(oid),
    source = bytes.toString(),
    refs = manifests.get(path) ?? [];
  if (refs.length) {
    const digest = createHash('sha256').update(bytes).digest('hex');
    // Proof: a same-size one-byte change to carrier 10104 refused its declared SHA-256.
    for (const ref of refs)
      if ((ref.bytes !== undefined && ref.bytes !== bytes.length) || ref.sha !== digest)
        throw new Error('Capture digest mismatch at ' + id + ' via ' + ref.id + ':' + ref.index);
  }
  const prior = sourceOids.has(oid) || historical.has(id);
  // The manifest also records aliases such as 02.source.txt for identical copied bytes.
  const originals = refs
    .map((ref) => ref.origin)
    .filter((name) => !/\/\d+\.source\.txt$/.test(name));
  const origins = (originals.length ? originals : [path]).map((name) => name.replace(/\.txt$/, ''));
  let kind = 'unverified',
    reading,
    excluded,
    lineFlags;
  if (prior) kind = 'prior-whole-source-copy';
  else {
    const json = jsonRanges(source);
    if (json) {
      kind = 'complete-json';
      reading = 'json-structure-or-scalar';
      excluded = toBytes(source, json);
    } else if (origins.every((name) => /\.[cm]?[jt]sx?$/.test(name))) {
      const ranges = codeRanges(source, origins[0]);
      if (ranges) {
        kind = refs.length ? 'digest-bound-source' : 'parsed-source-capture';
        reading = 'source-syntax';
        excluded = toBytes(source, ranges);
      }
    } else if (
      /^bun test v\d+\.\d+\.\d+[^\n]*\([a-f\d]+\)\r?$/m.test(source) &&
      /^Ran \d+ tests? across \d+ files?\. \[[\d.ms]+\]\r?$/m.test(source) &&
      /^\s*\d+ fail\r?$/m.test(source)
    ) {
      kind = 'bun-test-transcript';
      reading = 'runner-or-diagnostic-structure';
      lineFlags = source.split('\n').map(diagnosticLine);
    } else if (refs.length)
      kind = origins.every((name) => /\.md$/.test(name))
        ? 'digest-bound-prose'
        : 'digest-bound-other';
  }
  let covered = 0,
    watch = 0;
  for (const [first, last, start, end] of spans) {
    if (!reading) continue;
    if (excluded) {
      while (watch < excluded.length && excluded[watch][1] <= start) watch++;
      if (watch < excluded.length && excluded[watch][0] < end) continue;
    } else if (!lineFlags.slice(first - 1, last).every(Boolean)) continue;
    outs.push(id + ':' + start + '-' + end + '\t' + reading);
    covered++;
  }
  byFile.push(
    [
      id,
      kind,
      refs.map((r) => r.id + ':' + r.index).join(',') || '-',
      spans.length,
      prior ? spans.length : 0,
      covered,
      prior ? 0 : spans.length - covered,
    ].join('\t'),
  );
}
for (const [name, lines] of [
  ['text-record-files.tsv.gz', byFile],
  ['text-record-claims.tsv.gz', outs],
]) {
  const text = lines.join('\n') + '\n',
    path = join(folder, name);
  if (verify) {
    // Proof: removing one claim row made --verify name the altered claim ledger.
    if (gunzipSync(readFileSync(path)).toString() !== text)
      throw new Error('Evidence differs from baseline reconstruction: ' + name);
  } else writeFileSync(path, gzipSync(text, { level: 9 }));
}
process.stdout.write(
  `${records.size} text records, ${outs.length - 1} newly located baseline U spans\n`,
);
