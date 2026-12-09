import { getByRole, prettyDOM } from '@testing-library/dom';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';

import { visitBlobs } from './blob-lines.mjs';

const marker = 'Ignored nodes: comments, script, style';
const roles = 'Here are the accessible roles:';
const bar = '  ' + '-'.repeat(50);
const stack = /^\s*❯\s+\S/;
const endOfFailure = /^⎯+.*\[\d+\/\d+\]/;

/** prettyDOM indents each tag, attribute and child. Truncated dumps prove only complete prefix lines. */
function domEnd(lines, first, limit, shallow = false) {
  let at = first;
  let truncated = false;
  function element(indent) {
    const raw = lines[at] ?? '';
    if (!raw.startsWith(indent)) return false;
    const opening = /^<([\w:.-]+)(>| \/>|)$/.exec(raw.slice(indent.length));
    if (!opening) return false;
    at++;
    if (opening[2] === ' />') return true;
    if (opening[2] === '') {
      while (
        at < limit &&
        lines[at].startsWith(indent + '  ') &&
        /^[^\s<>="]+=".*"$/.test(lines[at].slice(indent.length + 2))
      )
        at++;
      if (at === limit) return truncated;
      if (lines[at] === indent + '/>') {
        at++;
        return true;
      }
      if (lines[at++] !== indent + '>') return false;
    }
    if (shallow) return false;
    while (at < limit) {
      if (lines[at] === indent + '</' + opening[1] + '>') {
        at++;
        return true;
      }
      if (!lines[at].startsWith(indent + '  ')) return false;
      const child = lines[at].slice(indent.length + 2);
      if (child.startsWith('<')) {
        if (!element(indent + '  ')) return false;
      } else at++;
    }
    return truncated;
  }
  if (!shallow && lines[limit - 1]?.endsWith('...')) {
    // A clipped prettified child or property is indented. Leave the incomplete line out of the receipt.
    if (!/^ +/.test(lines[limit - 1])) return;
    limit--;
    truncated = true;
  }
  if (!element(shallow ? '  ' : '')) return;
  if (shallow || at === limit) return at;
}

function roleEnd(lines, first, limit) {
  let at = first;
  if (lines[at++] !== roles || lines[at++] !== '') return;
  let count = 0;
  while (at < limit) {
    if (!/^ {2}[\w-]+:$/.test(lines[at++] ?? '') || lines[at++] !== '') return;
    do {
      if (!/^ {2}Name ".*":$/.test(lines[at++] ?? '')) return;
      if (/^ {2}Description ".*":$/.test(lines[at] ?? '')) at++;
      const end = domEnd(lines, at, limit, true);
      if (!end) return;
      at = end;
      if (lines[at++] !== '') return;
      count++;
    } while (lines[at] !== bar && at < limit);
    if (lines[at++] !== bar) return;
  }
  if (count && at === limit) return at;
}

/** Only complete renderer fields inside a Vitest failure block, ending at another DOM marker or stack frame. */
function windows(raw) {
  const lines = raw.map(stripVTControlCharacters);
  const areas = [];
  let failure = false;
  let roleStart;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^ FAIL\s+\S.*\.(?:test|spec)\.[cm]?[jt]sx?\s+>/.test(line)) {
      failure = true;
      roleStart = undefined;
    }
    if (endOfFailure.test(line) || stack.test(line)) {
      failure = false;
      roleStart = undefined;
    }
    if (!failure) continue;
    if (
      line === roles &&
      /^TestingLibraryElementError: Unable to find an accessible element with the role /.test(
        lines[index - 2] ?? '',
      ) &&
      lines[index - 1] === ''
    )
      roleStart = index;
    if (line !== marker) continue;
    let next = index + 1;
    while (
      next < lines.length &&
      lines[next] !== marker &&
      !stack.test(lines[next]) &&
      !endOfFailure.test(lines[next])
    )
      next++;
    if (next === lines.length || endOfFailure.test(lines[next])) {
      roleStart = undefined;
      continue;
    }
    let limit = next;
    while (limit > index + 1 && !lines[limit - 1].trim()) limit--;
    const end = domEnd(lines, index + 1, limit);
    if (end) {
      areas.push({ first: index + 1, last: end, kind: 'rendered-dom' });
      if (
        roleStart !== undefined &&
        lines[index - 1] === '' &&
        roleEnd(lines, roleStart, index - 1)
      ) {
        areas.push({ first: roleStart + 1, last: index - 1, kind: 'accessible-roles' });
      }
    }
    roleStart = undefined;
  }
  return areas;
}

