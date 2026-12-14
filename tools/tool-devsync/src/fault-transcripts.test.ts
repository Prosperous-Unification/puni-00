import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { type } from 'arktype';
import { expect, test } from 'bun:test';
import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString as headingText } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';
import { visit } from 'unist-util-visit';

import { historicalCommandRuns } from './historical-command-runs';
import { historicalFaultTables } from './historical-fault-tables';
import {
  journalCommandBlocks,
  journalExcerpts,
  journalLinks,
  journalPath,
  revision as parityRevision,
} from './parity-journal';
import {
  journalRevision,
  recordedJournalCommands,
  shellCommandBlocks,
} from './read-journal-command';

const root = join(import.meta.dir, '../../..');
const readCommand = 'tools/tool-devsync/src/read-journal-command.ts';

test('declares every tracked compressed instruction audit receipt in the full wiki policy', () => {
  const policy = type({
    classificationPolicy: {
      binaryDeclarations: type({ path: 'string', format: 'string' }).array(),
    },
  }).assert(JSON.parse(readFileSync(join(root, 'docs/wiki-policy/policy.json'), 'utf8')));
  const declared = new Set(
    policy.classificationPolicy.binaryDeclarations
      .filter(({ format }) => format === 'application/gzip')
      .map(({ path }) => path),
  );
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'experiments/instruction-audit'], {
    cwd: root,
    encoding: 'utf8',
  }).split('\0');
  const archives = tracked.filter((path) => path.endsWith('.gz'));
  expect(archives.length).toBeGreaterThan(0);
  expect(archives.filter((path) => !declared.has(path))).toEqual([]);
});

test('Dash host job links preserve the complete recorded command tables', async () => {
  const { gfmTableFromMarkdown } = await import('mdast-util-gfm-table');
  const { gfmTable } = await import('micromark-extension-gfm-table');
  const revision = '5d9e9318bdeee65f92edbe0896f8e51fe45959b6';
  const change = 'dash-host-jobs';
  const path = `openspec/changes/${change}/verify.md`;
  const prefix = 'Recorded Dash command results';
  const [header, ...rows] = readFileSync(
    join(root, 'tools/tool-devsync/fixtures/dash-host-job-command-tables.tsv'),
    'utf8',
  )
    .trimEnd()
    .split('\n');
  expect(header).toBe('start_line\tend_line\trows\tsha256');
  expect(rows).toHaveLength(12);

  const source = execFileSync(
    'git',
    ['--no-replace-objects', 'cat-file', 'blob', `${revision}:${path}`],
    { cwd: root, encoding: 'utf8' },
  );
  const document = fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
  const sections = reportSections(document);
  const lines = source.split('\n');
  let previousEnd = 0;
  const expected = rows.map((row) => {
    const fields = row.split('\t');
    expect(fields).toHaveLength(4);
    const [start, end, count, digest] = fields;
    for (const decimal of [start, end, count]) expect(decimal).toMatch(/^[1-9]\d*$/);
    const first = Number(start);
    const last = Number(end);
    expect(first).toBeGreaterThan(previousEnd);
    const table = document.children.find(
      (block) => block.type === 'table' && block.position?.start.line === first,
    );
    if (table?.type !== 'table') throw new Error(`Missing original Dash table at line ${start}`);
    expect(table.position?.end.line).toBe(last);
    expect(table.children[0].children.map((cell) => headingText(cell))).toEqual([
      'Command',
      'Result',
    ]);
    expect(table.children).toHaveLength(Number(count) + 1);
    previousEnd = last;
    expect(
      createHash('sha256')
        .update(lines.slice(first - 1, last).join('\n'))
        .digest('hex'),
    ).toBe(digest);
    return {
      section: sections.get(first),
      label: `${prefix} (${count})`,
      url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${start}-L${end}`,
    };
  });
  checkReceiptLinks(path, change, prefix, expected);
});

test('journal command reader emits only the exact original shell fence', () => {
  const change = 'cross-project-dependencies';
  const path = `openspec/changes/${change}/verify.md`;
  const baseline = execFileSync(
    'git',
    ['show', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + path],
    {
      cwd: root,
      encoding: 'utf8',
    },
  );
  const expected = baseline.split('\n').slice(205, 209).join('\n') + '\n';
  const read = spawnSync(process.execPath, [readCommand, change, '206:209'], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(read.status, read.stderr).toBe(0);
  expect(read.stderr).toBe('');
  expect(read.stdout).toBe(expected);
});

test('journal command reader refuses partial ranges and unknown journals', () => {
  for (const [change, range, reason] of [
    ['cross-project-dependencies', '206:208', 'No complete recorded shell block'],
    ['cross-project-dependencies', '206:210', 'No complete recorded shell block'],
    ['cross-project-dependencies', '209:206', 'No complete recorded shell block'],
    ['cross-project-dependencies', '206:209x', 'Expected CHANGE FIRST:LAST'],
    ['../test-axes', '1425:1456', 'Unknown command journal'],
  ]) {
    const read = spawnSync(process.execPath, [readCommand, change, range], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(read.status).toBe(1);
    expect(read.stdout).toBe('');
    expect(read.stderr).toContain(reason);
  }
});

test('journal command reader skips nested and unterminated shell blocks', () => {
  const body = 'printf recorded';
  const exact = '~~~sh\n' + body + '\n~~~~';
  const source = exact + '\n\n> ```sh\n> ' + body + '\n> ```\n\n```sh\n' + body + '\n';
  expect(shellCommandBlocks(source, 1).map(({ body }) => body)).toEqual([exact]);
});
const persistence = type({
  fault: 'string',
  exit: '1',
  failed: 'string[]',
  test: 'string',
  output_file: 'string',
}).array();
const projection = type({ fault: 'string', exitCode: '1', failures: 'string[]' }).array();

const packets = [
  {
    change: 'add-step-node-blocking',
    relative: 'evidence/persistence/receipts.json',
    count: 48,
    read: (packet: unknown) => {
      const rows = persistence.assert(packet);
      // Proof: swapping two case names or moving a follow-up into the original 46 fails these checks.
      expect(rows.slice(46).map(({ fault, output_file }) => [fault, output_file])).toEqual([
        ['recovery file exclusive create', 'recovery-file-exclusive.txt'],
        ['unreadable database fixture made readable', 'unreadable-database-independent.txt'],
      ]);
      for (const row of rows.slice(0, 46)) {
        expect(row.output_file).toBe(row.fault.toLowerCase().replaceAll(' ', '-') + '.txt');
      }
      return rows.map((row) => ({
        fault: row.fault,
        failures: row.failed,
        suite: row.test.replace(/^\.\//, ''),
        transcript: row.output_file,
      }));
    },
  },
  {
    change: 'cross-project-dependencies',
    relative: 'evidence/task-8-comparison-projection/mutations.json',
    count: 9,
    read: (packet: unknown) =>
      projection.assert(packet).map((row) => ({
        fault: row.fault,
        failures: row.failures,
        suite: 'libs/wbs/application/core/src/module/saved-plans/saved-plan-comparison.test.ts',
        transcript: row.fault + '.log.txt',
      })),
  },
];

for (const packet of packets) {
  test(`${packet.change} fault receipts match the archived Bun output`, () => {
    const paths = [packet.change, `archive/*-${packet.change}`].flatMap((folder) => [
      ...new Bun.Glob(`openspec/changes/${folder}/${packet.relative}`).scanSync({ cwd: root }),
    ]);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const absolute = join(root, path);
      const rows = packet.read(JSON.parse(readFileSync(absolute, 'utf8')));
      expect(rows).toHaveLength(packet.count);
      expect(new Set(rows.map((row) => row.fault)).size).toBe(packet.count);
      expect(new Set(rows.map((row) => row.transcript)).size).toBe(packet.count);
      // Proof: a substituted failure, suite or failure total made the corresponding packet test fail.
      for (const row of rows) {
        expect(basename(row.transcript)).toBe(row.transcript);
        const lines = readFileSync(join(dirname(absolute), row.transcript), 'utf8').split(/\r?\n/);
        expect(lines[0]).toMatch(/^bun test v\d/);
        expect(lines.filter((line) => /^\S.*\.(?:test|spec)\.[cm]?[jt]sx?:$/.test(line))).toEqual([
          row.suite + ':',
        ]);
        expect(row.failures.length).toBeGreaterThan(0);
        expect(
          lines.filter((line) => line.startsWith('(fail) ')),
          row.fault,
        ).toEqual(row.failures);
        expect(
          lines.filter((line) => /^\s*\d+ fail$/.test(line)).map((line) => line.trim()),
        ).toEqual([String(row.failures.length) + ' fail']);
        expect(
          lines.filter((line) => /^Ran \d+ tests? across \d+ files?\./.test(line)),
        ).toHaveLength(1);
      }
    }
  });
}

const [revision, ...reportRanges] = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-fault-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n');

const faultMatrices = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-fault-matrices.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .filter(Boolean);
const faultsByChange = new Map<string, { starts: number[]; retained: number[] }>();
for (const record of [...reportRanges, ...faultMatrices]) {
  const [change, firstLines, inline = ''] = record.split('\t');
  const ranges = faultsByChange.get(change) ?? { starts: [], retained: [] };
  ranges.starts.push(...firstLines.split(',').map(Number));
  ranges.retained.push(...inline.split(',').filter(Boolean).map(Number));
  faultsByChange.set(change, ranges);
}
const faultReports = [...faultsByChange].map(([change, { starts, retained }]) => ({
  change,
  starts: starts.sort((left, right) => left - right),
  retained,
}));

interface ReportSection {
  headings: string[];
  occurrence: number;
}

function reportSections(document: Root) {
  const parents: { depth: number; title: string }[] = [];
  const occurrences = new Map<string, number>();
  let section: ReportSection = { headings: [], occurrence: 0 };
  const sections = new Map<number, typeof section>();
  for (const node of document.children) {
    if (node.type === 'heading') {
      while (parents.length && parents[parents.length - 1].depth >= node.depth) parents.pop();
      parents.push({ depth: node.depth, title: headingText(node) });
      const headings = parents.map(({ title }) => title);
      const key = JSON.stringify(headings);
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      section = { headings, occurrence };
    }
    if (!node.position) throw new Error('Missing report block position');
    for (let line = node.position.start.line; line <= node.position.end.line; line++) {
      sections.set(line, section);
    }
  }
  return sections;
}

const commandTables = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-command-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));

const completedCommandPrefix = 'Completed command results';
const [completedCommandHeader, ...completedCommandRows] = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/completed-command-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n');
const completedCommandTables = completedCommandRows.map((line) => line.split('\t'));
const completedCommandPaths = [...new Set(completedCommandTables.map((row) => row[1]))];

const commandRuns = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-command-runs.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));

const [verificationTableHeader, ...verificationTableRanges] = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-verification-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n');
const verificationTables = new Map<string, string[][]>();
for (const line of verificationTableRanges) {
  const range = line.split('\t');
  const [change] = range;
  const ranges = verificationTables.get(change);
  if (ranges) ranges.push(range);
  else verificationTables.set(change, [range]);
}

function reportPaths(path: string, change: string) {
  const reports = [
    ...new Bun.Glob(path).scanSync({ cwd: root }),
    ...new Bun.Glob(`openspec/changes/archive/????-??-??-${change}/verify.md`).scanSync({
      cwd: root,
    }),
  ];
  expect(reports.length).toBeGreaterThan(0);
  return reports;
}

const savedBlockageReceipt = type({ fault: 'string', test: 'string', exit: '1' }).array();
const savedParallelReceipt = type({
  fault: 'string',
  path: 'string',
  test: 'string',
  exitCode: '1',
  transcript: 'string',
}).array();
const parallelReceipt = type({
  fault: 'string',
  path: 'string',
  test: 'string',
  pattern: 'string',
  exit: '1',
  observed: 'true',
}).array();

