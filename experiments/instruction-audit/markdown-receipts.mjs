import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

const audit = import.meta.dir,
  base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const verify = process.argv[2] === '--verify';
if (process.argv.length !== (verify ? 3 : 2))
  throw Error('usage: bun markdown-receipts.mjs [--verify]');
const files = readFileSync(join(audit, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline');
const byPath = new Map(files.map((row) => [row[2], row]));
const byName = new Map();
for (const row of files) {
  const name = basename(row[2]);
  const siblings = byName.get(name) ?? [];
  siblings.push(row);
  byName.set(name, siblings);
}
const docs = new Map(
  files
    .filter((row) => ['evidence-document', 'archived-change'].includes(row[6]))
    .map((row) => [row[0], { row, claims: [] }]),
);
for (const line of gunzipSync(readFileSync(join(audit, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, label] = line.split('\t');
  if (label === 'U' && docs.has(id))
    docs.get(id).claims.push({
      id: id + ':' + start + '-' + end,
      first: +first,
      last: +last,
      start: +start,
      end: +end,
    });
}
function readBlobs(selected, consume) {
  for (let i = 0; i < selected.length; i += 64) {
    const batch = selected.slice(i, i + 64);
    const pack = execFileSync('git', ['cat-file', '--batch'], {
      input: batch.map((row) => row[4]).join('\n') + '\n',
      maxBuffer: 120 * 1024 * 1024,
    });
    let at = 0;
    for (const row of batch) {
      const split = pack.indexOf(10, at),
        end = split + 1 + Number(row[5]);
      if (pack.subarray(at, split).toString() !== row[4] + ' blob ' + row[5])
        throw Error('Invalid Git blob ' + row[0]);
      consume(row, pack.subarray(split + 1, end));
      at = end + 1;
    }
  }
}
const shaCache = new Map();
function fileDigest(row) {
  if (!shaCache.has(row[4]))
    shaCache.set(
      row[4],
      createHash('sha256')
        .update(execFileSync('git', ['cat-file', 'blob', row[4]], { maxBuffer: 120 * 1024 * 1024 }))
        .digest('hex'),
    );
  return shaCache.get(row[4]);
}
function digestOwner(name, sha, docPath) {
  if (!/^[\w.@/-]+$/.test(name) || !name.includes('.') || !/^[a-f\d]{64}$/i.test(sha)) return;
  const direct = [byPath.get(join(dirname(docPath), name)), byPath.get(name)].filter(Boolean);
  const targets = direct.length
    ? direct
    : (byName.get(basename(name)) ?? []).filter(
        (row) => row[2].endsWith('/' + name) || row[2] === name,
      );
  // Proof: changing one digest digit in the registry census file's row withdrew that exact claim.
  const matched = targets.filter(
    (row) => row[3].startsWith('100') && fileDigest(row) === sha.toLowerCase(),
  );
  if (matched.length > 0)
    return matched
      .map((row) => row[0])
      .filter((id, i, all) => all.indexOf(id) === i)
      .join(',');
}
const commits = new Set(
  execFileSync('git', ['rev-list', base], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
    .trimEnd()
    .split('\n'),
);
const observedFiles = files.filter((row) => ['text-record', 'log'].includes(row[6]));
const rawOutput = new Map();
function changeScope(path) {
  return /^(openspec\/changes\/(?:archive\/)?[^/]+)\//.exec(path)?.[1] ?? dirname(path);
}
const summary =
  /^(?:bun test v\d+\.\d+\.\d+[^ ]* \([a-f\d]+\)|\d+ (?:pass|fail|skip|todo|filtered out|expect\(\) calls)|Ran \d+ tests? across \d+ files?\.(?: \[[\d.ms]+\])?|Test Files\s+\d+ (?:passed|failed)(?:\s*\|\s*\d+ (?:passed|failed|skipped))*\s*\(\d+\)|Tests\s+\d+ (?:passed|failed)(?:\s*\|\s*\d+ (?:passed|failed|skipped))*\s*\(\d+\)|(?:NX\s+)?Successfully ran target [\w:-]+ for project [\w@./-]+(?: and \d+ tasks? (?:it depends|they depend) on)?\.?|All matched files use Prettier code style!)$/;
readBlobs(observedFiles, (row, blob) => {
  const text = stripVTControlCharacters(blob.toString());
  const bun =
    /^bun test v\d+\.\d+\.\d+/m.test(text) && /^Ran \d+ tests? across \d+ files?\./m.test(text);
  const vitest =
    /^\s*RUN\s+v\d+\.\d+\.\d+\s/m.test(text) &&
    /^\s*Test Files\s+\d+ (?:passed|failed)/m.test(text);
  const nx = /^\s*NX\s+Successfully ran target /m.test(text);
  if (!bun && !vitest && !nx) return;
  for (const [i, line] of text.split('\n').entries()) {
    const s = line.trim();
    const key = changeScope(row[2]) + '\0' + s;
    if (summary.test(s) && !rawOutput.has(key)) rawOutput.set(key, row[0] + ':' + (i + 1));
  }
});
function textOf(node) {
  return node.value ?? node.children?.map(textOf).join('') ?? '';
}
const prospective =
  /\b(?:expected\s*:|expected (?:output|results?|failure|exit)|sample output|illustrative|hypothetical|examples?\s*:|example (?:output|run)|to be (?:run|executed)|pending checks?|future (?:work|checks?)|planned (?:checks?|commands?|probes?)|acceptance criteria|verification plan)/i;
const verdicts = new Map();
const verifiedPaths = new Set();
const command =
  /^\(?(?:cd [\w@./-]+ && )?(?:(?:env |[A-Z_][\w]*=[\w/.-]+ |-u [A-Z_]+ )*)(?:bunx?|nx|git|jq|openspec|bash|sh|cargo|node|prettier|tsc) [\w/.:@\-+*=, [\]]+\)?$/;
function measured(value) {
  const parts = value.trim().split(/[,;]\s+|\s+\/\s+/);
  const count =
    /^\d[\d,]* (?:pass(?:ed)?|fail(?:ed)?|skip(?:ped)?|expect\(\) calls|assertions?|tests?|files?|items?|errors?|warnings?)\.?$/i;
  return (
    parts.length >= 2 &&
    parts.every((part) => count.test(part) || summary.test(part) || /^exit \d{1,3}\.?$/i.test(part))
  );
}
function save(claim, kind, owner) {
  if (!verdicts.has(claim.id)) verdicts.set(claim.id, [kind, owner]);
}
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
readBlobs(
  [...docs.values()].map((d) => d.row),
  (row, blob) => {
    const { claims } = docs.get(row[0]);
    if (!claims.length) return;
    const source = blob.toString(),
      lines = source.split('\n'),
      positions = [0];
    for (let p = blob.indexOf(10); p !== -1; p = blob.indexOf(10, p + 1)) positions.push(p + 1);
    const claimsAt = new Map();
    for (const claim of claims) {
      const group = claimsAt.get(claim.first) ?? [];
      group.push(claim);
      claimsAt.set(claim.first, group);
    }
    const nodes = fromMarkdown(source, options).children,
      headings = [];
    const receiptDocument = /(?:^|\/)(?:verify(?:[.-]|\/)|evidence(?:[/-]))/.test(row[2]);
    function lineVerdict(n, kind, owner) {
      for (const c of claimsAt.get(n) ?? []) if (c.last === n) save(c, kind, owner);
    }
    function checkDigest(n, name, sha) {
      const match = digestOwner(name, sha, row[2]);
      if (match) lineVerdict(n, 'named-blob-sha256', match);
    }
    for (const [index, node] of nodes.entries()) {
      if (node.type === 'heading') {
        headings.length = node.depth;
        headings[node.depth - 1] = textOf(node);
        continue;
      }
      const start = node.position.start.line,
        end = node.position.end.line;
      const prior = nodes[index - 1],
        intro = prior?.type === 'paragraph' ? textOf(prior).slice(-360) : '';
      // Proof: changing the 654-test run intro to "Expected:" withdrew all four output claims.
      const future = headings.some((h) => prospective.test(h)) || prospective.test(intro);
      if (node.type === 'table') {
        const [heading, ...body] = node.children;
        const labels = heading.children.map((c) => textOf(c).trim().toLowerCase());
        const pathCol = labels.findIndex((h) =>
          /^(?:file|path|artifact|packet|filename|source file)$/.test(h),
        );
        const hashCol = labels.findIndex((h) =>
          /^(?:(?:compressed|file|source) )?sha[- ]?256(?: digest)?$/.test(h),
        );
        const sizeCol = labels.findIndex((h) => /^(?:bytes|size \(bytes\))$/.test(h));
        const commandCol = labels.findIndex((h) => /^(?:command|command run)$/.test(h));
        const exitCol = labels.findIndex((h) => /^(?:exit|exit code|status)$/.test(h));
        const outCol = labels.findIndex((h) =>
          /^(?:result|actual|observed|observation|output|decisive output|fresh observation)$/.test(
            h,
          ),
        );
        if (heading.children.some((c) => prospective.test(textOf(c))) || future) continue;
        for (const tr of body) {
          const cells = tr.children.map((c) => textOf(c).trim()),
            n = tr.position.start.line;
          if (cells.length !== labels.length) continue;
          if (
            pathCol >= 0 &&
            hashCol >= 0 &&
            (cells.length === 2 || (cells.length === 3 && sizeCol >= 0))
          ) {
            const owner = digestOwner(cells[pathCol], cells[hashCol], row[2]);
            if (
              owner &&
              (sizeCol === -1 ||
                files[Number(owner.split(',')[0]) - 1][5] === cells[sizeCol].replace(/,/g, ''))
            )
              lineVerdict(n, 'named-blob-sha256', owner);
          }
          if (!receiptDocument || outCol < 0) continue;
          const observed = cells[outCol],
            isMeasure = measured(observed),
            bound = rawOutput.get(changeScope(row[2]) + '\0' + observed);
          if (
            !isMeasure &&
            !(summary.test(observed) && (exitCol >= 0 || (bound && observed.length >= 20)))
          )
            continue;
          const witness = bound ?? row[0] + ':' + heading.position.start.line;
          if (
            (cells.length === 2 ||
              (cells.length === 3 &&
                exitCol >= 0 &&
                /^(?:0|[1-9]\d{0,2})$/.test(cells[exitCol]))) &&
            commandCol >= 0 &&
            tr.children[commandCol].children.length === 1 &&
            tr.children[commandCol].children[0].type === 'inlineCode' &&
            command.test(cells[commandCol])
          )
            lineVerdict(
              n,
              exitCol >= 0 ? 'reported-command-exit-and-output' : 'reported-command-output',
              witness,
            );
          else {
            const cell = tr.children[outCol],
              cellStart = cell.position.start.column - 1,
              cellEnd = cell.position.end.column - 1;
            const before = positions[n - 1] + Buffer.byteLength(lines[n - 1].slice(0, cellStart)),
              after = positions[n - 1] + Buffer.byteLength(lines[n - 1].slice(0, cellEnd));
            for (const c of claimsAt.get(n) ?? [])
              if (c.last === n && c.start >= before && c.end <= after)
                save(c, 'reported-output-cell', witness);
          }
        }
      } else if (node.type === 'code') {
        if (
          future ||
          !receiptDocument ||
          !['', 'text', 'txt', 'log', 'console', 'output'].includes(node.lang ?? '')
        )
          continue;
        const flags = new Map();
        const runnerLines = lines
          .slice(start, end - 1)
          .map((line) => stripVTControlCharacters(line).trim());
        const count = (pattern) => runnerLines.map((s) => pattern.exec(s)).filter(Boolean);
        const ran = count(/^Ran (\d+) tests? across \d+ files?\. \[[\d.ms]+\]$/);
        const pass = count(/^(\d+) pass$/),
          fail = count(/^(\d+) fail$/);
        const optional = count(/^(\d+) (?:skip|todo)$/);
        const bunReceipt =
          ran.length === 1 &&
          pass.length === 1 &&
          fail.length === 1 &&
          Number(ran[0][1]) ===
            [...pass, ...fail, ...optional].reduce((n, m) => n + Number(m[1]), 0);
        const vitestReceipt =
          runnerLines.some((s) => s.startsWith('Test Files') && summary.test(s)) &&
          runnerLines.some((s) => s.startsWith('Tests') && summary.test(s)) &&
          runnerLines.some((s) => /^Duration\s+\d+(?:\.\d+)?s\b/.test(s));
        for (let n = start + 1; n < end; n++) {
          const s = stripVTControlCharacters(lines[n - 1]).trim();
          const hashsum = /^([a-f0-9]{64})\s+\*?([\w@./-]+)$/.exec(s);
          if (hashsum) checkDigest(n, hashsum[2], hashsum[1]);
          if (!summary.test(s)) continue;
          flags.set(n, s);
        }
        for (const [n] of flags)
          for (const c of claimsAt.get(n) ?? []) {
            if (c.last >= end) continue;
            const captured = [];
            let saw = false,
              hasAnchor = false;
            for (let line = n; line <= c.last; line++) {
              if (!lines[line - 1].trim()) continue;
              const text = flags.get(line);
              if (!text) {
                saw = false;
                break;
              }
              saw = true;
              const literal = rawOutput.get(changeScope(row[2]) + '\0' + text);
              if (literal) {
                captured.push(literal);
                if (text.length >= 20) hasAnchor = true;
              }
            }
            if (saw && (bunReceipt || vitestReceipt || hasAnchor))
              save(
                c,
                'literal-runner-output',
                bunReceipt || vitestReceipt ? row[0] + ':' + start : captured[0],
              );
          }
      } else if (
        (node.type === 'paragraph' || node.type === 'list') &&
        !future &&
        receiptDocument
      ) {
        for (let n = start; n <= end; n++) {
          const s = lines[n - 1].replace(/[*`]/g, '').trim();
          const digest =
            /^(?:[-+]\s+)?([\w.@/-]+)\s*[:=]\s*(?:sha[- ]?256\s*[:=]?\s*)?([a-f\d]{64})\.?$/i.exec(
              s,
            );
          if (digest) checkDigest(n, digest[1], digest[2]);
          const identity =
            /^(?:[-+]\s+)?(?:base(?: commit| sha)?|head(?: commit)?|commit|revision|verified implementation|implementation commit range|tested commit|source commit|source sha)\s*[:=]\s*([a-f\d]{40})(?:\.\.([a-f\d]{40}))?\.?$/i.exec(
              s,
            );
          if (identity && commits.has(identity[1]) && (!identity[2] || commits.has(identity[2])))
            lineVerdict(
              n,
              'reachable-commit-identifier',
              identity.slice(1).filter(Boolean).join('..'),
            );
        }
      }
    }
    if (claims.some((c) => verdicts.has(c.id))) verifiedPaths.add(row[0]);
  },
);
const output =
  'claim_id\treading\twitness\n' +
  [...verdicts].map(([id, v]) => [id, ...v].join('\t') + '\n').join('');
const dest = join(audit, 'markdown-receipts.tsv.gz');
if (verify) {
  if (gunzipSync(readFileSync(dest)).toString() !== output)
    throw Error('Markdown receipt ledger disagrees with pinned inputs');
} else writeFileSync(dest, gzipSync(output, { level: 9 }));
process.stdout.write(
  verdicts.size + ' Markdown receipt claims in ' + verifiedPaths.size + ' files\n',
);
