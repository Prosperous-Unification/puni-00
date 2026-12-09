import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { visitBlobs } from './blob-lines.mjs';

const at = (path) => join(import.meta.dir, path);
const files = readFileSync(at('files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const baseline = files.filter(([, snapshot]) => snapshot === 'baseline');
const sources = baseline.filter(
  ([, , path]) =>
    /^(?:apps|libs|tools|bin)\//.test(path) &&
    /\.(?:[cm]?[jt]sx?|sql)$/.test(path) &&
    !/\/(__tests__|fixtures|evidence)\/|\.(test|spec)\./.test(path),
);
const baselineClaims = gunzipSync(readFileSync(at('claims.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1);
const matches = new Map();
for (const line of baselineClaims) {
  const [id, first, last, low, high, label, , owner] = line.split('\t');
  if (label !== 'R' || files[Number(id) - 1][1] !== 'baseline') continue;
  if (first !== last) throw Error('Expected a single source line at ' + id + ':' + low);
  if (!matches.has(id)) matches.set(id, []);
  matches.get(id).push({ line: Number(first), span: id + ':' + low + '-' + high, owner });
}
const byPath = new Map(baseline.map((file) => [file[2], file]));
const literals = new Map();
const observations = [];
visitBlobs(
  baseline.filter(([id]) => matches.has(id)),
  (path, lines) => {
    const [id, , , , , , role] = byPath.get(path);
    const code = new Set();
    if (path.endsWith('.md'))
      visit(fromMarkdown(lines.join('\n')), 'code', (node) => {
        for (let i = node.position.start.line; i <= node.position.end.line; i++) code.add(i);
      });
    for (const match of matches.get(id)) {
      const literal = lines[match.line - 1].trim();
      if (!literals.has(literal)) literals.set(literal, { paths: 0, first: undefined });
      const context = !path.endsWith('.md')
        ? role
        : code.has(match.line)
          ? 'markdown-code-block'
          : 'markdown-outside-code-block';
      observations.push({ ...match, context, literal });
    }
  },
);
visitBlobs(sources, (path, lines) => {
  const seen = new Set();
  for (const [i, line] of lines.entries()) {
    const literal = line.trim();
    const reading = literals.get(literal);
    if (!reading || seen.has(literal)) continue;
    reading.first ??= byPath.get(path)[0] + ':' + (i + 1);
    reading.paths++;
    seen.add(literal);
  }
});
const output = ['span\tcontext\tmatching_source_files\tfirst_owner'];
const counts = {};
for (const { span, context, owner, literal } of observations) {
  const { paths, first } = literals.get(literal);
  if (!paths || first !== owner) throw Error('First implementation owner differs at ' + span);
  output.push([span, context, paths, owner].join('\t'));
  counts[context] ??= { spans: 0, multipleSources: 0 };
  counts[context].spans++;
  if (paths > 1) counts[context].multipleSources++;
}
const ledger = output.join('\n') + '\n';
const [mode, alternate] = process.argv.slice(2);
const destination = alternate ?? at('source-line-context.tsv.gz');
if (mode === '--verify') {
  if (gunzipSync(readFileSync(destination)).toString() !== ledger)
    throw Error('Source-line context ledger differs');
} else if (mode === undefined) writeFileSync(destination, gzipSync(ledger));
else throw Error('Usage: source-line-context.mjs [--verify [ledger]]');
console.log(
  JSON.stringify({ sourceFiles: sources.length, distinctLiterals: literals.size, counts }),
);
