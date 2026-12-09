import { deepStrictEqual, ok, strictEqual, throws } from 'node:assert';
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import ts from 'typescript';
import { YAML } from 'bun';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1',
  dir = import.meta.dir;
const historical = 'tools/tool-remote-scripts/src/fixtures/ordinary-febb-sources/';
const ci = 'openspec/changes/ci-remote-capacity/evidence/source-restoration-ci-20261030/';
const readTSV = (name) =>
  (name.endsWith('.gz') ? gunzipSync(readFileSync(join(dir, name))) : readFileSync(join(dir, name)))
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((x) => x.split('\t'));
const git = (...args) => execFileSync('git', args, { maxBuffer: 64 << 20 });
const files = readTSV('files.tsv').filter((r) => r[1] === 'baseline');
const paths = new Map(files.map((r) => [r[2], r])),
  byId = new Map(files.map((r) => [r[0], r]));
const sourceTypes = new Map(readTSV('text-record-files.tsv.gz').map((r) => [r[0], r]));
const prior = new Set(
  [
    'text-record-claims.tsv.gz',
    'captured-markdown-spans.tsv.gz',
    'dom-receipt-claims.tsv.gz',
  ].flatMap((f) => readTSV(f).map((r) => r[0])),
);
const population = new Map();
for (const [id, a, b, l, h, cl] of readTSV('claims.tsv.gz')) {
  if (cl !== 'U' || Number(sourceTypes.get(id)?.[4]) !== 0 || prior.has(id + ':' + l + '-' + h))
    continue;
  if (!population.has(id)) population.set(id, []);
  population.get(id).push([+a, +b, +l, +h]);
}
strictEqual(
  [...population.values()].reduce((n, r) => n + r.length, 0),
  21556,
);
strictEqual(population.size, 2212);
const cache = new Map();
function blob(path, ref = base) {
  const key = ref + ':' + path;
  if (!cache.has(key)) cache.set(key, git('show', key));
  return cache.get(key);
}
function batches(oids) {
  const list = [...new Set(oids)];
  const bytes = execFileSync('git', ['cat-file', '--batch'], {
    input: list.join('\n') + '\n',
    maxBuffer: 96 << 20,
  });
  const indexed = new Map();
  let at = 0;
  for (const oid of list) {
    const e = bytes.indexOf(10, at);
    const [actual, kind, count] = bytes.subarray(at, e).toString().split(' ');
    strictEqual(actual, oid);
    strictEqual(kind, 'blob');
    indexed.set(oid, bytes.subarray(e + 1, e + 1 + Number(count)));
    at = e + 2 + Number(count);
  }
  return indexed;
}
const proofDir = 'openspec/changes/cross-project-dependencies/evidence/task-7-wire-round2-proofs/';
const refusalDir = 'openspec/changes/set-step-node-parallelism/evidence/first-child-2026-10-17/';
const refusalSnapshot = refusalDir + 'hook-proof-refusal-before-prettier.ts.txt';
const refusalOwner = 'libs/wbs/domain/contracts/src/http/refusal.ts';
const refusalEpoch = 'aeb2e33f8313857dd0c388c2244dfea05aa7bfa6';
const mutationAudit = proofDir + 'puni-round2-review-mutation-audit.txt';
const selected = [...population.keys()].filter(
  (id) =>
    sourceTypes.get(id)[1] === 'bun-test-transcript' ||
    byId.get(id)[2].startsWith(historical) ||
    [ci + '0004.txt', mutationAudit, refusalSnapshot].includes(byId.get(id)[2]),
);
const bodies = batches(selected.map((id) => byId.get(id)[4]));
const digest = (b) => createHash('sha256').update(b).digest('hex');
const workflow = '.github/workflows/ci.yml',
  testPath = 'tools/tool-git-hooks/src/hooks/ci-capacity-workflow.test.ts';
const ciManifest = JSON.parse(blob(ci + 'manifest.json'));
const packet = JSON.parse(blob(ci + '0000.txt'));
function checkedCarrier(name, owner, bytes = blob(ci + name)) {
  const hash = digest(bytes);
  const refs = ciManifest.entries.filter((e) => e.carrier === name);
  ok(
    refs.length > 0 && refs.every((ref) => ref.testedSHA256 === hash && ref.bytes === bytes.length),
  );
  ok(refs.some((ref) => ref.originalPath.endsWith('/' + owner)));
  ok(packet.controls.some((e) => e.path === owner && e.sha256 === hash && !e.absolute));
  return bytes;
}
const workflowBytes = checkedCarrier('0004.txt', workflow),
  testBytes = checkedCarrier('0007.txt', testPath);