function controls() {
  const page = new JSDOM('<body><button aria-label="Commit">Commit</button></body>');
  const body = page.window.document.body;
  const truncation = prettyDOM(body, 12, { highlight: false });
  let diagnostic;
  try {
    getByRole(body, 'button', { name: 'Not present' });
  } catch (error) {
    assert.equal(error.name, 'TestingLibraryElementError');
    diagnostic = String(error).split('\n');
  } finally {
    page.window.close();
  }
  assert.ok(diagnostic);
  const wrap = (lines) => [
    ' FAIL  example.test.tsx > exercises the renderer',
    ...lines,
    ' ❯ example.test.tsx:1:1',
  ];
  const expected = ['accessible-roles', 'rendered-dom'];
  assert.deepEqual(
    windows(wrap(diagnostic))
      .map((x) => x.kind)
      .sort(),
    expected,
  );
  assert.deepEqual(windows(diagnostic), []);
  assert.deepEqual(
    windows(wrap(diagnostic.map((l) => (l === '  Name "Commit":' ? 'unframed prose' : l)))).map(
      (x) => x.kind,
    ),
    ['rendered-dom'],
  );
  assert.deepEqual(
    windows(
      wrap(diagnostic.map((l) => (stripVTControlCharacters(l) === '</body>' ? '</wrong>' : l))),
    ),
    [],
  );
  assert.deepEqual(windows(wrap(diagnostic).slice(0, -1)), []);
  assert.ok(truncation.endsWith('...'));
  assert.deepEqual(windows(wrap([marker, '<body>', 'an unindented instruction...'])), []);
  assert.deepEqual(windows(wrap([marker, '<body>', '  <button>', '</article>', '  ...'])), []);
  const clipped = windows(wrap([marker, ...truncation.split('\n')]));
  assert.deepEqual(clipped, [{ first: 2, last: 3, kind: 'rendered-dom' }]);
}

function runnerProof() {
  const root = mkdtempSync(join(tmpdir(), 'dom-receipt-vitest-'));
  try {
    symlinkSync(join(import.meta.dir, '../../node_modules'), join(root, 'node_modules'), 'dir');
    writeFileSync(
      join(root, 'role.test.js'),
      `import { getByRole } from '@testing-library/dom';
import { test } from 'vitest';
test('renders a missing control', () => {
  document.body.innerHTML = '<button>Store receipt</button>';
  getByRole(document.body, 'button', {name: 'Missing control'});
});\n`,
    );
    const invocation = spawnSync(
      'node',
      [
        join(root, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--root',
        root,
        '--environment',
        'jsdom',
        '--reporter=verbose',
        '--maxWorkers=1',
        'role.test.js',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, CI: '1', FORCE_COLOR: '0', DEBUG_PRINT_LIMIT: '7000' },
      },
    );
    if (invocation.error) throw invocation.error;
    assert.equal(invocation.status, 1);
    const lines = (invocation.stdout + '\n' + invocation.stderr).split(/\r?\n/);
    const regions = windows(lines);
    assert.deepEqual(
      regions.map((frame) => frame.kind).sort(),
      ['accessible-roles', 'rendered-dom'],
      lines.join('\n').slice(-2200),
    );
    for (const frame of regions) {
      const snippet = lines
        .slice(frame.first - 1, frame.last)
        .map(stripVTControlCharacters)
        .join('\n');
      assert.ok(snippet.includes('Store receipt'));
      assert.ok(!snippet.includes('Test Files'));
    }
    console.log('Vitest emitted one role list and one DOM dump for the missing control.');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const folder = import.meta.dir;
function records(name) {
  const bytes = readFileSync(join(folder, name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
}
controls();
if (process.argv[2] === '--runner-proof' && process.argv.length === 3) {
  runnerProof();
  process.exit(0);
}
const files = records('files.tsv')
  .map((line) => line.split('\t'))
  .filter((r) => r[1] === 'baseline' && r[2].endsWith('.txt'));
const selected = new Map(files.map((r) => [r[0], r]));
const claims = new Map();
for (const line of records('claims.tsv.gz')) {
  const [id, first, last, start, end, initial] = line.split('\t');
  if (initial !== 'U' || !selected.has(id)) continue;
  if (!claims.has(id)) claims.set(id, []);
  claims.get(id).push({
    key: id + ':' + start + '-' + end,
    first: Number(first),
    last: Number(last),
    start: Number(start),
    end: Number(end),
  });
}
const byPath = new Map(files.map((r) => [r[2], r]));
const header = 'span\tpath\tlines\tdisposition\tbasis';
const output = [header];
let frames = 0;
visitBlobs(
  files.filter((r) => claims.has(r[0])),
  (path, lines) => {
    const relevant = windows(lines);
    frames += relevant.length;
    if (!relevant.length) return;
    const row = byPath.get(path);
    const parts = claims.get(row[0]);
    const blob = execFileSync('git', ['cat-file', 'blob', row[4]], {
      maxBuffer: 128 * 1024 * 1024,
    });
    const starts = [0];
    for (let i = 0; i < blob.length; i++) if (blob[i] === 10) starts.push(i + 1);
    starts.push(blob.length);
    for (const part of parts) {
      const frame = relevant.find((r) => part.first >= r.first && part.last <= r.last);
      if (frame) {
        assert.ok(
          part.start >= starts[part.first - 1] &&
            part.end <= starts[part.last] &&
            part.start < part.end,
          part.key,
        );
        output.push(
          [
            part.key,
            path,
            part.first + '-' + part.last,
            'ancillary',
            frame.kind + ' ' + frame.first + '-' + frame.last,
          ].join('\t'),
        );
      }
    }
  },
);
const name = 'dom-receipt-claims.tsv.gz';
const encoded = output.join('\n') + '\n';
if (process.argv.length === 3 && process.argv[2] === '--write')
  writeFileSync(join(folder, name), gzipSync(encoded, { level: 9 }));
else if (process.argv.length === 2)
  assert.equal(gunzipSync(readFileSync(join(folder, name))).toString(), encoded);
else throw Error('Usage: dom-receipt-verify.mjs [--write|--runner-proof]');
console.log(JSON.stringify({ files: files.length, frames, claims: output.length - 1 }));