for (const packet of [
  {
    change: 'add-step-node-blocking',
    directory: 'evidence/saved-plan',
    checksum: 'c76a404d417136ac296817bda00b11c65ecf49e57da119d09b9fcbb26407c0d1',
    parse: (json: unknown) =>
      savedBlockageReceipt.assert(json).map(({ fault, test }) => ({
        fault,
        test,
        transcript: fault + '.txt',
        suite: undefined,
        guarded: false,
      })),
  },
  {
    change: 'set-step-node-parallelism',
    directory: 'evidence/saved-plan-2026-10-17',
    checksum: '78c185066397e3a5fd8b65157673a82e5bea41d4785e493625ddff9356e62d27',
    parse: (json: unknown) =>
      savedParallelReceipt.assert(json).map(({ fault, test, transcript }) => ({
        fault,
        test,
        transcript,
        suite: undefined,
        guarded: true,
      })),
  },
  {
    change: 'set-step-node-parallelism',
    directory: 'evidence',
    checksum: 'e4193c63a29142000fa2955ae762ed83a2316f45038a9b6d853a5d4640b84e66',
    parse: (json: unknown) =>
      parallelReceipt.assert(json).map(({ fault, pattern, test }) => ({
        fault,
        test: pattern,
        transcript: fault + '.txt',
        suite: test,
        guarded: false,
      })),
  },
]) {
  test(`${packet.change}/${packet.directory} archived faults have a named failing case`, () => {
    const report = `openspec/changes/${packet.change}/verify.md`;
    for (const path of reportPaths(report, packet.change)) {
      const directory = join(root, dirname(path), packet.directory);
      const manifest = readFileSync(join(directory, 'receipts.json'));
      const checksum = createHash('sha256').update(manifest);
      const rows = packet.parse(JSON.parse(manifest.toString()));
      expect(new Set(rows.map((row) => row.fault)).size).toBe(rows.length);
      for (const row of rows) {
        expect(row.fault).toMatch(/^[a-z0-9-]+$/);
        expect(row.transcript).toBe(row.fault + '.txt');
        const bytes = readFileSync(join(directory, row.transcript));
        checksum.update('\0').update(bytes);
        const lines = bytes.toString().trimEnd().split(/\r?\n/);
        expect(lines[0]).toMatch(/^bun test v\d/);
        if (row.guarded) expect(JSON.parse(lines[1])).toMatchObject({ exitCode: 1 });
        const suites = lines.filter((line) => /^\S.*\.test\.ts:$/.test(line));
        expect(suites).toHaveLength(1);
        if (row.suite) expect(suites[0]).toBe(row.suite.replace(/^\.\//, '') + ':');
        // Bun repeats failed cases in its recap. Only events in the run establish an observed failure.
        const recap = lines.findIndex((line) => /^\d+ tests? failed:$/.test(line));
        const observed = (recap < 0 ? lines : lines.slice(0, recap)).filter((line) =>
          line.startsWith('(fail) '),
        );
        expect(
          observed.some((line) => line.includes(row.test)),
          row.fault,
        ).toBe(true);
        expect(
          lines.filter((line) => /^\s*\d+ fail$/.test(line)).map((line) => line.trim()),
        ).toEqual([String(observed.length) + ' fail']);
        expect(lines.at(-1)).toMatch(/^Ran \d+ tests? across 1 file\./);
      }
      // Distinct mutations can fail the same named test. Bind each original transcript to its manifest entry.
      expect(checksum.digest('hex')).toBe(packet.checksum);
    }
  });
}

function checkReceiptLinks(
  path: string,
  change: string,
  prefix: string,
  expected: {
    section: ReportSection | undefined;
    label: string;
    url: string;
  }[],
): void {
  for (const report of reportPaths(path, change)) {
    const document = fromMarkdown(readFileSync(join(root, report), 'utf8'));
    const sections = reportSections(document);
    const actual: typeof expected = [];
    visit(document, 'link', (link) => {
      const label = link.children.at(0);
      if (label?.type === 'text' && label.value.startsWith(prefix)) {
        expect(link.children).toHaveLength(1);
        if (!link.position) throw new Error('Missing receipt link position');
        actual.push({
          section: sections.get(link.position.start.line),
          label: label.value,
          url: link.url,
        });
      }
    });
    // Proof: deletion, reuse of another valid table, reordering and a link hidden in code
    // all passed the former per-link check and failed the ordered source comparison.
    // Proof: moving the first add-spaces receipt into Slice 2 passed the order check alone.
    // Proof: swapping two genuine one-row test-axes links failed the ordered section and source comparison.
    expect(actual).toEqual(expected);
  }
}

test('WBS MCP command receipts preserve complete tables under their original headings', () => {
  const revision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  const change = 'wbs-mcp-agent-surface';
  const path = `openspec/changes/${change}/verify.md`;
  const prefix = 'WBS MCP command results';
  const archivedStarts = [1513, 1976, 1988, 2661, 2837, 2956, 3159, 3203, 3579];
  const readTables = (source: string) => {
    const document = fromMarkdown(source, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    });
    const sections = reportSections(document);
    return document.children.flatMap((node) => {
      if (node.type !== 'table' || !node.position) return [];
      const { start, end } = node.position;
      const section = sections.get(start.line);
      if (!section || !archivedStarts.includes(start.line)) return [];
      const [header, ...rows] = node.children;
      if (header.children.map((cell) => headingText(cell).trim()).join('|') !== 'Command|Result')
        return [];
      return [{ first: start.line, last: end.line, section, count: rows.length }];
    });
  };

  const original = execFileSync(
    'git',
    ['--no-replace-objects', 'cat-file', 'blob', revision + ':' + path],
    { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  const tables = readTables(original);
  expect(tables.map(({ first }) => first)).toEqual(archivedStarts);
  expect(tables.reduce((total, { count }) => total + count, 0)).toBe(58);
  checkReceiptLinks(
    path,
    change,
    prefix,
    tables.map(({ first, last, section, count }) => ({
      section,
      label: `${prefix} (${String(count)})`,
      url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${String(first)}-L${String(last)}`,
    })),
  );
  const sourceLines = original.split('\n');
  for (const report of reportPaths(path, change)) {
    const current = readFileSync(join(root, report), 'utf8');
    for (const { first, last } of tables) {
      expect(current).not.toContain(sourceLines.slice(first - 1, last).join('\n'));
    }
  }
});

for (const [prefix, names] of [
  [
    'Recorded fault injections',
    faultReports
      .filter(({ starts, retained }) => starts.length > retained.length)
      .map(({ change }) => change),
  ],
  ['Recorded command run', commandRuns.map(([change]) => change)],
  ['Recorded verification', [...verificationTables.keys()]],
  [
    'Recorded command outcomes',
    [...new Set(commandTables.map((row) => basename(dirname(row[1]))))],
  ],
  [completedCommandPrefix, completedCommandPaths.map((path) => basename(dirname(path)))],
] as const)
  test(`all reports containing ${prefix} are registered`, () => {
    // Proof: dropping add-spaces from the index used to remove its CI case silently.
    const linked = new Set<string>();
    for (const folder of ['*', 'archive/*']) {
      for (const report of new Bun.Glob(`openspec/changes/${folder}/verify.md`).scanSync({
        cwd: root,
      })) {
        const content = readFileSync(join(root, report), 'utf8');
        if (!content.includes('[' + prefix + ' (')) continue;
        const name = basename(dirname(report));
        linked.add(folder === '*' ? name : name.replace(/^\d{4}-\d{2}-\d{2}-/, ''));
      }
    }
    expect([...names].sort()).toEqual([...linked].sort());
  });

for (const [change, tableStarts] of commandRuns) {
  test(`archived command runs retain the recorded outcomes for ${change}`, () => {
    const path = `openspec/changes/${change}/verify.md`;
    const original = execFileSync('git', ['cat-file', 'blob', revision + ':' + path], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    const starts = tableStarts.split(',').map(Number);
    const sections = reportSections(fromMarkdown(original));
    const ranges = historicalCommandRuns(original).filter((run) => starts.includes(run.tableFirst));
    expect([...new Set(ranges.map((run) => run.tableFirst))]).toEqual(starts);
    expect(starts.length).toBeGreaterThan(0);
    const expected = ranges.map(({ first, last }) => ({
      section: sections.get(first),
      label: `Recorded command run (${String(last - first + 1)})`,
      url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${String(first)}-L${String(last)}`,
    }));
    // Proof: shifting a valid Git range by one line passed document validation and failed this check.
    checkReceiptLinks(path, change, 'Recorded command run', expected);
  });
}

test('verification links preserve complete observed tables in their original sections', () => {
  const sourceRevision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  expect(verificationTableHeader).toBe('change\tstart_line\tend_line\trows\tkind\tsource_sha256');
  expect(verificationTableRanges).toHaveLength(93);
  expect(verificationTables.size).toBe(16);
  let rows = 0;
  for (const [change, ranges] of verificationTables) {
    expect(change).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    const path = `openspec/changes/${change}/verify.md`;
    const original = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', sourceRevision + ':' + path],
      { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    );
    const document = fromMarkdown(original, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    });
    const sections = reportSections(document);
    const tables = new Map(
      document.children.flatMap((node) =>
        node.type === 'table' && node.position ? ([[node.position.start.line, node]] as const) : [],
      ),
    );
    let prior = 0;
    const expected = ranges.map((range) => {
      expect(range).toHaveLength(6);
      const [, firstText, lastText, countText, kind, checksum] = range;
      for (const value of [firstText, lastText, countText]) expect(value).toMatch(/^[1-9]\d*$/);
      const [first, last, count] = [firstText, lastText, countText].map(Number);
      expect(first).toBeGreaterThan(prior);
      prior = last;
      const table = tables.get(first);
      if (!table?.position)
        throw new Error(`Missing original evidence table in ${change} at ${firstText}`);
      expect(table.position.end.line).toBe(last);
      expect(table.children).toHaveLength(count + 1);
      const { start, end } = table.position;
      expect(
        createHash('sha256').update(original.slice(start.offset, end.offset)).digest('hex'),
      ).toBe(checksum);
      const section = sections.get(first);
      expect(kind).toMatch(/^(commands|faults)$/);
      expect(section?.headings.at(-1)).toMatch(
        kind === 'commands'
          ? /\b(?:commands?|verification|checks?)\b/i
          : /\b(?:faults?|mutations?|negative|r5)\b/i,
      );
      rows += count;
      return {
        section,
        label: `Recorded verification (${kind}, ${countText} rows)`,
        url: `https://github.com/Prosperous-Unification/puni-00/blob/${sourceRevision}/${path}?plain=1#L${firstText}-L${lastText}`,
      };
    });
    checkReceiptLinks(path, change, 'Recorded verification (', expected);
  }
  expect(rows).toBe(1053);
});

test('only adjacent literal commands with unqualified recorded successes can be archived together', () => {
  const source =
    '## Checks\n\n| Command | Result |\n| --- | --- |\n| `bun test` | 12 pass, 0 fail |\n| `git diff --check` | exit 0 |';
  const read = (text: string) =>
    historicalCommandRuns(text).map(({ first, last }) => [first, last]);
  expect(read(source)).toEqual([[5, 6]]);
  for (const outcome of [
    '12 pass, 1 fail',
    '12 pass, 1 skipped',
    'exit 1',
    '0 fail',
    'exit 0; pending host check',
    '[passed](report.md)',
  ]) {
    expect(read(source.replace('12 pass, 0 fail', outcome))).toEqual([]);
  }
  expect(read(source.replace('## Checks', '## Expected results'))).toEqual([]);
  expect(read(source.replace('`bun test`', 'run later'))).toEqual([]);
  expect(read(source.replace('bun test', 'bun test …'))).toEqual([]);
  expect(read(source.replace('12 pass, 0 fail', '**[passed](notes.md)**'))).toEqual([]);
  expect(read('```md\n' + source + '\n```')).toEqual([]);
});

for (const path of new Set(commandTables.map((row) => row[1]))) {
  const entries = commandTables.filter((row) => row[1] === path);
  const change = basename(dirname(path));
  test(`historical command links preserve the recorded outcomes for ${change}`, () => {
    const original = execFileSync('git', ['cat-file', 'blob', revision + ':' + path], {
      cwd: root,
      encoding: 'utf8',
    });
    const lines = original.split('\n');
    const sections = reportSections(fromMarkdown(original));
    const expected = entries.map(([, , first, last, count, hash]) => {
      const raw = lines.slice(Number(first) - 1, Number(last)).join('\n');
      expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);
      expect(Number(last) - Number(first) - 1).toBe(Number(count));
      return {
        section: sections.get(Number(first)),
        label: `Recorded command outcomes (${count})`,
        url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${first}-L${last}`,
      };
    });
    // Proof: substituting the second permissions table URL for the first passed all 93 former tests.
    checkReceiptLinks(path, change, 'Recorded command outcomes', expected);
  });
}

test('completed command receipts use fixed Git coordinates and SHA-256 identities', () => {
  expect(completedCommandHeader).toBe('revision\tpath\tfirst_line\tlast_line\trows\tsource_sha256');
  expect(completedCommandTables.length).toBeGreaterThan(0);
  for (const row of completedCommandTables) {
    expect(row).toHaveLength(6);
    const [sourceRevision, path, first, last, rows, digest] = row;
    expect(sourceRevision).toMatch(/^[a-f0-9]{40}$/);
    expect(path).toMatch(/^openspec\/changes\/[a-z0-9]+(?:-[a-z0-9]+)*\/verify\.md$/);
    for (const coordinate of [first, last, rows]) expect(coordinate).toMatch(/^[1-9]\d*$/);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
  }
});

for (const path of completedCommandPaths) {
  const entries = completedCommandTables.filter((row) => row[1] === path);
  const change = basename(dirname(path));
  test(`completed command receipts preserve whole tables for ${change}`, () => {
    const [sourceRevision] = entries[0];
    expect(entries.every(([entryRevision]) => entryRevision === sourceRevision)).toBe(true);
    const original = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', sourceRevision + ':' + path],
      { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    );
    const document = fromMarkdown(original, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    });
    const sections = reportSections(document);
    const lines = original.split('\n');
    let previousEnd = 0;
    const expected = entries.map(([, , first, last, count, digest]) => {
      const start = Number(first);
      const end = Number(last);
      expect(start).toBeGreaterThan(previousEnd);
      previousEnd = end;
      const table = document.children.find(
        (node) => node.type === 'table' && node.position?.start.line === start,
      );
      if (table?.type !== 'table') throw new Error(`Expected a command table at ${path}:${first}`);
      expect(table.position?.end.line).toBe(end);
      const [header, ...rows] = table.children;
      expect(header.children.map((cell) => headingText(cell).trim())).toEqual([
        'Command',
        'Result',
      ]);
      expect(rows).toHaveLength(Number(count));
      expect(
        createHash('sha256')
          .update(lines.slice(start - 1, end).join('\n'))
          .digest('hex'),
      ).toBe(digest);
      const section = sections.get(start);
      expect(section).toBeDefined();
      expect(sections.get(end)).toEqual(section);
      return {
        section,
        label: `${completedCommandPrefix} (${count})`,
        url: `https://github.com/Prosperous-Unification/puni-00/blob/${sourceRevision}/${path}?plain=1#L${first}-L${last}`,
      };
    });
    checkReceiptLinks(path, change, completedCommandPrefix, expected);
  });
}

for (const { change, starts, retained } of faultReports) {
  test(`historical fault links preserve the recorded tables for ${change}`, () => {
    expect(revision).toMatch(/^[0-9a-f]{40}$/);
    const path = `openspec/changes/${change}/verify.md`;
    const original = execFileSync('git', ['cat-file', 'blob', revision + ':' + path], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    const tables = new Map(
      historicalFaultTables(original).map((table) => [table.position.start.line, table]),
    );
    const originalSections = reportSections(fromMarkdown(original));
    expect(starts.filter((first) => retained.includes(first))).toEqual(retained);
    expect(starts.length).toBeGreaterThan(0);
    expect(starts).toEqual([...new Set(starts)].sort((left, right) => left - right));
    const expected = starts
      .filter((first) => !retained.includes(first))
      .map((first) => {
        const table = tables.get(first);
        if (!table) throw new Error(`No complete fault table at ${path}:${String(first)}`);
        const last = table.position.end.line;
        const rows = table.rows.length;
        return {
          section: originalSections.get(first),
          label: `Recorded fault injections (${String(rows)})`,
          url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${String(first)}-L${String(last)}`,
        };
      });
    if (retained.length) {
      for (const report of reportPaths(path, change)) {
        const current = readFileSync(join(root, report), 'utf8');
        const sections = reportSections(fromMarkdown(current));
        const actual = historicalFaultTables(current).map(({ position }) => ({
          section: sections.get(position.start.line),
          markdown: current.slice(position.start.offset, position.end.offset),
        }));
        for (const first of retained) {
          const table = tables.get(first);
          if (!table) throw new Error(`Missing inline baseline table at ${path}:${String(first)}`);
          const markdown = original.slice(table.position.start.offset, table.position.end.offset);
          // Proof: changing the recorded CI pause outcome failed this case. Restoring it passed.
          expect(actual.filter((entry) => entry.markdown === markdown)).toEqual([
            { section: originalSections.get(first), markdown },
          ]);
        }
      }
    }
    checkReceiptLinks(path, change, 'Recorded fault injections', expected);
  });
}

test('fault table cells preserve literal Markdown and exclude incomplete or quoted examples', () => {
  const valid = [
    '| Injected fault | Named test | Result |',
    '| --- | --- | --- |',
    '| literal \\|| `probe` | received \\||',
    'next | `case` | failed \\|',
  ].join('\n');
  const incomplete = valid.replace('next | `case` | failed \\|', '| next | `case` |');
  const ambiguous = valid.replace('Named test', 'Observed');
  const planned = [
    '| Check / task | Planned fault injection | Production-path test that must observe failure | Observed result |',
    '| --- | --- | --- | --- |',
    '| Fixture | Replace the expected record | Named case | NOT RUN |',
  ].join('\n');
  const source = [incomplete, ambiguous, planned, '```md\n' + valid + '\n```', valid].join('\n\n');
  const tables = historicalFaultTables(source);
  // Proof: accepting the planned-register columns added the unrun fixture as a second receipt.
  expect(tables).toHaveLength(1);
  // Proof: removing the final escaped pipe changed the fault and outcome text of these records.
  expect(tables[0].rows.map(({ fault, observed, test }) => [fault, observed, test])).toEqual([
    ['literal \\|', 'received \\|', '`probe`'],
    ['next', 'failed \\|', '`case`'],
  ]);
});

test('the parity journal links every recorded table and digest block in its original section', () => {
  const original = execFileSync('git', ['cat-file', 'blob', parityRevision + ':' + journalPath], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const excerpts = journalExcerpts(original);
  // Proof: rotating column names preserved all 54 links but changed the independent cell digest.
  const cells = excerpts.flatMap((block) =>
    block.rows.map((row) => [block.first, row.line, row.cells]),
  );
  expect(createHash('sha256').update(JSON.stringify(cells)).digest('hex')).toBe(
    '0f75a1d55cea471d8507772444cc60862827af528ea562b1b8940ccb6022dd38',
  );
  const expected = excerpts.map(({ heading, label, url }) => ({
    heading,
    label,
    url,
  }));
  const reports = [
    ...new Bun.Glob(journalPath).scanSync({ cwd: root }),
    ...new Bun.Glob(
      'openspec/changes/archive/????-??-??-observability-environment-parity/verify.md',
    ).scanSync({ cwd: root }),
  ];
  expect(reports.length).toBeGreaterThan(0);
  for (const report of reports) {
    expect(journalLinks(readFileSync(join(root, report), 'utf8'))).toEqual(expected);
  }
});

test('the parity journal preserves recorded shell commands in their original checkpoints', () => {
  const original = execFileSync('git', ['cat-file', 'blob', parityRevision + ':' + journalPath], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const sections = reportSections(fromMarkdown(original));
  const blocks = journalCommandBlocks(original);
  expect(blocks).toHaveLength(21);
  for (const report of reportPaths(journalPath, 'observability-environment-parity')) {
    const text = readFileSync(join(root, report), 'utf8');
    // Proof: a complete command fence left beside its valid link passed the ordered link check.
    expect(blocks.filter(({ body }) => text.includes(body)).map(({ first }) => first)).toEqual([]);
  }
  checkReceiptLinks(
    journalPath,
    'observability-environment-parity',
    'Recorded commands',
    blocks.map(({ first, url }) => ({
      section: sections.get(first),
      label: 'Recorded commands',
      url,
    })),
  );
});

test.each([
  ['bound-registry-storage', 3],
  ['cross-project-dependencies', 17],
  ['share-people-across-projects', 13],
  ['test-axes', 2],
] as const)('journal command links preserve the source sections for %s', (change, count) => {
  const path = `openspec/changes/${change}/verify.md`;
  const original = execFileSync('git', ['cat-file', 'blob', journalRevision + ':' + path], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const lines = original.split('\n');
  const sections = reportSections(fromMarkdown(original));
  const commands = recordedJournalCommands(change);
  expect(commands).toHaveLength(count);
  for (const { first, last, body } of commands) {
    expect(body).toBe(lines.slice(first - 1, last).join('\n'));
  }
  for (const report of reportPaths(path, change)) {
    const current = readFileSync(join(root, report), 'utf8');
    // Proof: reinserting the command beside its valid link failed the duplicate-body check.
    expect(commands.filter(({ body }) => current.includes(body))).toEqual([]);
  }
  // Proof: shortening a link by one line failed the exact section and source comparison.
  checkReceiptLinks(
    path,
    change,
    'Recorded shell commands',
    commands.map(({ first, url }) => ({
      section: sections.get(first),
      label: 'Recorded shell commands',
      url,
    })),
  );
});

const blob = (revision: string, path: string) =>
  execFileSync('git', ['cat-file', 'blob', revision + ':' + path], { cwd: root });
const identity = (bytes: Buffer) => ({
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
});
const manifest = type({ '[string]': { bytes: 'number.integer >= 0', sha256: /^[0-9a-f]{64}$/ } });

test('the durable solver packet preserves all 99 named mutation failures and the recorded checks', () => {
  const change = 'cross-project-dependencies';
  const journal = `openspec/changes/${change}/verify.md`;
  const packet = 'evidence/task-7-durable-contracts';
  const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
  const mutationRows = type({
    fault: /\S/,
    exit: '1',
    failedTests: type(/^\(fail\) .+ \[[\d.]+m?s\]$/)
      .array()
      .atLeastLength(1),
    log: /^\/tmp\/puni-durable-mutation-logs\/\d+\.log$/,
  }).array();
  const captures = [
    'mutations.json',
    'mutation-failures.txt',
    'focused-tests.txt',
    'package-tests.txt',
    'baseline-typecheck.txt',
  ];
  for (const path of reportPaths(journal, change)) {
    const directory = join(root, dirname(path), packet);
    const read = (name: string) => readFileSync(join(directory, name), 'utf8');
    const links = new Set<string>();
    visit(fromMarkdown(read('verify.md')), 'link', (link) => {
      links.add(link.url);
    });
    // Proof: substituting a duplicate roster link for the raw transcript link failed here.
    expect(captures.filter((name) => links.has(name))).toEqual(captures);

    const mutations = mutationRows.assert(JSON.parse(read('mutations.json')));
    expect(mutations).toHaveLength(99);
    expect(new Set(mutations.map(({ fault }) => fault)).size).toBe(99);
    const transcript = read('mutation-failures.txt');
    const sections = [...transcript.matchAll(/^([^\n]+)\nexit (-?\d+)\n/gm)];
    expect(sections).toHaveLength(mutations.length);
    let observedLines = 0;
    let uniqueEvents = 0;
    for (const [index, row] of mutations.entries()) {
      const section = sections[index];
      const text = transcript.slice(section.index + section[0].length, sections[index + 1]?.index);
      expect([section[1], Number(section[2]), basename(row.log)]).toEqual([
        row.fault,
        row.exit,
        `${String(index)}.log`,
      ]);
      const events = text.split('\n').filter((line) => line.startsWith('(fail) '));
      // Overlapping excerpts repeat entire event lines. The machine roster has one entry per event.
      const distinctEvents = [...new Set(events)];
      // Proof: rewriting one named failure as a pass failed with the original failure total.
      expect(distinctEvents, row.fault).toEqual(row.failedTests);
      // Proof: changing the printed failure count to zero failed with the cases intact.
      expect([...text.matchAll(/^ +(\d+) fail$/gm)].map((match) => Number(match[1]))).toEqual([
        row.failedTests.length,
      ]);
      expect([...text.matchAll(/^Ran \d+ tests? across 1 file\. \[[\d.]+m?s\]$/gm)]).toHaveLength(
        1,
      );
      observedLines += events.length;
      uniqueEvents += distinctEvents.length;
    }
    expect(observedLines).toBe(285);
    expect(uniqueEvents).toBe(216);

    const focused = read('focused-tests.txt');
    expect([...focused.matchAll(/^\(pass\) /gm)]).toHaveLength(38);
    expect(
      focused.match(/^ 38 pass\n 0 fail\n 849 expect\(\) calls\nRan 38 tests across 4 files\./gm),
    ).toHaveLength(1);
    const packaged = read('package-tests.txt');
    expect(
      packaged.match(
        /^ 554 pass\n 0 fail\n 2513 expect\(\) calls\nRan 554 tests across 56 files\./gm,
      ),
    ).toHaveLength(1);
    expect(
      packaged.match(/^ NX +Successfully ran target test for project wbs-contracts *$/gm),
    ).toHaveLength(1);

    const diagnostics = [
      ...read('baseline-typecheck.txt').matchAll(/^(.+?)\((\d+),(\d+)\): error (TS\d+): /gm),
    ];
    const compilerErrors = diagnostics.map((entry) => entry.slice(1));
    const owner = 'libs/wbs/domain/contracts/src/http/unavailable-consumer-shapes.test.ts';
    // Proof: changing a diagnostic line number failed the original locator comparison.
    expect(compilerErrors).toEqual([
      [owner, '53', '87', 'TS2769'],
      [owner, '87', '83', 'TS2769'],
    ]);

    for (const name of captures) {
      const current = readFileSync(join(directory, name));
      // Proof: changing a non-summary byte in the package receipt failed the archive pin.
      expect(
        current.equals(blob(baseline, `openspec/changes/${change}/${packet}/${name}`)),
        name,
      ).toBe(true);
    }
  }
});

test('the helper-image checkpoints bind named failures, source hashes and retained logs', () => {
  const change = 'observability-environment-parity';
  const directory = 'evidence/task25c4a';
  const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
  const sha = /^[a-f0-9]{64}$/;
  const manifest = type({ base: /^[a-f0-9]{40}$/, files: type({ '[string]': sha }) });
  const proofs = type({
    fault: /^[a-z][a-z-]+$/,
    file: /^[a-z0-9-]+\.ts$/,
    command: 'string[]',
    exit: '1',
    seconds: 'number>0',
    failedTests: type(/^\(fail\) .+ \[[\d.]+m?s\]$/)
      .array()
      .atLeastLength(1),
    restoredSha256: sha,
  }).array();
  const normalized = type({
    path: /^[a-z0-9-]+\.log$/,
    rawSha256: sha,
    retainedSha256: sha,
    transform: "'trim trailing whitespace and excess final blank lines'",
  }).array();
  const fixed = manifest.and({
    historicalFixtureUnchangedFromBase: 'true',
    logs: type({ name: /^[a-z-]+\.log$/, rawSha256: sha, retainedSha256: sha }).array(),
  });
  for (const path of reportPaths(`openspec/changes/${change}/verify.md`, change)) {
    const folder = join(root, dirname(path), directory);
    const opened = new Set<string>();
    const read = (name: string) => {
      opened.add(name);
      return readFileSync(join(folder, name));
    };
    const decode = (name: string): unknown => JSON.parse(read(name).toString('utf8'));
    const source = manifest.assert(decode('source-hashes.json'));
    const fix = fixed.assert(decode('fix1/hashes.json'));
    for (const [revision, files, amount] of [
      ['b312fca6b2a4155b4464f7c5e337044ffc3416ca', source.files, 16],
      ['e86b7ee4ffbdaa6463eadbffa6f24b0612bfe1da', fix.files, 3],
    ] as const) {
      expect(Object.keys(files)).toHaveLength(amount);
      for (const [file, hash] of Object.entries(files)) {
        // Proof: a changed toolchain digest failed against the original committed file.
        expect(identity(blob(revision, file)).sha256, file).toBe(hash);
      }
    }
    const historical = 'tools/tool-fleet/src/fixtures/k3d-creation-v1.json';
    expect(identity(blob(fix.base, historical)).sha256).toBe(fix.files[historical]);

    const recorded = proofs.assert(decode('proofs.json'));
    expect(recorded).toHaveLength(21);
    expect(new Set(recorded.map(({ fault }) => fault)).size).toBe(21);
    expect(recorded.reduce((ms, { seconds }) => ms + Math.round(seconds * 1000), 0)).toBe(34421);
    const restored = new Map<string, string>();
    let cases = 0;
    for (const proof of recorded) {
      const log = read(proof.fault + '.log').toString('utf8');
      const events = log.split(/^\d+ tests? failed:$/m, 1)[0];
      // Proof: changing a named failure to a pass failed with its summary intact.
      expect(
        events.split('\n').filter((line) => line.startsWith('(fail) ')),
        proof.fault,
      ).toEqual(proof.failedTests);
      expect(log.match(/^ +\d+ fail$/gm)).toEqual([` ${String(proof.failedTests.length)} fail`]);
      expect(proof.command.includes('--test-name-pattern')).toBe(true);
      const seen = restored.get(proof.file);
      // Proof: a changed recorded restoration hash conflicted with the other fault on that file.
      if (seen !== undefined) expect(proof.restoredSha256).toBe(seen);
      restored.set(proof.file, proof.restoredSha256);
      cases += proof.failedTests.length;
    }
    expect(cases).toBe(42);

    const recordedTransforms = normalized.assert(decode('log-normalization.json'));
    expect(recordedTransforms).toHaveLength(6);
    // Proof: substituting the retained digest failed without changing the retained log.
    for (const receipt of recordedTransforms)
      expect(identity(read(receipt.path)).sha256).toBe(receipt.retainedSha256);
    expect(fix.logs).toHaveLength(7);
    for (const log of fix.logs)
      expect(identity(read(`fix1/${log.name}`)).sha256).toBe(log.retainedSha256);

    for (const [name, summary] of [
      ['final-focused.log', ['121 pass', '0 fail', '121 expect() calls']],
      ['final-caller.log', ['23 pass', '46 filtered out', '0 fail', '236 expect() calls']],
      ['fix1/fault.log', ['0 pass', '69 filtered out', '1 fail', '4 expect() calls']],
      ['fix1/focused-restored.log', ['5 pass', '65 filtered out', '0 fail', '71 expect() calls']],
    ] as const) {
      const summaryLines = read(name)
        .toString('utf8')
        .match(/^ +\d+ (?:pass|fail|filtered out|expect\(\) calls)$/gm)
        ?.map((line) => line.trim());
      expect(summaryLines, name).toEqual([...summary]);
    }
    for (const name of opened) {
      expect(
        readFileSync(join(folder, name)).equals(
          blob(baseline, `openspec/changes/${change}/${directory}/${name}`),
        ),
        name,
      ).toBe(true);
    }
  }
});

test('the published Fleet compatibility campaign binds its source and test inventories', () => {
  const publication = '9cbe4d2bbd4e228ddb2c45c3daaf3a2ffd73f3c6';
  const baseline = '42e1c6cccef285a288f7a5ee7693cf6695cc3d54';
  const nameOf = (kind: string) => 'ci-compatibility-' + kind + '-20261106.json';
  const evidence = join(dirname(journalPath), 'evidence');
  const index = manifest.assert(
    JSON.parse(blob(publication, join(evidence, nameOf('evidence-index'))).toString()),
  );
  for (const report of reportPaths(journalPath, 'observability-environment-parity')) {
    const read = (kind: string) =>
      readFileSync(join(root, dirname(report), 'evidence', nameOf(kind)));
    expect(manifest.assert(JSON.parse(read('evidence-index').toString()))).toEqual(index);
    const indexed = (kind: string, originalName: string): unknown => {
      const bytes = read(kind);
      // Proof: a duplicate covered name kept the count at 211 but changed the recorded inventory.
      expect(identity(bytes)).toEqual(index[originalName]);
      return JSON.parse(bytes.toString());
    };
    const freeze = manifest.assert(indexed('freeze', 'freeze.json'));
    const covered = type('string[]').assert(indexed('covered-tests', 'covering-tests.json'));
    const watched = type('string[]').assert(indexed('watched-tests', 'watched-tests.json'));
    const summary = type({
      sourceCommit: 'string',
      sourceIdentitiesVerified: 'number',
      covering: { passed: 'number', watchedGuards: 'number', logSha256: 'string' },
    }).assert(JSON.parse(read('summary').toString()));
    expect(summary.sourceCommit).toBe(baseline);
    expect(Object.keys(freeze)).toHaveLength(summary.sourceIdentitiesVerified);
    const altered: string[] = [];
    for (const [path, recorded] of Object.entries(freeze)) {
      expect(identity(blob(publication, path))).toEqual(recorded);
      if (identity(blob(baseline, path)).sha256 !== recorded.sha256) altered.push(path);
    }
    expect(altered).toHaveLength(6);
    expect(
      altered.every(
        (path) => path.endsWith('.test.ts') || path.endsWith('/lab-staging-native-cold-fixture.py'),
      ),
    ).toBe(true);
    expect(new Set(covered).size).toBe(covered.length);
    expect(covered).toHaveLength(summary.covering.passed);
    expect(watched).toEqual(
      covered.filter((name) => name.startsWith('settlement watched production guard ')),
    );
    expect(watched).toHaveLength(summary.covering.watchedGuards);
    expect(summary.covering.logSha256).toBe(index['final-covering.log'].sha256);
  }
});

test('settlement publications preserve the original freeze and every corrected source identity', () => {
  const settlement = 'd19f34c182255f61438a3a48837e62edf432bd04';
  const consumption = '5c5fecd58bc1a5a4bcc15b4a9be452a70ba44083';
  for (const report of reportPaths(journalPath, 'observability-environment-parity')) {
    const read = (name: string) =>
      readFileSync(join(root, dirname(report), 'evidence', name + '-20261106.json'));
    const original = read('failed-settlement-source-manifest');
    const first = type({ files: manifest }).assert(JSON.parse(original.toString()));
    const correction = type({
      files: manifest,
      changedSinceFrozen136Suite: 'string[]',
      frozenManifestSha256: 'string',
    }).assert(JSON.parse(read('failed-settlement-publication-manifest').toString()));
    const evidencePath = join(dirname(journalPath), 'evidence');
    expect(identity(original)).toEqual(
      identity(
        blob(settlement, join(evidencePath, 'failed-settlement-source-manifest-20261106.json')),
      ),
    );
    expect(identity(original).sha256).toBe(correction.frozenManifestSha256);
    expect(Object.keys(first.files).sort()).toEqual(Object.keys(correction.files).sort());
    const changed = Object.keys(first.files)
      .filter((file) => first.files[file].sha256 !== correction.files[file].sha256)
      .sort();
    expect(changed).toHaveLength(3);
    expect(changed).toEqual([...correction.changedSinceFrozen136Suite].sort());
    const subsequent = manifest.assert(
      JSON.parse(read('repair-source-consumption-freeze').toString()),
    );
    const published = manifest.assert(
      JSON.parse(
        blob(
          consumption,
          join(evidencePath, 'repair-source-consumption-freeze-20261106.json'),
        ).toString(),
      ),
    );
    expect(Object.keys(subsequent).sort()).toEqual(Object.keys(published).sort());
    for (const [revision, files, expectedCount] of [
      [settlement, correction.files, 11],
      [consumption, subsequent, 12],
    ] as const) {
      expect(Object.keys(files)).toHaveLength(expectedCount);
      for (const [file, frozen] of Object.entries(files)) {
        expect(identity(blob(revision, 'tools/tool-fleet/src/' + file))).toEqual(frozen);
      }
    }
  }
});

const retainedFaults = type({
  fault: /^[a-z0-9-]+$/,
  test: 'string',
  pattern: 'string > 0',
  observedFailure: 'string[]',
  exitCode: '1',
});
const retainedPackets = [
  { option: 'config-roots', count: 15, title: 'rootDirs' },
  { option: 'base-url', count: 21, title: 'baseUrl' },
  { option: 'literal-paths', count: 38, title: 'literal TypeScript paths' },
];

test('retained compiler fault tables resolve to matching Bun transcripts and process receipts', () => {
  const change = 'automatic-trusted-activation';
  const reports = [change, `archive/*-${change}`].flatMap((folder) => [
    ...new Bun.Glob(`openspec/changes/${folder}/verify.md`).scanSync({ cwd: root }),
  ]);
  expect(reports.length).toBeGreaterThan(0);
  const links = retainedPackets.map(({ option, title, count }) => ({
    section: {
      headings: [
        'Verification plan and design evidence',
        option === 'literal-paths'
          ? 'Effective literal TypeScript paths prerequisite — 2026-10-17 (candidate)'
          : `Effective retained ${title} admission prerequisite — 2026-10-17 (candidate)`,
        ...(option === 'literal-paths' ? ['Shared budget and watched production faults'] : []),
      ],
      occurrence: 1,
    },
    label: `Recorded compiler faults for ${title} (${String(count)})`,
    url: `evidence/retained-${option}-2026-10-17/fault-ledger.json`,
  }));
  checkReceiptLinks(
    `openspec/changes/${change}/verify.md`,
    change,
    'Recorded compiler faults for ',
    links,
  );
  for (const report of reports) {
    for (const [index, { option, count }] of retainedPackets.entries()) {
      const ledger = join(root, dirname(report), links[index].url);
      const directory = dirname(ledger);
      const rows: unknown[] = type('unknown[]').assert(JSON.parse(readFileSync(ledger, 'utf8')));
      expect(rows).toHaveLength(count);
      const faults = rows.map((entry) => {
        const row = retainedFaults.assert(entry);
        const log = join(directory, `fault-${row.fault}.log`);
        const lines = readFileSync(log, 'utf8').split(/\r?\n/);
        // Proof: the former gate passed a substituted selector. This check rejected it, an unrelated
        // suite and a changed nested outcome. Altering either process receipt also failed.
        const failures = lines.filter((line) => line.startsWith('(fail) '));
        expect(lines[0]).toMatch(/^bun test v\d/);
        expect(lines.filter((line) => /^\S.*\.(?:test|spec)\.[cm]?[jt]sx?:$/.test(line))).toEqual([
          row.test + ':',
        ]);
        expect(
          failures.some((line) => line.includes(row.pattern)),
          row.fault,
        ).toBe(true);
        expect(lines.filter((line) => line.includes('(fail) '))).toEqual(row.observedFailure);
        expect(
          lines.filter((line) => /^\s*\d+ fail$/.test(line)).map((line) => line.trim()),
        ).toEqual([String(failures.length) + ' fail']);
        expect(lines.filter((line) => /^Ran \d+ tests? across 1 file\./.test(line))).toHaveLength(
          1,
        );
        if (option === 'config-roots') {
          const { peakProcessTreeKiB, ceilingKiB } = type({
            peakProcessTreeKiB: 'number.integer > 0',
            ceilingKiB: '921600',
          }).assert(entry);
          expect(peakProcessTreeKiB).toBeLessThan(ceilingKiB);
          expect(JSON.parse(readFileSync(log + '.json', 'utf8'))).toMatchObject({
            command: ['bun', 'test', row.test, '-t', row.pattern],
            exitCode: row.exitCode,
            peakProcessTreeKiB,
            ceilingKiB,
          });
        } else {
          const { sampledPeakBytes, ceilingBytes } = type({
            sampledPeakBytes: 'number.integer > 0',
            ceilingBytes: '943718400',
          }).assert(entry);
          expect(sampledPeakBytes).toBeLessThan(ceilingBytes);
          const meter = lines.filter((line) => line.startsWith('{"ceilingBytes":'));
          expect(meter).toHaveLength(1);
          expect(JSON.parse(meter[0])).toEqual({
            ceilingBytes,
            sampledPeakBytes,
            exitCode: row.exitCode,
          });
        }
        return `fault-${row.fault}.log`;
      });
      expect(faults.sort()).toEqual(
        [...new Bun.Glob('fault-*.log').scanSync({ cwd: directory })].sort(),
      );
    }
  }
});

const processMeter = type({
  command: 'string[]',
  exitCode: '-9 | 0 | 1',
  peakProcessTreeKiB: 'number.integer > 0',
  ceilingKiB: '921600',
});

function archivedProcessPacket(directory: string) {
  const identity = createHash('sha256');
  const read = (name: string) => {
    const bytes = readFileSync(join(directory, name));
    identity.update(name).update('\0').update(bytes).update('\0');
    return bytes.toString('utf8');
  };
  const run = (name: string) => {
    const output = read(name + '.log');
    const receipt = processMeter.assert(JSON.parse(read(name + '.log.json')));
    // Proof: relabeling the memory-stopped TypeScript run as exit zero failed this check.
    expect(receipt.peakProcessTreeKiB > receipt.ceilingKiB).toBe(receipt.exitCode === -9);
    return { output, receipt };
  };
  return { read, run, identity };
}

function expectArchivedBunRun(output: string, suite: string, passes: number, failures: number) {
  expect(output).toMatch(/^bun test v\d/);
  expect(output.match(/^\S.*\.test\.ts:$/gm)).toEqual([suite + ':']);
  expect(output.match(/^\(pass\) /gm) ?? []).toHaveLength(passes);
  // Proof: changing the printed source pass count to 92 failed with all 93 cases still present.
  expect(output.match(/^ +\d+ pass$/gm)).toEqual([' ' + String(passes) + ' pass']);
  expect(output.match(/^ +\d+ fail$/gm)).toEqual([' ' + String(failures) + ' fail']);
  expect(output.trimEnd().split('\n').at(-1)).toMatch(
    new RegExp('^Ran ' + String(passes + failures) + ' tests? across 1 file\\.'),
  );
}

test('library parity receipts distinguish witnessed failures from disqualified runs', () => {
  const change = 'automatic-trusted-activation';
  const path = 'openspec/changes/automatic-trusted-activation/verify.md';
  const packets = [
    {
      folder: 'es5-parity',
      title: '2026-10-17 explicit ES5 standard-library parity (.3e4b1)',
      label: 'Library parity receipts for explicit ES5',
      faultCount: 8,
      sentinelCount: 2,
      digest: '7b5708c666419e8e560e2c5cc88723badcc3db7f4dc12d6b6a19eeca46f49a6d',
    },
    {
      folder: 'implicit-lib-parity',
      title: '2026-10-17 pinned implicit-default standard-library parity (.3e4b2)',
      label: 'Library parity receipts for implicit defaults',
      faultCount: 9,
      sentinelCount: 1,
      digest: '0b438404690fee3f7b55bba1850e5b9811fca0b4785a8a910034e8ccecc6c1a4',
    },
  ] as const;
  const directory = (folder: string) => 'evidence/retained-' + folder + '-2026-10-17/';
  checkReceiptLinks(
    path,
    change,
    'Library parity receipts for ',
    packets.map(({ folder, title, label }) => ({
      label,
      url: directory(folder),
      section: {
        headings: [
          'Verification plan and design evidence',
          'Retained TypeScript source review successor — 2026-10-17',
          title,
        ],
        occurrence: 1,
      },
    })),
  );
  const manifest = processMeter
    .and({
      fault: /^[a-z][a-z0-9-]+$/,
      testPattern: 'string > 0',
      'expectedTest?': 'string > 0',
      expectedSentinel: 'string > 0 | null',
      watchedFailure: 'true',
      observedSentinel: 'true',
      'retainedMountReached?': 'true',
      exitCode: '1',
    })
    .array();
  const mount =
    'apps/twilight-structure/twilight-dash/cli/src/activation/review-typescript.test.ts';
  const source =
    'apps/twilight-structure/twilight-dash/cli/src/activation/review-typescript-source.test.ts';
  for (const report of reportPaths(path, change)) {
    for (const packet of packets) {
      const { read, run, identity } = archivedProcessPacket(
        join(root, dirname(report), directory(packet.folder)),
      );
      const faults = manifest.assert(JSON.parse(read('faults.json')));
      expect(faults).toHaveLength(packet.faultCount);
      expect(new Set(faults.map(({ fault }) => fault)).size).toBe(packet.faultCount);
      for (const fault of faults) {
        const { output, receipt } = run(fault.fault);
        expect(receipt.command).toEqual([
          'bun',
          'test',
          mount,
          '--test-name-pattern',
          fault.testPattern,
        ]);
        expect(receipt).toMatchObject({
          command: fault.command,
          exitCode: fault.exitCode,
          peakProcessTreeKiB: fault.peakProcessTreeKiB,
          ceilingKiB: fault.ceilingKiB,
        });
        const failures = [...output.matchAll(/^\(fail\) (.+?) \[[\d.]+ms\]$/gm)].map(
          (match) => match[1],
        );
        expect(failures.length).toBeGreaterThan(0);
        expectArchivedBunRun(output, mount, 0, failures.length);
        if (fault.expectedTest) expect(failures).toEqual([fault.expectedTest]);
        else for (const failure of failures) expect(failure).toMatch(new RegExp(fault.testPattern));
        if (fault.expectedSentinel) {
          // Proof: replacing a witnessed ambient-route failure with ENOENT failed the exact count.
          expect(output.split('\n').filter((line) => line === fault.expectedSentinel)).toHaveLength(
            packet.sentinelCount,
          );
          expect(output).not.toContain('ENOENT');
        }
        // Proof: replacing the retained mount frame with a legacy compiler name failed.
        if (fault.retainedMountReached)
          expect(output).toMatch(/^\s+at extractRetainedTypeScriptRelationships\b/m);
      }
      const control = (name: string, suite: string, passes: number, assertions?: number) => {
        const { output, receipt } = run(name);
        expect(receipt.exitCode).toBe(0);
        expect(receipt.command).toContain(suite);
        expectArchivedBunRun(output, suite, passes, 0);
        expect(output.match(/^\(fail\) /gm)).toBeNull();
        if (assertions !== undefined) {
          expect(output.match(/^ +\d+ expect\(\) calls$/gm)).toEqual([
            ' ' + String(assertions) + ' expect() calls',
          ]);
        }
      };
      if (packet.folder === 'es5-parity') {
        control('restored-tests', mount, 30, 510);
        control('final-tests', mount, 30, 514);
        control('source-regression', source, 94, 358);
        control('final-restoration', mount, 4, 166);
        control('budget-measurement', mount, 1, 20);
        for (const name of [
          'typecheck-restored',
          'final-typecheck',
          'lint-test-restored',
          'lint-fixture',
          'project-graph',
        ]) {
          expect(run(name).receipt.exitCode).toBe(0);
        }
      } else {
        for (const name of [
          'budget-census-entries',
          'budget-census-bytes',
          'budget-envelope',
          'absent-root',
          'absent-dom',
          'absent-transitive',
          'physical-mutation',
          'changed-indirect',
          'restored-sha1',
          'restored-sha256',
          'control-nolib-sha1',
          'control-nolib-sha256',
          'control-es5-sha1',
          'control-es5-sha256',
          'budget-source',
          'budget-compiler',
        ])
          control(name, mount, 1);
        control('final-restoration-sha1', mount, 1, 131);
        control('source-regression', source, 94, 358);
        for (const name of [
          'final-typecheck',
          'focused-typecheck',
          'lint-test-restored',
          'lint-fixture',
          'project-graph-restored',
        ]) {
          expect(run(name).receipt.exitCode).toBe(0);
        }
      }
      for (const [name, items] of [
        ['openspec-change', 1],
        ['openspec-all', 241],
      ] as const) {
        const spec = run(name);
        expect(spec.receipt.exitCode).toBe(0);
        expect(JSON.parse(spec.output)).toMatchObject({
          summary: { totals: { items, passed: items, failed: 0 } },
        });
      }
      if (packet.folder === 'es5-parity') {
        const rejected = run('disqualified-require-physical-library-dependence');
        expect(rejected.receipt.exitCode).toBe(1);
        expect(rejected.output).toContain('ENOENT');
        expect(rejected.output).not.toContain('error: forbidden ambient route');
      } else {
        const rejected = run('disqualified-legacy-only-default-selection');
        expect(rejected.receipt.exitCode).toBe(1);
        expect(rejected.output).not.toMatch(/^\s+at extractRetainedTypeScriptRelationships\b/m);
      }
      expect(identity.digest('hex')).toBe(packet.digest);
    }
  }
});

test('retained source, aggregate and mount receipts preserve recorded failures and scoped outcomes', () => {
  const change = 'automatic-trusted-activation';
  const path = 'openspec/changes/automatic-trusted-activation/verify.md';
  const baseHeading = 'Verification plan and design evidence';
  const successor = 'Retained TypeScript source review successor — 2026-10-17';
  const packets = [
    {
      name: 'source',
      faults: 64,
      label: 'Retained compiler receipts for direct source',
      headings: [
        baseHeading,
        '2026-10-17 — direct retained TypeScript source, 2.1d.1.3e2',
        'Scoped checks and remaining limits',
      ],
      restores: [
        ['source-commit-control', 67, 246],
        ['compiler-final', 7, 16],
        ['namespace-final', 44, 181],
        ['declarations-restored', 79, 109],
      ],
      digest: 'c056301b3b9704d1a79ea579d9efad3737cb50da9c83e8f2193a92aaf8de74a5',
    },
    {
      name: 'aggregate',
      faults: 10,
      label: 'Retained compiler receipts for aggregate capture',
      headings: [baseHeading, successor],
      restores: [['aggregate-final-source', 82, 273]],
      digest: '201db2a84aff6fdd5b3c4062ad8ee31ac07071290bf547054a30894843dc7aa9',
    },
    {
      name: 'mount',
      faults: 26,
      label: 'Retained compiler receipts for mounting',
      headings: [baseHeading, successor, '2026-10-17 retained compiler mounting (.3e3)'],
      restores: [
        ['mount-metadata-final', 20, 307],
        ['mount-restored-final', 20, 307],
        ['mount-source-final', 83, 289],
      ],
      digest: '6ce6a6d0c7a44ae1e694b45d53aab3e8914dad1f4a2f963f52e297b91532bb30',
    },
  ] as const;
  const folder = (name: string) => 'evidence/retained-typescript-' + name + '-2026-10-17/';
  checkReceiptLinks(
    path,
    change,
    'Retained compiler receipts for ',
    packets.map(({ name, label, headings }) => ({
      label,
      url: folder(name),
      section: { headings: [...headings], occurrence: 1 },
    })),
  );
  const name = type(/^[a-z][A-Za-z0-9-]+$/);
  const direct = processMeter
    .and({
      name,
      test: 'string > 0',
      namedFailures: 'string[]',
      exitCode: '1',
    })
    .array();
  const mount = processMeter
    .and({
      fault: name,
      testPattern: 'string > 0',
      watchedFailure: 'true',
      exitCode: '1',
    })
    .array();
  for (const report of reportPaths(path, change)) {
    for (const packet of packets) {
      const { read, run, identity } = archivedProcessPacket(
        join(root, dirname(report), folder(packet.name)),
      );
      const manifest: unknown = JSON.parse(read('faults.json'));
      const faults =
        packet.name === 'mount'
          ? mount.assert(manifest).map(({ fault, testPattern, watchedFailure, ...receipt }) => {
              expect(watchedFailure).toBe(true);
              return { fault, pattern: testPattern, namedFailures: undefined, receipt };
            })
          : direct
              .assert(manifest)
              .map(
                ({
                  name: fault,
                  test: pattern,
                  namedFailures,
                  command,
                  exitCode,
                  peakProcessTreeKiB,
                  ceilingKiB,
                }) => ({
                  fault,
                  pattern,
                  namedFailures,
                  receipt: { command, exitCode, peakProcessTreeKiB, ceilingKiB },
                }),
              );
      expect(faults).toHaveLength(packet.faults);
      expect(new Set(faults.map(({ fault }) => fault)).size).toBe(packet.faults);
      for (const fault of faults) {
        const { output, receipt } = run(fault.fault);
        expect(receipt).toEqual(fault.receipt);
        expect(receipt.command.at(-1)).toBe(fault.pattern);
        const suite = receipt.command.find((arg) => arg.endsWith('.test.ts'));
        if (suite === undefined) throw new Error('Missing watched suite for ' + fault.fault);
        const failures = output.split('\n').filter((line) => line.startsWith('(fail) '));
        expect(failures.length).toBeGreaterThan(0);
        if (fault.namedFailures) expect(failures).toEqual(fault.namedFailures);
        for (const failure of failures) expect(failure).toMatch(new RegExp(fault.pattern));
        expectArchivedBunRun(
          output,
          suite,
          output.match(/^\(pass\) /gm)?.length ?? 0,
          failures.length,
        );
      }
      const restored = (receiptName: string, passes: number, assertions: number) => {
        const { output, receipt } = run(receiptName);
        expect(receipt.exitCode).toBe(0);
        const suite = receipt.command.find((arg) => arg.endsWith('.test.ts'));
        if (suite === undefined) throw new Error('Missing restored suite for ' + receiptName);
        // Proof: changing the aggregate restoration summary to 81 with all 82 cases present failed.
        expectArchivedBunRun(output, suite, passes, 0);
        expect(output.match(/^\(fail\) /gm)).toBeNull();
        expect(output.match(/^ +\d+ expect\(\) calls$/gm)).toEqual([
          ' ' + String(assertions) + ' expect() calls',
        ]);
      };
      for (const [receiptName, passes, assertions] of packet.restores)
        restored(receiptName, passes, assertions);
      if (packet.name === 'source') {
        const declarations = run('declarations-final');
        // Proof: marking the memory-stopped declaration run as successful was rejected.
        expect(declarations.receipt.exitCode).toBe(-9);
        expect(declarations.output.match(/^\(pass\) /gm)).toHaveLength(21);
        expect(declarations.output.match(/^\(fail\) /gm)).toBeNull();
        expect(run('lint').receipt.exitCode).toBe(-9);
        for (let index = 0; index < 10; index++) {
          const lint = run('lint-' + String(index));
          expect(lint.receipt.exitCode).toBe(0);
          expect(lint.output).toContain(
            'No cached ProjectGraph is available. The rule will be skipped.',
          );
        }
        expect(run('typecheck').receipt.exitCode).toBe(0);
      } else if (packet.name === 'aggregate') {
        expect(run('aggregate-green').receipt.exitCode).toBe(1);
        expect(run('aggregate-typecheck-final').receipt.exitCode).toBe(0);
        restored('aggregate-final-source-2', 82, 273);
        expect(JSON.parse(read('openspec.log'))).toMatchObject({
          summary: { totals: { items: 1, passed: 1, failed: 0 } },
        });
      } else {
        expect(run('mount-type').receipt.exitCode).toBe(-9);
        expect(run('mount-type-final-lib').receipt.exitCode).toBe(0);
        expect(run('mount-type-final-tests').receipt.exitCode).toBe(0);
        expect(run('mount-type-spec').receipt.exitCode).toBe(1);
        const spec = run('mount-openspec-final');
        expect(spec.receipt.exitCode).toBe(0);
        expect(JSON.parse(spec.output)).toMatchObject({
          summary: { totals: { items: 1, passed: 1, failed: 0 } },
        });
      }
      // Proof: substituting a mount transcript with the same named failure changed its capture digest.
      expect(identity.digest('hex')).toBe(packet.digest);
    }
  }
});

test('recorded test outcomes link complete original lists in their original sections', () => {
  const revision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  const prefix = 'Recorded test outcome';
  const [header, ...rows] = readFileSync(
    join(root, 'tools/tool-devsync/fixtures/recorded-test-outcomes.tsv'),
    'utf8',
  )
    .trimEnd()
    .split('\n');
  expect(header).toBe('change\tstart_line\tend_line\tlabel\tsha256');
  expect(rows).toHaveLength(8);

  const journals = new Map<string, string[][]>();
  for (const row of rows) {
    const entry = row.split('\t');
    const [change] = entry;
    const entries = journals.get(change);
    if (entries) entries.push(entry);
    else journals.set(change, [entry]);
  }
  expect([...journals.keys()]).toEqual(['observability-environment-parity', 'test-axes']);
  for (const [change, entries] of journals) {
    const path = `openspec/changes/${change}/verify.md`;
    const original = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', `${revision}:${path}`],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const document = fromMarkdown(original);
    const sections = reportSections(document);
    const sourceLines = original.split('\n');
    let previousEnd = 0;
    const expected = entries.map((entry) => {
      expect(entry).toHaveLength(5);
      const [, firstText, lastText, label, sha256] = entry;
      expect(firstText).toMatch(/^[1-9]\d*$/);
      expect(lastText).toMatch(/^[1-9]\d*$/);
      const first = Number(firstText);
      const last = Number(lastText);
      expect(first).toBeGreaterThan(previousEnd);
      const list = document.children.find(
        (node) => node.type === 'list' && node.position?.start.line === first,
      );
      expect(list?.position?.end.line, label).toBe(last);
      previousEnd = last;
      const source = sourceLines.slice(first - 1, last).join('\n');
      expect(createHash('sha256').update(source).digest('hex')).toBe(sha256);
      return {
        section: sections.get(first),
        label: `${prefix} (${label})`,
        url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${firstText}-L${lastText}`,
      };
    });
    checkReceiptLinks(path, change, prefix, expected);
  }
});

test('namespace verification binds 38 watched faults and seven command receipts', () => {
  const change = 'automatic-trusted-activation';
  const path = 'openspec/changes/automatic-trusted-activation/verify.md';
  const evidence = 'evidence/retained-namespace-2026-10-17/';
  const label = 'Namespace command receipts';
  checkReceiptLinks(path, change, label, [
    {
      section: {
        headings: [
          'Verification plan and design evidence',
          'Review successor: bootstrap getter snapshots and portable physical-root encoding',
          'Retained namespace metadata prerequisite, 2026-10-17',
        ],
        occurrence: 1,
      },
      label,
      url: evidence,
    },
  ]);
  const manifest = processMeter
    .and({ fault: /^[a-z][a-z0-9-]+$/, exitCode: '1', namedFailures: 'string[]' })
    .array();
  const activation = 'apps/twilight-structure/twilight-dash/cli/src/activation/';
  const namespace = activation + 'review-namespace.test.ts';
  const runtime = activation + 'review-runtime.test.ts';
  for (const report of reportPaths(path, change)) {
    const { read, run, identity } = archivedProcessPacket(join(root, dirname(report), evidence));
    const declared = manifest.assert(JSON.parse(read('faults.json')));
    expect(declared).toHaveLength(38);
    expect(new Set(declared.map(({ fault }) => fault)).size).toBe(38);
    expect(Math.max(...declared.map(({ peakProcessTreeKiB }) => peakProcessTreeKiB))).toBe(784976);
    for (const { fault, namedFailures, ...expected } of declared) {
      const { output, receipt } = run(fault);
      expect(receipt).toEqual(expected);
      expect(receipt.command.slice(0, -1)).toEqual(['bun', '--smol', 'test', namespace, '-t']);
      expect(namedFailures.length).toBeGreaterThan(0);
      // Proof: swapping the path-byte and path-code-unit transcripts preserved case titles and failed here.
      const failures = output.split('\n').filter((line) => line.startsWith('(fail) '));
      expect(failures, fault).toEqual(namedFailures);
      const passes = output.match(/^\(pass\) /gm)?.length ?? 0;
      expectArchivedBunRun(output, namespace, passes, namedFailures.length);
    }
    for (const [name, suite, passes, assertions] of [
      ['restored-final', namespace, 43, 174],
      ['runtime-regression', runtime, 27, 130],
    ] as const) {
      const { output, receipt } = run(name);
      expect(receipt.command).toEqual(['bun', '--smol', 'test', suite]);
      expect(receipt.exitCode).toBe(0);
      expectArchivedBunRun(output, suite, passes, 0);
      expect(output.match(/^\(fail\) /gm)).toBeNull();
      expect(output.match(/^ +\d+ expect\(\) calls$/gm)).toEqual([
        ' ' + String(assertions) + ' expect() calls',
      ]);
    }
    const initialLint = run('lint-first');
    expect(initialLint.receipt.exitCode).toBe(1);
    expect(initialLint.output).toContain('10 problems (10 errors, 0 warnings)');
    const finalLint = run('lint-second');
    expect(finalLint.receipt.exitCode).toBe(0);
    // Proof: hiding the skipped rule failed despite the original zero exit status.
    expect(finalLint.output).toContain(
      'No cached ProjectGraph is available. The rule will be skipped.',
    );
    const typecheck = run('typecheck');
    expect(typecheck.output).toBe('');
    expect(typecheck.receipt.exitCode).toBe(-9);
    const spec = run('openspec');
    expect(spec.receipt.exitCode).toBe(0);
    expect(JSON.parse(spec.output)).toMatchObject({
      items: [{ id: change, valid: true, issues: [] }],
      summary: { totals: { items: 1, passed: 1, failed: 0 } },
    });
    const hooks = run('hooks-precommit');
    expect(hooks.receipt.exitCode).toBe(0);
    expect(hooks.output).toContain('"status":"inactive","certified":false');
    expect(identity.digest('hex')).toBe(
      '4b85661d3906663abda71e78f65bded33dfefd03cd1d2990ca93336029b8514f',
    );
  }
});

test('byte census evidence pairs 26 watched faults and six final checks with original transcripts', () => {
  const change = 'automatic-trusted-activation';
  const evidence = 'evidence/retained-byte-census-2026-10-17/';
  const path = `openspec/changes/${change}/verify.md`;
  checkReceiptLinks(path, change, 'Byte census receipts', [
    {
      section: {
        headings: [
          'Verification plan and design evidence',
          'Retained TypeScript source review successor — 2026-10-17',
          '2026-10-17 retained source byte-read census (.3e4a)',
        ],
        occurrence: 1,
      },
      label: 'Byte census receipts',
      url: evidence,
    },
  ]);
  const faultManifest = processMeter
    .and({
      fault: /^[a-z][a-z0-9-]+$/,
      testPattern: 'string > 0',
      watchedFailure: 'true',
      exitCode: '1',
    })
    .array();
  const source =
    'apps/twilight-structure/twilight-dash/cli/src/activation/review-typescript-source.test.ts';
  const mount =
    'apps/twilight-structure/twilight-dash/cli/src/activation/review-typescript.test.ts';
  for (const report of reportPaths(path, change)) {
    const { read, run, identity } = archivedProcessPacket(join(root, dirname(report), evidence));
    const faults = faultManifest.assert(JSON.parse(read('faults.json')));
    expect(new Set(faults.map(({ fault }) => fault)).size).toBe(26);
    expect(faults).toHaveLength(26);
    for (const { fault, testPattern, watchedFailure, ...declared } of faults) {
      expect(watchedFailure).toBe(true);
      const { output, receipt } = run(fault);
      expect(receipt).toEqual(declared);
      const suite = receipt.command[2];
      expect([source, mount]).toContain(suite);
      expect(receipt.command).toEqual(['bun', 'test', suite, '--test-name-pattern', testPattern]);
      const failures = [...output.matchAll(/^\(fail\) (.+)$/gm)].map((match) => match[1]);
      expect(failures.length).toBeGreaterThan(0);
      const passes = output.match(/^\(pass\) /gm)?.length ?? 0;
      expectArchivedBunRun(output, suite, passes, failures.length);
      for (const failure of failures) expect(failure).toMatch(new RegExp(testPattern));
    }
    expect(Math.max(...faults.map(({ peakProcessTreeKiB }) => peakProcessTreeKiB))).toBe(382120);
    for (const [name, suite, passes, assertions] of [
      ['source-restored-final', source, 93, 356],
      ['mount-restored-final', mount, 21, 329],
    ] as const) {
      const { output, receipt } = run(name);
      expect(receipt.command).toEqual(['bun', 'test', suite]);
      expect(receipt.exitCode).toBe(0);
      expectArchivedBunRun(output, suite, passes, 0);
      expect(output.match(/^\(fail\) /gm)).toBeNull();
      expect(output.match(/^ +\d+ expect\(\) calls$/gm)).toEqual([
        ' ' + String(assertions) + ' expect() calls',
      ]);
    }
    for (const [name, exit] of [
      ['type-lib-final', 0],
      ['type-mount-tests-final', 0],
      ['type-spec', 1],
    ] as const) {
      const { output, receipt } = run(name);
      expect(receipt.command.slice(0, 4)).toEqual(['bunx', '--no-install', 'tsc', '--noEmit']);
      // Proof: reporting a successful broad check failed with its original errors still present.
      expect(receipt.exitCode).toBe(exit);
      if (exit === 0) expect(output).toBe('');
      else expect(output).toMatch(/\.test\.ts\(318,31\): error TS2345/);
    }
    const spec = run('openspec-final');
    expect(spec.receipt.command.slice(1)).toEqual(['validate', '--all', '--json']);
    expect(spec.receipt.exitCode).toBe(0);
    expect(JSON.parse(spec.output)).toMatchObject({
      summary: { totals: { items: 241, passed: 241, failed: 0 } },
    });
    // Proof: substituting the identity failure for the record failure preserved the case and
    // totals and failed the capture identity check.
    expect(identity.digest('hex')).toBe(
      '2dda9556dd0310c3be23f7cbc49ccb4155fbc5973a01b8ef927b85931e7941a3',
    );
  }
});

test('budget review findings retain complete original tables and section order', async () => {
  const { gfmTableFromMarkdown } = await import('mdast-util-gfm-table');
  const { gfmTable } = await import('micromark-extension-gfm-table');
  const revision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  const change = 'wbs-measure-budgets';
  const path = `openspec/changes/${change}/verify.md`;
  const prefix = 'Recorded budget review findings';
  const [header, ...rows] = readFileSync(
    join(root, 'tools/tool-devsync/fixtures/wbs-measure-review-tables.tsv'),
    'utf8',
  )
    .trimEnd()
    .split('\n');
  expect(header).toBe('pr\tstart_line\tend_line\tfindings\tsha256');
  const entries = rows.map((row) => row.split('\t'));
  expect(entries.map(([pr]) => pr)).toEqual(['665', '673', '675', '676', '679', '680', '681']);

  const original = execFileSync(
    'git',
    ['--no-replace-objects', 'cat-file', 'blob', `${revision}:${path}`],
    { cwd: root, encoding: 'utf8' },
  );
  const document = fromMarkdown(original, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
  const sections = reportSections(document);
  const lines = original.split('\n');
  let priorEnd = 0;
  const expected = entries.map((entry) => {
    expect(entry).toHaveLength(5);
    const [pr, start, end, findings, digest] = entry;
    for (const decimal of [start, end, findings]) {
      expect(decimal).toMatch(/^[1-9]\d*$/);
    }
    const first = Number(start);
    const last = Number(end);
    expect(first).toBeGreaterThan(priorEnd);
    const table = document.children.find(
      (block) => block.type === 'table' && block.position?.start.line === first,
    );
    if (table?.type !== 'table') throw new Error(`Missing original review table for PR #${pr}`);
    expect(table.position?.end.line, `PR #${pr} table end`).toBe(last);
    expect(table.children).toHaveLength(Number(findings) + 1);
    const columns = table.children[0].children.map((cell) => headingText(cell));
    expect(columns.slice(0, 2)).toEqual(['Finding', 'Fix']);
    expect(columns[2]).toMatch(/^Proof\b/);
    expect(columns).toHaveLength(3);
    priorEnd = last;
    expect(
      createHash('sha256')
        .update(lines.slice(first - 1, last).join('\n'))
        .digest('hex'),
    ).toBe(digest);
    return {
      section: sections.get(first),
      label: `${prefix} (PR #${pr})`,
      url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${start}-L${end}`,
    };
  });
  checkReceiptLinks(path, change, prefix, expected);
});

test('the retained TypeScript owner report links to the exact compiler faults and restored check', () => {
  const change = 'automatic-trusted-activation';
  const evidence = 'evidence/retained-typescript-owner-2026-10-17/';
  const path = `openspec/changes/${change}/verify.md`;
  const section = {
    headings: [
      'Verification plan and design evidence',
      '2026-10-17 exact-owner successful TypeScript extraction (.3e5a)',
    ],
    occurrence: 1,
  };
  const receipts = [
    { name: 'fault-opaque-brand', rows: [293], peak: 434960 },
    { name: 'fault-readonly-type', rows: [301, 303, 308], peak: 436756 },
    { name: 'typecheck-final', rows: [], peak: 434596 },
  ];
  checkReceiptLinks(path, change, 'Compiler owner receipts', [
    { section, label: 'Compiler owner receipts', url: evidence },
  ]);
  for (const report of reportPaths(path, change)) {
    for (const { name, rows, peak } of receipts) {
      const base = join(root, dirname(report), evidence, name + '.log');
      const transcript = readFileSync(base, 'utf8');
      const suite =
        'apps/twilight-structure/twilight-dash/cli/src/activation/review-typescript-owner.test.ts';
      // Proof: moving the brand diagnostic from line 293 to 301 failed this comparison.
      expect(transcript).toBe(
        rows
          .map(
            (row) =>
              `${suite}(${String(row)},3): error TS2578: Unused '@ts-expect-error' directive.\n`,
          )
          .join(''),
      );
      const receipt = type({
        command: 'string[]',
        exitCode: '0 | 1',
        peakProcessTreeKiB: 'number.integer > 0',
        ceilingKiB: '921600',
      }).assert(JSON.parse(readFileSync(base + '.json', 'utf8')));
      expect(receipt.command.slice(0, -1)).toEqual([
        'bunx',
        '--no-install',
        'tsc',
        '--noEmit',
        '-p',
      ]);
      expect(receipt.command.at(-1)).toEndWith(evidence + 'focused-tests.tsconfig.json');
      // Proof: the restored command's recorded exit 1 failed with the same empty stream.
      expect(receipt.exitCode).toBe(rows.length ? 1 : 0);
      expect(receipt.peakProcessTreeKiB).toBe(peak);
    }
  }
});

test('v11 export fault links resolve to the original eleven failed runs', () => {
  const packet = 'cross-project-dependencies';
  const evidence = 'evidence/v11-export/';
  const names = [
    'comparison-scope',
    'drop-certificate',
    'incident-transfer',
    'observation-transaction',
    'optional-evidence',
    'position-ownership',
    'producer-validation',
    'relationship-owner',
    'selected-baseline',
    'stage-boundary',
    'stage-metadata',
  ];
  for (const report of reportPaths(`openspec/changes/${packet}/verify.md`, packet)) {
    const path = join(root, report);
    const urls: string[] = [];
    visit(fromMarkdown(readFileSync(path, 'utf8')), 'link', ({ url }) => {
      if (url.startsWith(evidence) && url.endsWith('.txt')) urls.push(url);
    });
    // Proof: the unlinked report failed this inventory.
    expect(urls.sort()).toEqual(names.map((name) => evidence + name + '.txt'));
    const identity = createHash('sha256');
    for (const url of urls) {
      const bytes = readFileSync(join(dirname(path), url));
      const lines = bytes.toString().trimEnd().split(/\r?\n/);
      expect(lines[0]).toMatch(/^bun test v\d/);
      expect(lines.at(-1)).toBe('exit=1');
      expect(lines.filter((line) => line.startsWith('(fail) '))).toHaveLength(1);
      expect(lines.filter((line) => /^\s+\d+ fail$/.test(line))).toEqual([' 1 fail']);
      expect(lines.at(-3)).toMatch(/^Ran \d+ tests? across 1 file\./);
      identity.update(basename(url)).update('\0').update(bytes).update('\0');
    }
    // Proof: substituting the stage-metadata run for comparison-scope preserved the counts but changed the digest.
    expect(identity.digest('hex')).toBe(
      'c96d84ac2e235fcac690f4b139477b5d68a450586612a440c7a8d5ce6c513581',
    );
  }
});

test('Test Axes checkpoint links preserve complete tables in their original sections', async () => {
  const { gfmTableFromMarkdown } = await import('mdast-util-gfm-table');
  const { gfmTable } = await import('micromark-extension-gfm-table');
  const revision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  const change = 'test-axes';
  const path = `openspec/changes/${change}/verify.md`;
  const prefix = 'Recorded Test Axes checkpoint';
  const [header, ...rows] = readFileSync(
    join(root, 'tools/tool-devsync/fixtures/test-axes-checkpoint-tables.tsv'),
    'utf8',
  )
    .trimEnd()
    .split('\n');
  expect(header).toBe('start_line\tend_line\tlabel\trows\tsha256');
  expect(rows).toHaveLength(13);

  const source = execFileSync(
    'git',
    ['--no-replace-objects', 'cat-file', 'blob', `${revision}:${path}`],
    { cwd: root, encoding: 'utf8' },
  );
  const document = fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
  const sections = reportSections(document);
  const lines = source.split('\n');
  let previousEnd = 0;
  const expected = rows.map((row) => {
    const entry = row.split('\t');
    expect(entry).toHaveLength(5);
    const [start, end, label, count, digest] = entry;
    for (const decimal of [start, end, count]) expect(decimal).toMatch(/^[1-9]\d*$/);
    const first = Number(start);
    const last = Number(end);
    expect(first).toBeGreaterThan(previousEnd);
    const table = document.children.find(
      (block) => block.type === 'table' && block.position?.start.line === first,
    );
    if (table?.type !== 'table')
      throw new Error(`Missing original Test Axes table at line ${start}`);
    expect(table.position?.end.line, label).toBe(last);
    expect(table.children).toHaveLength(Number(count) + 1);
    previousEnd = last;
    expect(
      createHash('sha256')
        .update(lines.slice(first - 1, last).join('\n'))
        .digest('hex'),
    ).toBe(digest);
    return {
      section: sections.get(first),
      label: `${prefix} (${label})`,
      url: `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${path}?plain=1#L${start}-L${end}`,
    };
  });
  checkReceiptLinks(path, change, prefix, expected);
});

test('the private optimizer capture pairs each reported fault with the recorded failed cases', () => {
  const expected = {
    'admitting-capture': [
      'keeps isolated connected selections in one borrowed observation without writes',
      'keeps shared connected selections in one borrowed observation without writes',
    ],
    'borrowed-fresh-connection': [
      'borrowed isolated real selection excludes a rival publication until next observation',
    ],
    'later-baseline': [
      'selects actual mixed-engine stages before projection and keeps earlier boundaries detached',
    ],
    'omit-private-binding': [
      'isolated private connected capture returns detached stage without admission',
      'shared private connected capture returns detached stage without admission',
    ],
    'owned-no-transaction': [
      'owned isolated real selection excludes a rival publication until next observation',
    ],
    'skip-final-selection': [
      'selects actual mixed-engine stages before projection and keeps earlier boundaries detached',
    ],
  };
  for (const report of reportPaths(
    'openspec/changes/cross-project-dependencies/verify.md',
    'cross-project-dependencies',
  )) {
    const directory = join(root, dirname(report), 'evidence/task-7-slice1-capture-proofs');
    const names = [...new Bun.Glob('optimizer-negative-*.log').scanSync({ cwd: directory })].sort();
    expect(names).toEqual(
      Object.keys(expected)
        .map((fault) => 'optimizer-negative-' + fault + '.log')
        .sort(),
    );
    for (const [fault, failures] of Object.entries(expected)) {
      const text = readFileSync(join(directory, 'optimizer-negative-' + fault + '.log'), 'utf8');
      const named = [...text.matchAll(/^\(fail\) (.+?) \[[\d.]+ms\]$/gm)].map((match) => match[1]);
      // Proof: substituting the owned-selection case name failed with the same failure count.
      expect(named, fault).toEqual(failures);
      expect(text.match(/^ +\d+ fail$/gm)).toEqual([' ' + String(failures.length) + ' fail']);
    }
    for (const [suite, count] of [
      ['boundaries', 15],
      ['focused', 241],
      ['mounted', 121],
    ] as const) {
      const text = readFileSync(join(directory, 'optimizer-final-' + suite + '.log'), 'utf8');
      // Proof: marking one recorded pass skipped failed with the original green summary intact.
      expect(text.match(/^\(pass\) /gm)).toHaveLength(count);
      expect(text.match(/^ +\d+ pass$/gm)).toEqual([' ' + String(count) + ' pass']);
      expect(text.match(/^ +\d+ fail$/gm)).toEqual([' 0 fail']);
      expect(text).not.toMatch(/^\(fail\)/m);
    }
    const reportSummary: unknown = JSON.parse(
      readFileSync(join(directory, 'optimizer-final-openspec.log'), 'utf8'),
    );
    // Proof: changing 250 items to 249 under changes failed with the aggregate still at 268.
    expect(reportSummary).toMatchObject({
      summary: {
        totals: { items: 268, passed: 268, failed: 0 },
        byType: {
          change: { items: 250, passed: 250, failed: 0 },
          spec: { items: 18, passed: 18, failed: 0 },
        },
      },
    });
    expect(reportSummary).not.toHaveProperty('items');
  }
});

test('recorded fault matrices retain their failure totals and first named case', () => {
  const matrix = [
    '| Fault | Failing tests | First failing test |',
    '| --- | --- | --- |',
    '| `disabled-a` | 1 | refuses a stale result |',
    '| `disabled-b` | 12 | refuses an empty result |',
  ].join('\n');
  const tables = historicalFaultTables(matrix);
  expect(tables).toHaveLength(1);
  expect(tables[0].rows.map(({ fault, observed, test }) => [fault, observed, test])).toEqual([
    ['`disabled-a`', '1', 'refuses a stale result'],
    ['`disabled-b`', '12', 'refuses an empty result'],
  ]);
  // Proof: removing the positive-integer check accepted a recorded zero-failure mutation.
  for (const total of ['0', '1.5', 'one', '01']) {
    expect(historicalFaultTables(matrix.replace('| 12 |', `| ${total} |`))).toEqual([]);
  }
  expect(historicalFaultTables(matrix.replace('Failing tests', 'Result'))).toEqual([]);

  const reader = matrix
    .split('\n')
    .map((line) => line.replace(/ \| [^|]+ \|$/, ' |'))
    .join('\n')
    .replace('| 1 |', '| `names a missing blob` |')
    .replace('| 12 |', '| `names a short read` |');
  expect(historicalFaultTables(reader)[0].rows.map(({ observed }) => observed)).toEqual([
    '`names a missing blob`',
    '`names a short read`',
  ]);
  const scenarios = reader.replace('Failing tests', 'Observed failing scenario assertion');
  expect(historicalFaultTables(scenarios)).toHaveLength(1);
});

test('recorded verification excerpts retain complete blocks under their original headings', () => {
  const revision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
  const prefix = 'Recorded verification excerpt ';
  const [header, ...lines] = readFileSync(
    join(root, 'tools/tool-devsync/fixtures/recorded-verification-excerpts.tsv'),
    'utf8',
  )
    .trimEnd()
    .split('\n');
  expect(header).toBe('change\tstart_line\tend_line\tlabel\tsource_sha256');
  expect(lines).toHaveLength(20);
  const reports = new Map<string, string[][]>();
  for (const line of lines) {
    const entry = line.split('\t');
    const [change] = entry;
    const entries = reports.get(change);
    if (entries) entries.push(entry);
    else reports.set(change, [entry]);
  }
  expect(reports.size).toBe(3);
  for (const [change, excerpts] of reports) {
    expect(change).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    const path = 'openspec/changes/' + change + '/verify.md';
    const original = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', revision + ':' + path],
      { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    );
    const document = fromMarkdown(original);
    const sections = reportSections(document);
    const sourceLines = original.split('\n');
    let prior = 0;
    const expected = excerpts.map((entry) => {
      expect(entry).toHaveLength(5);
      const [, firstText, lastText, label, digest] = entry;
      expect(firstText).toMatch(/^[1-9]\d*$/);
      expect(lastText).toMatch(/^[1-9]\d*$/);
      expect(label.trim()).toBe(label);
      expect(label).not.toBe('');
      const first = Number(firstText);
      const last = Number(lastText);
      expect(first).toBeGreaterThan(prior);
      expect(last).toBeGreaterThanOrEqual(first);
      prior = last;
      const blocks = document.children.filter(
        ({ position }) => position && position.start.line <= last && position.end.line >= first,
      );
      expect(blocks.at(0)?.position?.start.line).toBe(first);
      expect(blocks.at(-1)?.position?.end.line).toBe(last);
      expect(blocks.every(({ type: kind }) => kind !== 'heading')).toBe(true);
      const source = sourceLines.slice(first - 1, last).join('\n');
      expect(createHash('sha256').update(source).digest('hex')).toBe(digest);
      const section = sections.get(first);
      expect(section).toBeDefined();
      expect(sections.get(last)).toEqual(section);
      return {
        section,
        label: prefix + '(' + label + ')',
        url:
          'https://github.com/Prosperous-Unification/puni-00/blob/' +
          revision +
          '/' +
          path +
          '?plain=1#L' +
          firstText +
          '-L' +
          lastText,
      };
    });
    checkReceiptLinks(path, change, prefix, expected);
  }
});

test('fault matrices keep the exact failing assertion, restored run and source digest', () => {
  const hash = 'a'.repeat(64);
  const hashed = [
    '| Independently omitted check | Exact Bun test pattern | Exit | Mutated source SHA-256 |',
    '| --- | --- | --- | --- |',
    '| `fixture` | `rejects a missing input$` | 1 (RED) | `' + hash + '` |',
  ].join('\n');
  const restored = [
    '| Fault injected into production path | Watched RED | Same assertion restored GREEN |',
    '| --- | --- | --- |',
    '| `fixture` | `negative.log`: missing input accepted | `restored.log`: missing input refused |',
  ].join('\n');
  const tables = historicalFaultTables(hashed + '\n\n' + restored);
  expect(tables).toHaveLength(2);
  expect(tables[0].rows[0]).toMatchObject({
    fault: '`fixture`',
    test: '`rejects a missing input$`',
    observed: '1 (RED)',
    cells: { 'mutated source sha-256': '`' + hash + '`' },
  });
  // Proof: mapping the restored GREEN to the observed failure changed the reported outcome.
  expect(tables[1].rows[0].observed).toBe('`negative.log`: missing input accepted');
  expect(tables[1].rows[0].cells).toEqual({
    'fault injected into production path': '`fixture`',
    'watched red': '`negative.log`: missing input accepted',
    'same assertion restored green': '`restored.log`: missing input refused',
  });
  // Proof: deleting either guard accepted the replaced exit or malformed recorded digest.
  expect(historicalFaultTables(hashed.replace('1 (RED)', '0 (GREEN)'))).toEqual([]);
  expect(historicalFaultTables(hashed.replace(hash, '0'.repeat(63)))).toEqual([]);
  expect(historicalFaultTables(hashed.replace('Exact Bun test pattern', 'Planned test'))).toEqual(
    [],
  );
});

for (const { change, fixture, name, prefix, tableCount, rowCount } of [
  {
    change: 'share-people-across-projects',
    fixture: 'shared-people',
    name: 'shared-people',
    prefix: 'Shared-people verification',
    tableCount: 57,
    rowCount: 488,
  },
  {
    change: 'organization-ownership-and-access',
    name: 'organization access',
    prefix: 'Verification evidence',
    tableCount: 73,
    rowCount: 655,
  },
  {
    change: 'twilight-agentic-workflows',
    name: 'Twilight workflows',
    prefix: 'Verification evidence',
    tableCount: 12,
    rowCount: 60,
  },
]) {
  test(`${name} verification links preserve each complete recorded table in its original section`, async () => {
    const path = `openspec/changes/${change}/verify.md`;
    const sourceRevision = '6db46bae81162f9d9aaa9f30b3205d6357e25f80';
    const original = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', sourceRevision + ':' + path],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
    const { gfmTable } = await import('micromark-extension-gfm-table');
    const { gfmTableFromMarkdown } = await import('mdast-util-gfm-table');
    const document = fromMarkdown(original, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    });
    const sections = reportSections(document);
    const tables = new Map(
      document.children.flatMap((node) =>
        node.type === 'table' && node.position ? ([[node.position.start.line, node]] as const) : [],
      ),
    );
    const [header, ...ranges] = readFileSync(
      join(root, `tools/tool-devsync/fixtures/${fixture ?? change}-verification-tables.tsv`),
      'utf8',
    )
      .trimEnd()
      .split('\n');
    expect(header).toBe('start_line\tend_line\trows\tkind\tsource_sha256');
    expect(ranges).toHaveLength(tableCount);
    let last = 0;
    let rows = 0;
    const expected = ranges.map((range) => {
      const columns = range.split('\t');
      expect(columns).toHaveLength(5);
      const [firstText, lastText, countText, kind, checksum] = columns;
      for (const value of [firstText, lastText, countText]) expect(value).toMatch(/^[1-9]\d*$/);
      const [first, endLine, count] = [firstText, lastText, countText].map(Number);
      expect(first).toBeGreaterThan(last);
      last = endLine;
      expect(kind).toMatch(/^(checks|faults)$/);
      const table = tables.get(first);
      if (!table?.position)
        throw new Error(`Missing original ${name} evidence table at line ${firstText}`);
      const { start, end } = table.position;
      expect(end.line).toBe(endLine);
      expect(table.children).toHaveLength(count + 1);
      expect(
        createHash('sha256').update(original.slice(start.offset, end.offset)).digest('hex'),
      ).toBe(checksum);
      const section = sections.get(first);
      expect(section).toBeDefined();
      rows += count;
      return {
        section,
        label: `${prefix} (${kind}, ${countText} rows)`,
        url: `https://github.com/Prosperous-Unification/puni-00/blob/${sourceRevision}/${path}?plain=1#L${firstText}-L${lastText}`,
      };
    });
    expect(rows).toBe(rowCount);
    checkReceiptLinks(path, change, prefix + ' ', expected);
  });
}
