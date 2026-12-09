import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const audit = import.meta.dir;
const mode = process.argv[2];
assert.ok(['--write', '--verify'].includes(mode));
const read = (file) => readFileSync(join(audit, file));
const table = (bytes) =>
  bytes
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
const files = table(read('files.tsv')).filter((row) => row[1] === 'baseline');
const byPath = new Map(files.map((row) => [row[2], row]));
const docs = files.filter((row) => row[6] === 'evidence-document');
const docIds = new Set(docs.map((row) => row[0]));
const claims = new Map();
for (const [id, first, last, a, b, initial] of table(gunzipSync(read('claims.tsv.gz')))) {
  if (initial !== 'U' || !docIds.has(id)) continue;
  if (!claims.has(id)) claims.set(id, []);
  claims.get(id).push([id, first, last, a, b]);
}
const tree = new Map(
  execFileSync('git', ['ls-tree', '-rz', '-t', base], { maxBuffer: 16e6 })
    .toString()
    .trimEnd()
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t');
      return [line.slice(tab + 1), line.slice(0, tab).split(' ')[2]];
    }),
);
function gitBlobs(rows, visit) {
  for (let pos = 0; pos < rows.length; pos += 96) {
    const chunk = rows.slice(pos, pos + 96);
    const stream = execFileSync('git', ['cat-file', '--batch'], {
      input: chunk.map((row) => row[4]).join('\n') + '\n',
      maxBuffer: 64e6,
    });
    let offset = 0;
    for (const row of chunk) {
      assert.equal(row[4], tree.get(row[2]));
      const nl = stream.indexOf(10, offset),
        end = nl + 1 + Number(row[5]);
      assert.equal(stream.subarray(offset, nl).toString(), row[4] + ' blob ' + row[5]);
      visit(row, stream.subarray(nl + 1, end));
      offset = end + 1;
    }
  }
}
const commits = execFileSync('git', ['rev-list', base], { encoding: 'utf8' }).trim().split('\n');
const commitIds = new Map();
for (const sha of commits) {
  for (let n = 7; n <= 40; n++) {
    const abbreviation = sha.slice(0, n);
    commitIds.set(abbreviation, commitIds.has(abbreviation) ? null : sha);
  }
}
const raw = new Map();
const change = (path) => path.match(/^openspec\/changes\/(?!archive\/)[^/]+\//)?.[0];
const runner =
  /^(?:\d+ (?:pass|fail|skip|filtered out|expect\(\) calls)|Ran \d+ tests? across \d+ files?\.(?: \[[\d.]+(?:m?s)\])?|bun test v[\w.+-]+(?: \([a-f0-9]+\))?|Test Files\s+\d+ (?:passed|failed)[\s\S]{0,110}|Tests\s+\d+ (?:passed|failed)[\s\S]{0,110}|NX\s+Successfully ran targets? [\w.,: -]+|Change '[\w-]+' is valid|All matched files use Prettier code style!|(?:Run duration|Cache):\s+(?:[\d.]+s|Skipped \(--skip-nx-cache\))|(?:\(pass\)|\(fail\)|✓|✗) .+ \[[\d.]+m?s\])$/;
gitBlobs(
  files.filter((row) => change(row[2]) && /\.log(?:\.txt)?$/.test(row[2])),
  (row, bytes) => {
    const prefix = change(row[2]);
    for (const [n, text] of bytes.toString().split('\n').entries()) {
      const line = stripVTControlCharacters(text).trim();
      if (line.length < 12 || !runner.test(line)) continue;
      const key = prefix + line;
      if (!raw.has(key)) raw.set(key, row[0] + ':' + (n + 1));
    }
  },
);
const footers = [
  ['task-2-browser', ['task-2-browser-review'], 'durable-artifacts'],
  [
    'task-6-fast',
    ['task-6-fast-review', 'task-6-fast-round1', 'task-6-fast-round1-review'],
    'durable-artifacts',
  ],
  [
    'task-7-stage-identity',
    ['task-7-stage-identity-review', 'task-7-stage-identity-wording'],
    'retained-evidence',
  ],
];
const edits = new Map();
for (const [owner, peers, anchor] of footers) {
  const folder = 'openspec/changes/cross-project-dependencies/evidence/';
  const canonical = byPath.get(folder + owner + '.md');
  const source = execFileSync('git', ['cat-file', 'blob', canonical[4]]).toString();
  assert.equal(readFileSync(canonical[2], 'utf8'), source);
  const footer = source.trimEnd().split('\n').at(-1);
  assert.ok(
    source
      .toLowerCase()
      .includes('## ' + anchor.replaceAll('-', ' ') + '\n\n' + footer.toLowerCase()),
  );
  for (const peer of peers) edits.set(folder + peer + '.md', { canonical, footer, anchor });
}
const records = [
  ['file_id', 'start_line', 'end_line', 'start_byte', 'end_byte', 'class', 'status', 'witness'],
];
const statusCounts = new Map(),
  commandRows = new Map();
const dirs = new Set([...tree.keys()].filter((p) => !byPath.has(p)));
function locate(name, doc) {
  if (
    !name ||
    name.startsWith('/') ||
    name.includes('#') ||
    name.includes(':') ||
    name.includes('\\')
  )
    return;
  const candidates = [
    ...new Set(
      [normalize(join(dirname(doc), name)), normalize(name)].map((p) => p.replace(/\/$/, '')),
    ),
  ].filter((p) => tree.has(p));
  return candidates.length === 1 ? candidates[0] : undefined;
}
const taskFiles = new Map();
function taskLine(doc, number) {
  const path = change(doc) + 'tasks.md',
    row = byPath.get(path);
  if (!row) return;
  if (!taskFiles.has(path)) {
    const numbers = new Map();
    execFileSync('git', ['cat-file', 'blob', row[4]])
      .toString()
      .split('\n')
      .forEach((line, n) => {
        const match = line.match(/^\s*- \[([xX ])\]\s+(\d+(?:\.\d+)+)\b/);
        if (match)
          numbers.set(
            match[2],
            numbers.has(match[2])
              ? null
              : [row[0], n + 1, match[1] === ' ' ? 'open' : 'checked'].join(':'),
          );
      });
    taskFiles.set(path, numbers);
  }
  return taskFiles.get(path).get(number);
}
const future =
  /\b(?:example|expected|hypothetical|acceptance criteria|planned|proposed|to run|must|should|would|will|placeholder|paste|next steps|runbook|unless|if)\b/i;
const namedPath =
  /^(?:\.\.?\/|\/)?(?:[\w.@+-]+\/)*[\w@+-][\w.@+-]*\.(?:md|json|jsonl|log|txt|ts|mjs|patch|diff|csv|tsv|yml|yaml|gz|png)\/?$/;
const localPath =
  /^(?:\/tmp\/|\/private\/tmp\/|\$TMPDIR\/|\.worktrees\/|\/home\/[\w.-]+\/)[\w./@+-]+$/;
function references(value, doc) {
  const paths = [];
  let rest = value;
  while (rest) {
    const m = rest.match(/^(?:\[([^\]]+)\]\(([^()\s]+)\)|`([^`]+)`|([^\s,;|]+))/);
    if (!m) return;
    const name = m[2] ?? m[3] ?? m[4];
    if (!name) return;
    if (
      m[2] &&
      !/^(?:[\w./@+-]+|(?:(?:final|live|aggregate|repeated|focused|raw|output|report|run|result|capture|evidence|receipt|log|source|full|historical|installed|fault|local|red|green|test|validation|commit|artifact|proof|files|suite|verification|failed|successful)[ -]*)+)$/i.test(
        m[1].replaceAll('`', ''),
      )
    )
      return;
    const p = locate(name, doc);
    if (p && (namedPath.test(name) || dirs.has(p)))
      paths.push(byPath.get(p)?.[0] ?? 'tree@' + tree.get(p));
    else if (localPath.test(name) || namedPath.test(name)) paths.push('reported:' + name);
    else return;
    rest = rest.slice(m[0].length);
    if (rest) {
      const separator = rest.match(/^(?:,? and |, |; )/);
      if (!separator) return;
      rest = rest.slice(separator[0].length);
    }
  }
  if (!paths.length) return;
  return [
    paths.some((p) => p.startsWith('reported:'))
      ? 'reported-artifact-location'
      : 'located-artifact-reference',
    paths.join(';'),
  ];
}
let saved = 0;
gitBlobs(docs, (doc, bytes) => {
  const [id, , path] = doc,
    entries = claims.get(id) ?? [],
    lines = bytes.toString().split('\n');
  const contexts = [],
    headings = [];
  let inside = false,
    columns = [];
  for (const line of lines) {
    const fence = /^\s*```/.test(line);
    const h = !inside && line.match(/^(#{1,6})\s+(.+)/);
    if (h) {
      headings.length = h[1].length;
      headings[h[1].length - 1] = h[2];
    }
    if (!inside && line.trimStart().startsWith('|')) {
      if (/^\s*\|\s*:?-+/.test(line))
        columns = (lines[contexts.length - 1] ?? '')
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((x) => x.trim().toLowerCase());
    } else columns = [];
    contexts.push({
      inFence: inside,
      prospective: headings.some((heading) => future.test(heading)),
      columns,
    });
    if (fence) inside = !inside;
  }
  let footerStart = Infinity;
  const edit = edits.get(path);
  if (edit) {
    const end = bytes.length - 1;
    footerStart = end - Buffer.byteLength(edit.footer);
    assert.equal(bytes.subarray(footerStart).toString(), edit.footer + '\n');
    const to =
      '[Retained files and capture conventions](' +
      basename(edit.canonical[2]) +
      '#' +
      edit.anchor +
      ')\n';
    assert.equal(readFileSync(path, 'utf8'), bytes.subarray(0, footerStart).toString() + to);
    saved += bytes.length - Buffer.byteLength(readFileSync(path, 'utf8'));
  }
  for (const claim of entries) {
    const [, first, last, a, b] = claim;
    const literal = bytes.subarray(+a, +b).toString().trim();
    const text = literal
      .replace(/\s+/g, ' ')
      .replace(/^\s*(?:[-*>] )/, '')
      .replaceAll('**', '')
      .trim();
    const clean = text.replace(/[.;]$/, '');
    const context = contexts[+first - 1];
    const row = lines[+first - 1],
      complete = +first === +last && row.trim() === literal;
    const at = id + ':' + first;
    let found;
    if (+a >= footerStart)
      found = ['shared-packet-provenance', edit.canonical[0] + ':' + edit.anchor];
    // A machine identity attests the named commit exists in this frozen ancestry, never the accompanying run.
    const rev = clean.match(
      /^(?:(?:source|base|head|candidate|integration|original)(?: commit| revision| SHA)?|commit|revision)(?:\s*:\s*|\s+)`?([a-f0-9]{7,40})`?$/i,
    );
    if (!found && rev && commitIds.get(rev[1]))
      found = ['ancestor-commit-citation', commitIds.get(rev[1])];
    if (!found && !context.prospective && !future.test(row)) {
      const metadata = clean.match(
        /^(?:logs?|outputs?|receipts?|evidence(?: directory)?|artifacts?|patch(?:es)?|full output)\s*:\s*(.+)$/i,
      );
      if (metadata) found = references(metadata[1], path);
      const bare = clean
        .replace(/\s*\|$/, '')
        .trim()
        .replace(/[.;]$/, '');
      if (
        !found &&
        /^(?:`(?:[^`]+\.(?:log|log\.txt|patch|diff))`|\[[^\]]+\]\([^()]+\)|(?:\/tmp|\/private\/tmp)\/[^\s]+\.log)(?:[,; ]|$)/.test(
          bare,
        )
      )
        found = references(bare, path);
      const located = bare.match(/^(?:logs?|artifacts?|receipts?|evidence|patch):?\s*(.+)$/i);
      if (!found && located) found = references(located[1], path);
      const label = clean.match(
        /^the (?:verbatim |raw |full |complete )?(?:receipt|log|output|report|transcript|evidence) (?:remains|is retained|is recorded|is stored|is saved|is available) (?:at|in) (.+)$/i,
      );
      if (!found && label) found = references(label[1], path);
      const dir = clean.match(
        /^(?:isolated (?:worktree|clone|checkout)|worktree|checkout)\s*:\s*`?([\w./@+-]+)`?$/i,
      );
      if (!found && dir && localPath.test(dir[1])) found = ['reported-worktree-location', at];
      const branch = clean.match(/^branch:\s*`([\w.-]+(?:\/[\w.-]+)+)`$/i);
      if (!found && branch) found = ['reported-branch-name', at];
      const date = clean.match(/^date:\s*(\d{4}-\d\d-\d\d)$/i);
      if (!found && date && new Date(date[1]).toISOString().startsWith(date[1]))
        found = ['reported-calendar-date', at];
      const task = clean.match(
        /^(?:parent )?task (\d+(?:\.\d+)+) (?:is|remains|was) (open|unchecked|complete|completed|checked)$/i,
      );
      if (!found && task) {
        const target = taskLine(path, task[1]);
        if (target) found = ['reported-task-state', target];
      }
      const whole = row.trim();
      const pure = literal
        .replace(/^(?:Output|Observed):\s*/i, '')
        .replace(/^`([^`]+)`[.;]?$/, '$1');
      const origin =
        raw.get(change(path) + pure) ??
        (context.inFence && runner.test(whole) && +first === +last
          ? raw.get(change(path) + whole)
          : undefined);
      if (!found && origin && (runner.test(pure) || context.inFence) && !future.test(row))
        found = ['same-change-runner-line', origin];
      // Require a bounded numeric grammar for the whole claim and an observed-result label, or a whole transcript line.
      const counts = clean
        .replace(/^(?:result|observed|output|green|red|tests|baseline|focused suite):\s*/i, '')
        .replaceAll('`', '');
      if (
        !found &&
        (counts !== clean.replaceAll('`', '') || (context.inFence && complete)) &&
        /^\d[\d,]* (?:pass(?:ed)?|fail(?:ed)?)(?:(?:,\s*| \/ | and )\d[\d,]* (?:pass(?:ed)?|fail(?:ed)?|skipped|todo|assertions?|expectations?|expect\(\) calls)){1,4}(?: in [\d.]+\s*(?:ms|s|seconds))?$/i.test(
          counts,
        )
      )
        found = ['reported-test-counts', at];
      if (
        !found &&
        /^(?:`git diff --check`|changed-file Prettier and `git diff --check`)\s*:?\s*(?:passed|exited\s*0|exit\s*0)$/i.test(
          clean,
        )
      )
        found = ['reported-static-check-outcome', at];
      // A complete, pure Bun test invocation identifies entrypoints only. Options, shell expansion, and cwd guesses are refused.
      const measuredPart =
        /^(?:exit(?:ed)?(?: code)?\s*[:=]?\s*\d+|(?:0|[1-9]\d*)(?:,\d{3})*(?:\.\d+)?\s*(?:pass(?:ed)?|fail(?:ed)?|skipp?ed|filtered out|todo|assertions?|expectations?|expect\(\) calls|tests?|files?|ms|s|seconds?)|passed|green|clean|all matched files use prettier code style!|successfully ran target [\w:-]+ for project [\w-]+)$/i;
      function measuredOutcome(s) {
        const atoms = s
          .replace(/[`"']/g, '')
          .replace(/\.$/, '')
          .split(/\s*(?:, (?=\D|\d+(?:[^0-9,]|$))|\s+\/\s+|\s+and\s+|\s+across\s+|\s+in\s+)\s*/);
        return atoms.length > 0 && atoms.every((x) => measuredPart.test(x));
      }
      const shell =
        /^(?:(?:[A-Z_]+=[\w./-]+|env|-u|CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|NO_COLOR) )*(?:bun(?:x)?|git|nx|openspec) [\w./:@=*+{} ,%=-]+$/;
      const cmdResult = clean.match(
        /^(?:(?:baseline|red|green|restored|focused suite|baseline boot|final restored tree): )?`([^`]+)`(?: \(([\w./@-]+)\))?\s*(?::|→|—| exited | passed, )\s*(.+)$/,
      );
      if (!found && cmdResult && shell.test(cmdResult[1]) && measuredOutcome(cmdResult[3]))
        found = ['reported-command-result', at];
      if (
        !found &&
        complete &&
        context.columns.length &&
        literal.startsWith('|') &&
        literal.endsWith('|')
      ) {
        const cells = literal
          .trim()
          .slice(1, -1)
          .split('|')
          .map((x) => x.trim());
        const labels = context.columns;
        const cmd = labels.findIndex((x) => /^(?:command|command run|command \(.*\))$/.test(x));
        const out = labels.findIndex((x) =>
          /^(?:result|actual|observed|observation|output|decisive output|fresh observation)$/.test(
            x,
          ),
        );
        const exit = labels.findIndex((x) => /^(?:exit|exit code|status)$/.test(x));
        if (
          cells.length === labels.length &&
          cmd >= 0 &&
          out >= 0 &&
          cells.length === (exit < 0 ? 2 : 3) &&
          (exit < 0 || /^\d+$/.test(cells[exit])) &&
          measuredOutcome(cells[out])
        ) {
          const c = cells[cmd].match(/^`([^`]+)`(?: \([\w./@-]+\))?$/);
          if (c && shell.test(c[1])) found = ['reported-command-result', at];
        }
      }
      if (
        !found &&
        /^(?:the |a |an )?(?:(?:full|canonical|exact-sha|host|hosted|local|remote|production|h2puni|h4claw|browser|integration|project|nx|playwright|chromium|e2e|gate|ci|build|lint|typecheck|tests?|suites?|deployment|release|static|checks?|targets?|application|runtime|unit|format|secrets|migration|validation|on|and|or|,|\/|[- ])+|`(?:bun run e2e|bin\/h2puni-gate\.sh)`) (?:was|were|has|have) not (?:been )?(?:run|rerun|executed)(?: (?:here|locally|on (?:h2puni|h4claw|h1claw|this host)|for this (?:slice|change|candidate)))?$/i.test(
          clean,
        )
      )
        found = ['reported-unrun-check', at];
      const command = clean.replace(/^(?:command|ran):\s*/i, '').replace(/^`([^`]+)`$/, '$1');
      const plainTest = /^[\w./-]+\.(?:test|spec)\.[cm]?[tj]sx?$/;
      const test = command.match(/^(?:\$ )?bun test ([\w./ =-]+)$/);
      const destinations = [];
      if (!found && test && (complete || context.inFence || /^command:/i.test(clean))) {
        const args = test[1].split(/ +/);
        let valid = true;
        for (let i = 0; i < args.length; i++) {
          const arg = args[i];
          if (arg === '--no-env-file' || /^--timeout=\d+$/.test(arg)) continue;
          if (arg === '--preload') {
            const preload = locate(args[++i], path);
            if (!byPath.has(preload)) valid = false;
            continue;
          }
          if (arg === '--timeout' && /^\d+$/.test(args[i + 1])) {
            i++;
            continue;
          }
          const owner = locate(arg, path);
          if (!plainTest.test(arg) || byPath.get(owner)?.[3] !== '100644') {
            valid = false;
            break;
          }
          destinations.push(byPath.get(owner)[0]);
        }
        if (valid && destinations.length)
          found = ['test-entrypoint-citation', destinations.join(';')];
      }
      if (!found && plainTest.test(command) && byPath.get(locate(command, path))?.[3] === '100644')
        found = ['test-entrypoint-citation', byPath.get(locate(command, path))[0]];
    }
    if (found) {
      const record = [...claim, 'X', ...found];
      records.push(record);
      if (found[0] === 'reported-command-result' && complete) {
        const peers = commandRows.get(literal) ?? [];
        peers.push(record);
        commandRows.set(literal, peers);
      }
      statusCounts.set(found[0], (statusCounts.get(found[0]) ?? 0) + 1);
    }
  }
});
let duplicateLines = 0;
for (const peers of commandRows.values()) {
  if (peers.length < 2) continue;
  for (const record of peers) {
    const peer =
      peers.find((candidate) => candidate[0] !== record[0]) ??
      peers.find((candidate) => candidate !== record);
    record[7] += ';identical=' + peer[0] + ':' + peer[1];
    duplicateLines++;
  }
}
const output = records.map((row) => row.join('\t')).join('\n') + '\n';
const ledger = join(audit, 'evidence-breadth-claims.tsv.gz');
if (mode === '--write') writeFileSync(ledger, gzipSync(output));
else
  assert.ok(
    gunzipSync(readFileSync(process.argv[3] ?? ledger)).equals(Buffer.from(output)),
    'evidence breadth ledger differs from pinned witnesses',
  );
console.log({
  documents: docs.length,
  claims: records.length - 1,
  documentsWithMatches: new Set(records.slice(1).map((r) => r[0])).size,
  footerBytesSaved: saved,
  duplicateLines,
  status: Object.fromEntries(statusCounts),
});