const archive = JSON.parse(blob(historical + 'manifest.json'));
strictEqual(archive.sources.length, 17);
for (const pin of archive.sources) {
  const text = blob(historical + pin.relative + '.txt');
  ok(text.length === pin.bytes && digest(text) === pin.sha256);
  ok(text.equals(blob(pin.relative, archive.sourceIdentity)), 'historical source bytes differ');
}
const results = [
  'file_id\tstart_line\tend_line\tstart_byte\tend_byte\tclass\tstatus\twitness\tgrade',
];
const byte = (s, pos) => Buffer.byteLength(s.slice(0, pos));
function sourceBoundaries(text, path) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  strictEqual(file.parseDiagnostics.length, 0);
  const unsafe = [];
  const token = (node) => {
    if (
      ts.isJSDoc(node) ||
      ts.isTemplateExpression(node) ||
      ts.isNoSubstitutionTemplateLiteral(node)
    ) {
      unsafe.push([byte(text, node.pos), byte(text, node.end)]);
      return;
    }
    if (ts.isStringLiteral(node)) {
      // Require the grammar to put the value in a type, module identity,
      // discriminant, key, or exact equality operand. Leave messages and descriptions open.
      const p = node.parent;
      const key =
        ts.isLiteralTypeNode(p) ||
        ts.isImportDeclaration(p) ||
        ts.isExportDeclaration(p) ||
        (ts.isPropertyAssignment(p) &&
          (p.name === node ||
            ['kind', 'status', 'type', 'code', 'role', 'state', 'phase'].includes(
              p.name.getText(file),
            ))) ||
        (ts.isBinaryExpression(p) &&
          [
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            ts.SyntaxKind.ExclamationEqualsEqualsToken,
          ].includes(p.operatorToken.kind));
      if (!key || !/^[@./a-zA-Z0-9_-]+$/.test(node.text))
        unsafe.push([byte(text, node.getStart(file)), byte(text, node.end)]);
    }
    ts.forEachChild(node, token);
  };
  token(file);
  // TypeScript's trivia API uses token boundaries, so comment-like text in
  // strings is never mistaken for a real comment.
  function comments(node) {
    if (node.getChildCount(file)) {
      node.getChildren(file).forEach(comments);
      return;
    }
    for (const list of [
      ts.getLeadingCommentRanges(text, node.pos),
      ts.getTrailingCommentRanges(text, node.end),
    ])
      for (const c of list ?? []) unsafe.push([byte(text, c.pos), byte(text, c.end)]);
  }
  comments(file);
  return unsafe;
}
function workflowLines(lines) {
  const jobs = YAML.parse(lines.join('\n')).jobs;
  ok(
    Object.keys(jobs).length > 10 &&
      jobs.gate_remote_model.steps.some((step) => step.name === 'Set up source test Node'),
  );
  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return true;
    if (trimmed.startsWith('#')) return false;
    if (/\s#(?!\s*v\d+\s*$)/.test(line) || /(?:^|[;{]\s*)\s*(?:echo|printf)\b/.test(line))
      return false;
    return true;
  });
}
// A complete Bun diagnostic object is parsed without evaluating JavaScript. Free
// text inside string cells remains reviewable even when the outer object is a fixture.
function operand(raw) {
  const wrapper = 'const captured = (';
  const file = ts.createSourceFile(
    'diagnostic.ts',
    wrapper + raw + ');',
    ts.ScriptTarget.Latest,
    true,
  );
  if (file.parseDiagnostics.length || file.statements.length !== 1) return;
  const init = file.statements[0]?.declarationList?.declarations?.[0]?.initializer;
  if (!init || !ts.isParenthesizedExpression(init)) return;
  const blocked = new Set();
  function walk(n) {
    if (ts.isObjectLiteralExpression(n))
      return n.properties.every(
        (p) =>
          ts.isPropertyAssignment(p) &&
          (ts.isIdentifier(p.name) ||
            (ts.isStringLiteral(p.name) && /^[\w.-]+$/.test(p.name.text))) &&
          walk(p.initializer),
      );
    if (ts.isArrayLiteralExpression(n)) return n.elements.every(walk);
    if (ts.isStringLiteral(n)) {
      if (
        !/^[\w:./@#-]{0,160}$/.test(n.text) ||
        /^(?:prompt|instructions?|notes?|description|message)$/i.test(
          n.parent.name?.getText(file) ?? '',
        )
      ) {
        const start = file.getLineAndCharacterOfPosition(n.getStart(file)).line,
          end = file.getLineAndCharacterOfPosition(n.end).line;
        for (let index = start; index <= end; index++) blocked.add(index);
      }
      return true;
    }
    return (
      ts.isNumericLiteral(n) ||
      [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(
        n.kind,
      ) ||
      (ts.isPrefixUnaryExpression(n) &&
        n.operator === ts.SyntaxKind.MinusToken &&
        ts.isNumericLiteral(n.operand))
    );
  }
  return walk(init.expression) ? blocked : undefined;
}
const ownerSources = new Map();
function ownerFile(path) {
  if (!ownerSources.has(path)) ownerSources.set(path, blob(path).toString().split('\n'));
  return ownerSources.get(path);
}
const suiteNames = new Map();
function declaredCases(path) {
  if (suiteNames.has(path)) return suiteNames.get(path);
  const file = ts.createSourceFile(path, ownerFile(path).join('\n'), ts.ScriptTarget.Latest, true);
  const names = new Map();
  const add = (name, node) => {
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
    names.set(name, names.has(name) ? -1 : line);
  };
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ['it', 'test'].includes(node.expression.text)
    ) {
      const title = node.arguments[0];
      if (title && ts.isStringLiteralLike(title)) add(title.text, title);
      else if (title && ts.isTemplateExpression(title) && title.templateSpans.length === 1) {
        const variable = title.templateSpans[0].expression;
        let loop = node.parent;
        while (loop && !ts.isForOfStatement(loop)) loop = loop.parent;
        if (loop && ts.isIdentifier(variable) && ts.isVariableDeclarationList(loop.initializer)) {
          const binding = loop.initializer.declarations[0].name;
          let cases = loop.expression;
          if (ts.isAsExpression(cases)) cases = cases.expression;
          if (ts.isArrayBindingPattern(binding) && ts.isArrayLiteralExpression(cases)) {
            const slot = binding.elements.findIndex(
              (e) =>
                ts.isBindingElement(e) && ts.isIdentifier(e.name) && e.name.text === variable.text,
            );
            for (const entry of cases.elements) {
              const value = ts.isArrayLiteralExpression(entry) ? entry.elements[slot] : undefined;
              if (value && ts.isStringLiteral(value))
                add(title.head.text + value.text + title.templateSpans[0].literal.text, title);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  if (!file.parseDiagnostics.length) visit(file);
  suiteNames.set(path, names);
  return names;
}
function transcript(lines) {
  const flags = new Map();
  if (
    !/^bun test v\d+\.\d+\.\d+ \([\da-f]+\)$/.test(lines[0]) ||
    !lines.slice(-6).some((l) => /^Ran \d+ tests? across \d+ files?\. \[.+\]$/.test(l))
  )
    return flags;
  const terminal = lines
    .slice(-10)
    .map((t) => /^\s*(\d+) fail$/.exec(t))
    .find(Boolean);
  if (!terminal || Number(terminal[1]) === 0) return flags;
  const failures = lines.filter((l) => /^\(fail\) /.test(l)).length;
  if (failures !== Number(terminal[1]) && failures !== 2 * Number(terminal[1])) return flags;
  let active = '',
    first = 0;
  for (let end = 0; end < lines.length; end++) {
    const line = lines[end],
      header = /^((?:[\w.-]+\/)+[\w.-]+\.(?:test|spec)\.[cm]?[jt]sx?):$/.exec(line);
    if (header) {
      active = paths.has(header[1]) ? header[1] : '';
      first = end + 1;
      continue;
    }
    if (/^\((?:pass|skip|todo)\) /.test(line)) {
      first = end + 1;
      continue;
    }
    if (!/^\(fail\) /.test(line) || !active) continue;
    const suffix = '/' + active + ':';
    const stack = lines.slice(first, end).find((s) => /^\s*at /.test(s) && s.includes(suffix));
    if (!stack) {
      first = end + 1;
      continue;
    }
    const anchor = Number(stack.split(suffix).at(-1).split(':')[0]);
    const owner = ownerFile(active);
    const name = line
      .replace(/^\(fail\) /, '')
      .replace(/ \[[\d.]+m?s\]$/, '')
      .split(' > ')
      .at(-1);
    const literal = declaredCases(active).get(name) ?? -1;
    let matched = 0,
      sourceLine = 0,
      previousMatched = 0;
    const snippets = new Map();
    for (let k = first; k < end; k++) {
      const row = /^\s*(\d+) \|( ?)(.*)$/.exec(lines[k]);
      if (row && owner[Number(row[1]) - 1] === row[3]) {
        snippets.set(k, Number(row[1]));
        if (row[3].trim().length >= 8 && previousMatched === Number(row[1]) - 1) {
          matched++;
          sourceLine = Number(row[1]);
        }
        previousMatched = Number(row[1]);
      } else previousMatched = 0;
    }
    if (literal === -1 && !matched) {
      first = end + 1;
      continue;
    }
    const proof = [active + ':' + (literal >= 0 ? literal + 1 : sourceLine), 'frame:' + (end + 1)];
    const tag = (k, kind, w = proof) => flags.set(k + 1, [kind, w.join(';')]);
    // Bind the stack to the source identity; the recorded line number may
    // drift even if the declaration remains byte-identical.
    if (!Number.isInteger(anchor) || anchor <= 0) {
      first = end + 1;
      continue;
    }
    for (let k = first; k < end; k++) {
      if (snippets.has(k))
        tag(k, 'same-line-source-excerpt', [active + ':' + snippets.get(k), 'frame:' + (end + 1)]);
      else if (/^\s*at /.test(lines[k]) && lines[k].includes(suffix)) tag(k, 'recorded-test-stack');
      else if (
        /^(?:error: expect\(received\)\.(?:not\.)?\w+\(.*\)|(?:Expected|Received)(?: length)?: (?:-?\d+(?:\.\d+)?|null|undefined|true|false)|Received function did not throw|[-+] (?:Expected|Received)\s+[-+] \d+)\s*$/.test(
          lines[k],
        )
      )
        tag(k, 'runner-assertion-diagnostic');
      else if (/^Received value: (?:\[|\{)$/.test(lines[k])) {
        const close = lines[k].endsWith('[') ? ']' : '}';
        let last = k + 1;
        while (last < end && lines[last] !== close) last++;
        if (last >= end) continue;
        const blocked = operand(
          [lines[k].slice('Received value: '.length), ...lines.slice(k + 1, last + 1)].join('\n'),
        );
        if (!blocked) continue;
        for (let j = k; j <= last; j++)
          tag(j, blocked.has(j - k) ? 'diagnostic-with-text' : 'parsed-runner-operand');
        k = last;
      } else if (/^\s*\^\s*$/.test(lines[k]) && snippets.has(k - 1))
        tag(k, 'runner-assertion-caret');
    }
    if (literal >= 0) tag(end, 'recorded-failed-case');
    first = end + 1;
  }
  return flags;
}
function auditBlocks(lines) {
  const sums = blob(proofDir + 'SHA256SUMS')
    .toString()
    .split('\n');
  function check(path) {
    const name = path.slice(proofDir.length),
      bytes = blob(path);
    if (!sums.includes(digest(bytes) + '  ' + name)) {
      ok(
        ['puni-round2-review-mutation-audit.txt', 'puni-round2-mutant-retained-range.log'].includes(
          name,
        ),
        'unexpected hash drift',
      );
      const pinned = blob(path, '16d66bb243f9b97b0591535cfc994a94fcc0aef1');
      ok(sums.includes(digest(pinned) + '  ' + name), 'original capture hash differs');
      const stripRight = (text) =>
        text
          .split('\n')
          .map((t) => t.replace(/[ \t]+$/, ''))
          .join('\n')
          .replace(/\n+$/, '');
      strictEqual(
        stripRight(bytes.toString()),
        stripRight(pinned.toString()),
        'change beyond trailing whitespace',
      );
    }
    return bytes.toString();
  }
  const audit = check(proofDir + 'puni-round2-review-mutation-audit.txt');
  strictEqual(audit, lines.join('\n'));
  const rawFile = proofDir + 'puni-round2-review-mutation-audit.txt.raw.base64.txt';
  const raw = Buffer.from(check(rawFile).trim(), 'base64').toString();
  const names = [...audit.matchAll(/^([a-z][a-z0-9-]+)$/gm)].map((m) => m[1]);
  deepStrictEqual(
    [...raw.matchAll(/^([a-z][a-z0-9-]+)$/gm)].map((m) => m[1]),
    names,
  );
  strictEqual(names.length, 28);
  const labels = new Map(),
    positions = names.map((name) => lines.indexOf(name)),
    owner = 'libs/wbs/domain/contracts/solver/src/connected-boundaries.test.ts';
  for (const [index, name] of names.entries()) {
    const path = proofDir + 'puni-round2-mutant-' + name + '.log';
    const output = check(path);
    ok(
      output.split('\n').includes(owner + ':') && /^bun test v/.test(output),
      'missing reported test owner',
    );
    const failed = [...output.matchAll(/^\(fail\) (.+?) \[[\d.]+m?s\]$/gm)];
    strictEqual(failed.length, 1);
    const ownerLine = declaredCases(owner).get(failed[0][1]);
    ok(ownerLine >= 0, 'failed case absent from test file');
    const start = positions[index],
      finish = positions[index + 1] ?? lines.length;
    const cut = lines.findIndex((l, j) => j > start && j < finish && /^\s*0 pass$/.test(l));
    ok(cut > start);
    const head = lines
        .slice(start + 1, cut)
        .join('\n')
        .trimEnd(),
      tail = lines.slice(cut, finish).join('\n').trimEnd();
    const p = output.indexOf(head),
      q = output.indexOf(tail);
    ok(
      p >= 0 && q > p && p === output.lastIndexOf(head) && q === output.lastIndexOf(tail),
      'excerpt differs or repeats',
    );
    const report = output.slice(0, p).split('\n').length,
      summaryLine = output.slice(0, q).split('\n').length;
    labels.set(start + 1, [
      'named-mutation-case',
      owner + ':' + (ownerLine + 1) + ';' + path + ':' + report,
    ]);
    for (let k = start + 1; k < finish; k++) {
      const text = lines[k],
        n = k < cut ? report + k - start - 1 : summaryLine + k - cut;
      if (!text.trim()) continue;
      // Prose inside a returned string may carry a separate human-facing assertion.
      const prose =
        /["'][^"'\n]{1,160}\s[^"'\n]{1,160}["']/.test(text) ||
        /^\s*(?:message|notes?|description|prompt):/.test(text);
      labels.set(k + 1, [
        prose ? 'diagnostic-with-text' : 'matched-mutation-output',
        path + ':' + n + ';' + owner + ':' + (ownerLine + 1),
      ]);
    }
  }
  return labels;
}

const summary = {};
for (const id of selected) {
  const [, , path, , hash] = byId.get(id);
  const bytes = bodies.get(hash),
    text = bytes.toString(),
    lines = text.split('\n');
  let classify;
  if (path === ci + '0004.txt') {
    const safe = workflowLines(lines);
    classify = (a, b) => {
      const ok = safe.slice(a - 1, b).every(Boolean);
      return [
        ok ? 'parsed-workflow-input' : 'workflow-comment-or-diagnostic',
        ci + '0007.txt:23;' + ci + 'manifest.json:59',
        ok ? 'qualified' : 'partial',
      ];
    };
  } else if (path === refusalSnapshot) {
    const comparison = JSON.parse(blob(refusalDir + 'hook-proof-final-format-comparison.json'));
    strictEqual(digest(bytes), comparison.proofSha256);
    strictEqual(hash, comparison.proofGitBlob);
    strictEqual(digest(blob(refusalOwner, refusalEpoch)), comparison.finalSha256);
    const canonical = blob(refusalOwner, refusalEpoch).toString();
    const emit = (input) =>
      ts
        .createPrinter({ removeComments: true })
        .printFile(ts.createSourceFile('refusal.ts', input, ts.ScriptTarget.Latest, true));
    strictEqual(emit(text), emit(canonical), 'post-format type structure differs');
    const limits = sourceBoundaries(text, refusalOwner);
    classify = (a, b, l, h) => {
      const whole = !limits.some(([start, end]) => start < h && end > l);
      return [
        whole ? 'archived-type-source' : 'type-source-with-human-text',
        refusalDir +
          'hook-proof-final-format-comparison.json:2;' +
          refusalEpoch +
          ':' +
          refusalOwner,
        whole ? 'qualified' : 'partial',
      ];
    };
  } else if (path.startsWith(historical)) {
    const relative = path.slice(historical.length, -4),
      limits = sourceBoundaries(text, relative);
    classify = (a, b, l, h) => {
      const ok = !limits.some(([s, e]) => s < h && e > l);
      return [
        ok ? 'historical-compiler-input' : 'compiler-input-with-human-text',
        archive.sourceIdentity +
          ':' +
          relative +
          ';tools/tool-remote-scripts/src/fixtures/ordinary-historical-sources.ts:34',
        ok ? 'qualified' : 'partial',
      ];
    };
  } else {
    const flags = path === mutationAudit ? auditBlocks(lines) : transcript(lines);
    if (!flags.size) continue;
    classify = (a, b) => {
      const covered = [];
      for (let n = a; n <= b; n++) if (lines[n - 1].trim()) covered.push(flags.get(n));
      if (!covered.some(Boolean)) return;
      const whole = covered.every((v) => v && v[0] !== 'diagnostic-with-text');
      const readings = [...new Set(covered.filter(Boolean).map((v) => v[0]))];
      const owners = [...new Set(covered.filter(Boolean).map((v) => v[1]))];
      return [
        whole
          ? readings.length === 1
            ? readings[0]
            : 'source-bound-diagnostic'
          : 'mixed-diagnostic',
        owners.join('|'),
        whole ? 'qualified' : 'partial',
      ];
    };
  }
  for (const range of population.get(id)) {
    const found = classify(...range);
    if (!found) continue;
    const [kind, witness, grade] = found;
    results.push(
      [id, ...range, grade === 'qualified' ? 'X' : 'U', kind, witness, grade].join('\t'),
    );
    summary[kind] = (summary[kind] ?? 0) + 1;
  }
}
const published = join(dir, 'record-custody-claims.tsv.gz'),
  plain = results.join('\n') + '\n';
if (process.argv.includes('--write')) writeFileSync(published, gzipSync(plain));
else strictEqual(gunzipSync(readFileSync(published)).toString(), plain, 'custody ledger differs');
if (process.argv.includes('--fault-control')) {
  const scratch = mkdtempSync(join(tmpdir(), 'audited-ci-consumer-'));
  try {
    for (const p of [workflow, testPath]) mkdirSync(dirname(join(scratch, p)), { recursive: true });
    writeFileSync(join(scratch, testPath), testBytes);
    const exact = workflowBytes.toString(),
      bad = exact.replaceAll('24.20.0', '24.19.0');
    ok(bad !== exact);
    for (const [candidate, passes] of [
      [exact, 6],
      [bad, 5],
      [exact, 6],
    ]) {
      writeFileSync(join(scratch, workflow), candidate);
      const run = spawnSync(process.execPath, ['test', './' + testPath], {
        cwd: scratch,
        encoding: 'utf8',
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      });
      strictEqual(run.status, passes === 6 ? 0 : 1, run.stderr);
      ok(run.stderr.includes(passes + ' pass'));
      if (passes === 5)
        ok(
          run.stderr.includes(
            '(fail) both source matrix members provision the exact CI Node runtime',
          ),
        );
      process.stdout.write(
        passes + ' captured workflow tests passed, ' + (6 - passes) + ' failed\n',
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  ok(!operand('{trusted: call()}'), 'executable lookalike accepted as a captured object');
  deepStrictEqual([...operand('{notes: "change this policy"}')], [0]);
  throws(() => {
    const changed = Buffer.from(workflowBytes);
    changed[0] ^= 1;
    checkedCarrier('0004.txt', workflow, changed);
  });
}
process.stdout.write(JSON.stringify(summary) + '\n');
