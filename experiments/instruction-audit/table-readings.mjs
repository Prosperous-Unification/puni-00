import assert from 'node:assert/strict';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import { visitBlobs } from './blob-lines.mjs';

const dir = import.meta.dir;
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const labels = new Set(
  'action|area|artifact|axis|base|basis|boundary|capability|case|category|change|check|class|code|column|command|component|condition|constraint|count|criterion|date|decision|description|disposition|duration|effect|endpoint|error|event|evidence|exit|expected|fact|failure|fault|field|file|files|finding|fix|flow|formula|function|guard|high|id|impact|input|invariant|issue|item|key|kind|label|limit|line|location|low|method|metric|mode|module|name|need|notes|observation|observed|observed failure|observed output|observed result|operation|order|outcome|output|owner|package|parameter|path|phase|point|priority|project|proof|property|quantity|question|reason|reference|requirement|resource|responsibility|result|risk|role|route|rule|scenario|scope|service|severity|signal|slice|source|stage|state|status|step|suite|surface|target|task|test|tests|time|type|unit|value|verdict|version|what|where|why|#'.split(
    '|',
  ),
);
const counts =
  /(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+) (?:pass(?:ed)?|fail(?:ed)?|skipped|filtered(?: out)?|tests?|files?|projects?|targets?|assertions?|warnings?|errors?|expect\(\) calls)/
    .source;
const scalar = `(?:pass(?:ed)?|fail(?:ed)?|clean|ok|exit(?: code)? [0-9]+|${counts}|[0-9]+(?:\\.[0-9]+)? ?(?:ms|s|m))`;
const outcome = new RegExp(`^${scalar}(?:[. ,;/()+:-]+${scalar})*[.) ]*$`, 'i');
function scalarContent(node) {
  if (node.type === 'text' || node.type === 'inlineCode') return true;
  return ['strong', 'emphasis'].includes(node.type) && node.children.every(scalarContent);
}
function value(node) {
  return node.value ?? (node.children ?? []).map(value).join('');
}
function classify(source, evidence) {
  const readings = new Map();
  if (!source.includes('|')) return readings;
  const sections = [];
  for (const node of fromMarkdown(source, options).children) {
    if (node.type === 'heading') {
      sections.length = node.depth;
      sections[node.depth - 1] = value(node);
    }
    if (node.type !== 'table') continue;
    const [header, ...body] = node.children;
    const names = header.children.map((cell) => value(cell).trim().toLowerCase());
    const line = header.position.start.line;
    if (
      names.length > 1 &&
      names.every(
        (name, index) =>
          labels.has(name) && header.children[index].children.every((c) => c.type === 'text'),
      )
    ) {
      readings.set(line, ['X', 'GFM column labels', line]);
    }
    if (
      !evidence ||
      ![
        'command|result',
        'command|observed',
        'command|observed output',
        'command|observed result',
      ].includes(names.join('|')) ||
      sections.some((name) =>
        /\b(?:examples?|expected|templates?|planned|proposed|future|hypothetical|to run|still required)\b/i.test(
          name,
        ),
      )
    )
      continue;
    for (const row of body) {
      if (row.children.length !== 2) continue;
      const [command, observed] = row.children;
      if (
        command.children.length !== 1 ||
        command.children[0].type !== 'inlineCode' ||
        !/^(?:[A-Z_][A-Z_0-9]*=[^\s]+ )*(?:bunx?|git|bin\/[\w.-]+|openspec|shellcheck|jq|tsc|prettier|eslint|sqlite3|bash|python3)(?: |$)/.test(
          value(command),
        ) ||
        !observed.children.every(scalarContent) ||
        !outcome.test(value(observed).trim())
      )
        continue;
      readings.set(row.position.start.line, [
        'H',
        'Recorded command and scalar outcome; no execution inferred',
        line,
      ]);
    }
  }
  return readings;
}
const example = '| Command | Result |\n| --- | --- |\n| `bun test` | **2 passed, 0 failed** |';
assert.equal(classify(example, true).get(3)[0], 'H');
for (const invalid of [
  example.replace('0 failed', '0 failed; must rerun'),
  example.replace('2 passed', '2 passed | hidden'),
  example.replace('Result', 'Expected'),
  example.replace('2 passed', '2,,3 passed'),
  example.replace('2 passed', '[2 passed](some-policy.md)'),
  '## Example\n' + example,
  '```\n' + example + '\n```',
]) {
  assert(![...classify(invalid, true).values()].some((r) => r[0] === 'H'));
}
assert(!classify(example, false).has(3));
assert(!classify(example.replace('Command', 'The command must pass'), true).has(1));

const files = readFileSync(join(dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((r) => r[1] === 'baseline' && r[2].endsWith('.md') && r[3].startsWith('100'));
const docs = new Map(files.map((r) => [r[2], r]));
const claims = new Map();
for (const line of gunzipSync(readFileSync(join(dir, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, initial] = line.split('\t');
  if (first !== last || initial !== 'U') continue;
  if (!claims.has(id)) claims.set(id, []);
  claims.get(id).push([+first, start, end]);
}
const records = [
  'file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tscope\towner\tobservation\tclass\tinitial',
];
const totals = { X: 0, H: 0 };
visitBlobs(
  files.filter((r) => claims.has(r[0])),
  (path, lines) => {
    const r = docs.get(path);
    const rows = classify(lines.join('\n'), r[6] === 'evidence-document');
    for (const [line, start, end] of claims.get(r[0])) {
      const match = rows.get(line);
      if (!match) continue;
      const [classification, description, header] = match;
      records.push(
        [
          r[0],
          start,
          end,
          line,
          line,
          'qualified',
          path + '#L' + header,
          description,
          classification,
          'U',
        ].join('\t'),
      );
      totals[classification]++;
    }
  },
);
const contents = records.join('\n') + '\n';
const output = join(dir, 'table-readings.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(output, gzipSync(contents));
else if (process.argv[2] === '--verify')
  assert.equal(gunzipSync(readFileSync(output)).toString(), contents);
else throw Error('Use --write or --verify');
console.log(totals);
