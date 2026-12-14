import type { TableCell } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

const markdown = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const injected =
  /^(?:deliberate one-at-a-time fault|injected fault|(?:r5 )?fault(?: injected)?(?: \(watched(?: \d{4}-\d{2}-\d{2})?\))?)$/i;
const observed =
  /^(?:result|watched failure|failing tests|observed failing scenario assertion|observed(?: (?:result|test failure|failing test|failure|negative|red|(?:focused )?production-(?:path|cli) failure))?)$/i;
const testColumn =
  /^(?:named test|first failing test|production-path test|test that observed (?:it|the failure))$/i;
const contextColumn = /^(?:#|id|proof|boundary|(?:check|guard)(?: \(file(?::line)?\))?)$/i;

const matrixFields = new Map<string, readonly [fault: string, outcome: string, test?: string]>([
  [
    'injected fault|command selector on `bun test libs/wbs/adapters/store-sqlite/src/connected-optimization-cache.db.test.ts -t`|observed refusal of the fault',
    [
      'injected fault',
      'observed refusal of the fault',
      'command selector on `bun test libs/wbs/adapters/store-sqlite/src/connected-optimization-cache.db.test.ts -t`',
    ],
  ],
  ['injected fault|pattern|observed failure', ['injected fault', 'observed failure', 'pattern']],
  ['injected fault|observed failed assertion', ['injected fault', 'observed failed assertion']],
  ['fault|command/test|observed failure', ['fault', 'observed failure', 'command/test']],
  [
    'source fault|selected real-path observation',
    ['source fault', 'selected real-path observation'],
  ],
  [
    'independent injected production fault|watched failure before restoration',
    ['independent injected production fault', 'watched failure before restoration'],
  ],
  ['injected reader fault|observed failure', ['injected reader fault', 'observed failure']],
  ['fault|observed mounted failure', ['fault', 'observed mounted failure']],
  [
    'injected fault|observed failing production primitive test',
    ['injected fault', 'observed failing production primitive test'],
  ],
  ['injected fault|observed failing path|evidence', ['injected fault', 'observed failing path']],
  [
    'fault injected into production|matching mounted test filter|observed failure',
    ['fault injected into production', 'observed failure', 'matching mounted test filter'],
  ],
  ['fault|selected mounted observation', ['fault', 'selected mounted observation']],
  [
    'production fault|observed mounted assertion',
    ['production fault', 'observed mounted assertion'],
  ],
  [
    'fault name|injected production fault|observed failure',
    ['injected production fault', 'observed failure'],
  ],
  ['fault|observed assertion', ['fault', 'observed assertion']],
  [
    'injected fault|observed mounted negative|evidence',
    ['injected fault', 'observed mounted negative'],
  ],
  ['injected fault|observed assertion|outcome', ['injected fault', 'observed assertion']],
  ['boundary / injected fault|observed proof', ['boundary / injected fault', 'observed proof']],
  [
    'boundary / fault family|observed evidence and scope',
    ['boundary / fault family', 'observed evidence and scope'],
  ],
  ['guard/dependency group|caught faults', ['guard/dependency group', 'caught faults']],
  [
    "row|fault|named failing test|observed|evidence (basenames, first attempt's evidence directory unless said)",
    ['fault', 'observed', 'named failing test'],
  ],
  ['row|fault|named failing test|observed|evidence', ['fault', 'observed', 'named failing test']],
  [
    'row|fault|command or assertion that observed it|observed|evidence',
    ['fault', 'observed', 'command or assertion that observed it'],
  ],
  [
    'fault injected|named negative observed with the fault',
    ['fault injected', 'named negative observed with the fault'],
  ],
  [
    'additional injected fault|named negative observed with the fault',
    ['additional injected fault', 'named negative observed with the fault'],
  ],
  [
    'disabled guard|named test fragment|observed fault under mutant',
    ['disabled guard', 'observed fault under mutant', 'named test fragment'],
  ],
  [
    'disabled guard|production test|observed fault',
    ['disabled guard', 'observed fault', 'production test'],
  ],
  [
    'isolated fault|named cli assertion observed',
    ['isolated fault', 'named cli assertion observed'],
  ],
  ['fault|named browser failure|external evidence', ['fault', 'named browser failure']],
  [
    'injected fault|observed production test failure',
    ['injected fault', 'observed production test failure'],
  ],
  [
    'injected fault|observed production assertion',
    ['injected fault', 'observed production assertion'],
  ],
  [
    'injected guard, output or dependency fault|observed production assertion',
    ['injected guard, output or dependency fault', 'observed production assertion'],
  ],
  [
    'fault|observed production assertion failure',
    ['fault', 'observed production assertion failure'],
  ],
  [
    'removed guard|injected production dependency fault / observed failure',
    ['removed guard', 'injected production dependency fault / observed failure'],
  ],
  [
    'injected production fault|observed failing test|evidence',
    ['injected production fault', 'observed failing test', 'observed failing test'],
  ],
  ['watch faults|observed assertion', ['watch faults', 'observed assertion']],
  [
    'injected fault|required production-consumer assertion observed failing',
    ['injected fault', 'required production-consumer assertion observed failing'],
  ],
  [
    'guard|injected fault|observed production test|observation',
    ['guard', 'observation', 'observed production test'],
  ],
  ['injected fault|observed assertion', ['injected fault', 'observed assertion']],
  [
    'injected fault|observed production assertion failure',
    ['injected fault', 'observed production assertion failure'],
  ],
  [
    'injected production fault|failing cli test selection',
    ['injected production fault', 'failing cli test selection', 'failing cli test selection'],
  ],
  [
    'independently omitted check|exact bun test pattern|exit|mutated source sha-256',
    ['independently omitted check', 'exit', 'exact bun test pattern'],
  ],
  [
    'fault|named failing observation when the production guard was omitted',
    ['fault', 'named failing observation when the production guard was omitted'],
  ],
  ['fault|removed/broken production condition|observed red', ['fault', 'observed red']],
  [
    'fault injected into production path|watched red|same assertion restored green',
    ['fault injected into production path', 'watched red'],
  ],
  [
    'watched production fault|red log and decisive observation',
    ['watched production fault', 'red log and decisive observation'],
  ],
  [
    'watched production fault|red log and actual failed assertion|restored green log',
    ['watched production fault', 'red log and actual failed assertion'],
  ],
  ['fault|observed production-path negative', ['fault', 'observed production-path negative']],
  ['slice|injected fault|observed failure', ['injected fault', 'observed failure']],
  ['check|fault injected|observed failure|watched', ['fault injected', 'observed failure']],
  [
    'proof|injected fault|named test|observed failure|evidence in attempt `020-7-backend-startup.d.20260920t161533z`',
    ['injected fault', 'observed failure', 'named test'],
  ],
]);

function spelling(source: string, cell: TableCell): string {
  const first = cell.children.at(0);
  const last = cell.children.at(-1);
  if (!first || !last) return '';
  const lo = first.position?.start.offset;
  const hi = last.position?.end.offset;
  if (lo === undefined || hi === undefined)
    throw new Error('Missing position for fault table cell');
  return source.slice(lo, hi);
}

/** Read literal cells from complete, top-level GFM fault tables. Line numbers address the source blob. */
export function historicalFaultTables(source: string) {
  const tables = [];
  for (const node of fromMarkdown(source, markdown).children) {
    if (node.type !== 'table' || !node.position) continue;
    const [header, ...body] = node.children;
    if (!body.length) continue;
    const columns = header.children.map((cell) => spelling(source, cell).toLowerCase());
    const matrix = matrixFields.get(columns.join('|'));
    const faults = columns.filter((name) => injected.test(name));
    const outcomes = columns.filter((name) => observed.test(name));
    const tests = columns.filter((name) => testColumn.test(name));
    const [fault, outcome, test] = matrix ?? [faults[0], outcomes[0], tests[0]];
    const counted = test === 'first failing test';
    if (
      !matrix &&
      (faults.length !== 1 ||
        outcomes.length !== 1 ||
        tests.length > 1 ||
        (counted && outcome !== 'failing tests') ||
        new Set(columns).size !== columns.length ||
        columns.some(
          (name) =>
            !injected.test(name) &&
            !observed.test(name) &&
            !testColumn.test(name) &&
            !contextColumn.test(name),
        ))
    )
      continue;
    const rows = body.flatMap((row) => {
      if (
        !row.position ||
        row.position.start.line !== row.position.end.line ||
        row.children.length !== columns.length
      )
        return [];
      const values = row.children.map((cell) => spelling(source, cell));
      if (values.some((value) => !value)) return [];
      const cells = Object.fromEntries(columns.map((key, column) => [key, values[column]]));
      if (counted && !/^[1-9][0-9]*$/.test(cells[outcome])) return [];
      if (
        'mutated source sha-256' in cells &&
        (cells[outcome] !== '1 (RED)' || !/^`[0-9a-f]{64}`$/.test(cells['mutated source sha-256']))
      )
        return [];
      return [
        {
          line: row.position.start.line,
          fault: cells[fault],
          observed: cells[outcome],
          test: test ? cells[test] : null,
          cells,
        },
      ];
    });
    if (rows.length === body.length) tables.push({ position: node.position, rows });
  }
  return tables;
}
