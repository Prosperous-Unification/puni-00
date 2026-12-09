import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { visitBlobs } from './blob-lines.mjs';

const rows = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.split('\t'))
  .filter(([, snapshot, , mode]) => snapshot === 'baseline' && mode.startsWith('100'));

function normalize(lines) {
  const nonempty = lines.filter((line) => line.trim());
  const indentation = nonempty.reduce(
    (width, line) => Math.min(width, line.match(/^ */)[0].length),
    Infinity,
  );
  return lines.map((line) => (line.trim() ? line.slice(indentation) : '')).join('\n');
}
function key(lines, start) {
  return [lines[start], lines[start + 1], lines[start + 2]]
    .map((line) => line.trimStart())
    .join('\n');
}

const prefixes = new Map();
let inspected = 0;
visitBlobs(
  rows.filter(([, , path]) => /\.md$/i.test(path)),
  (path, lines) => {
    visit(fromMarkdown(lines.join('\n')), 'code', (node) => {
      const start = node.position?.start.line,
        end = node.position?.end.line;
      if (!start || !end) throw Error('Code node missing position: ' + path);
      const opener = /^(?:[ \t>]*)(?:[-+*] |\d+[.)] )?([\x60~]{3,})/.exec(lines[start - 1]);
      if (!opener || !lines[end - 1].trim().replace(/^>\s*/, '').startsWith(opener[1])) return;
      const block = node.value.split('\n');
      while (block.length && !block[0].trim()) block.shift();
      while (block.length && !block.at(-1).trim()) block.pop();
      if (block.filter((line) => /[a-zA-Z0-9]/.test(line)).length < 3) return;
      const prefix = key(block, 0);
      if (!prefixes.has(prefix)) prefixes.set(prefix, []);
      prefixes.get(prefix).push({
        path,
        start,
        end,
        size: block.length,
        language: node.lang ?? '',
        body: normalize(block),
        owners: [],
      });
      inspected++;
    });
  },
);
const sourcePaths = rows.filter(
  ([, , path]) =>
    !/(?:^|\/)(?:docs|openspec|evidence|fixtures?|__fixtures__|node_modules)(?:\/|$)|^\.(?:claude|agents|scratch|superpowers)\/|^experiments\//.test(
      path,
    ) &&
    (/\.(?:[cm]?[jt]sx?|css|sql|py|sh|bash|yml|yaml|json|toml|tf|html|j2|tmpl|service|timer|go|rs|c|h|hcl)$/.test(
      path,
    ) ||
      /(?:^|\/)(?:Dockerfile|Containerfile)$|^bin\/[^.]+$/.test(path)),
);
visitBlobs(sourcePaths, (path, lines) => {
  for (let index = 0; index + 2 < lines.length; index++) {
    const candidates = prefixes.get(key(lines, index));
    if (!candidates) continue;
    for (const block of candidates) {
      if (
        index + block.size > lines.length ||
        normalize(lines.slice(index, index + block.size)) !== block.body
      )
        continue;
      block.owners.push(path + ':' + (index + 1) + '-' + (index + block.size));
    }
  }
});
const matches = [...prefixes.values()]
  .flat()
  .filter((b) => b.owners.length)
  .sort((a, b) => a.path.localeCompare(b.path) || a.start - b.start);
const target = process.argv[2];
if (!target) throw Error('Pass output TSV path');
const decisions = new Map(
  readFileSync(resolve(import.meta.dir, 'fence-reviews.tsv'), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((row) => row.split('\t'))
    .map(([path, first, decision]) => [path + ':' + first, decision]),
);
const output = [
  'path\topen_line\tclose_line\tlanguage\tlines\tmatch_sites\tsource_blob_locations\tdisposition',
];
for (const b of matches) {
  let disposition = decisions.get(b.path + ':' + b.start);
  if (!disposition) {
    if (
      /^openspec\/changes\/archive\/|(?:^|\/)evidence(?:-|\/)|^\.superpowers\/|^\.scratch\//.test(
        b.path,
      )
    )
      disposition = 'historical evidence or archived change';
    else if (/^docs\/superpowers\/(plans|specs)\/|^docs\/plans\/|^docs\/refactoring\//.test(b.path))
      disposition = 'dated plan or design record';
    else if (/^openspec\/changes\//.test(b.path))
      disposition = 'change artifact; preserve planning and acceptance record';
    else if (/^\.agents\/|^\.claude\/|^openspec\/schemas\//.test(b.path))
      disposition = 'skill or schema input';
    else if (/^docs\/adr\//.test(b.path)) disposition = 'architectural decision record';
    else disposition = 'review';
  }
  output.push(
    [
      b.path,
      b.start,
      b.end,
      b.language,
      b.size,
      b.owners.length,
      b.owners.join(' | '),
      disposition,
    ].join('\t'),
  );
}
writeFileSync(target, output.join('\n') + '\n');
console.log(
  JSON.stringify({
    markdown: rows.filter((r) => r[2].endsWith('.md')).length,
    examinedFences: inspected,
    sourceFiles: sourcePaths.length,
    matchedFences: matches.length,
    dispositions: Object.fromEntries(
      [...new Set(output.slice(1).map((line) => line.split('\t').at(-1)))].map((d) => [
        d,
        output.slice(1).filter((s) => s.endsWith('\t' + d)).length,
      ]),
    ),
  }),
);
