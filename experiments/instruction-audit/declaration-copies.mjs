import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import ts from 'typescript';
import { visit } from 'unist-util-visit';
import { visitBlobs } from './blob-lines.mjs';

const files = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter(([, snapshot, , mode]) => snapshot === 'baseline' && mode.startsWith('100'));
const byPath = new Map(files.map((row) => [row[2], row]));
const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const copies = new Map();
const names = new Set();
const docs = files.filter(([, , path]) => path.endsWith('.md'));
const sources = files.filter(
  ([, , path]) =>
    /^(?:apps|libs|tools)\//.test(path) &&
    /\.tsx?$/.test(path) &&
    !/\.(?:test|spec)\.|\/fixtures\//.test(path),
);

function namedDeclarations(file) {
  return file.statements.filter(
    (node) =>
      node.name &&
      ts.isIdentifier(node.name) &&
      (ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node)),
  );
}

function fingerprint(node, file) {
  const printed = printer.printNode(ts.EmitHint.Unspecified, node, file);
  return createHash('sha256').update(printed).digest('hex');
}

function range(node, file, firstLine) {
  return [node.getStart(file), node.end].map(
    (offset) => firstLine + file.getLineAndCharacterOfPosition(offset).line,
  );
}

// Enumerate plain, top-level fences cheaply. Confirm every reported fence with the Markdown parser below.
let parsed = 0;
visitBlobs(docs, (path, lines) => {
  for (let n = 0; n < lines.length; n++) {
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[n]);
    if (!opening) continue;
    const [, marker, info] = opening;
    if (marker[0] === '`' && info.includes('`')) continue;
    const closing = new RegExp('^ {0,3}' + marker[0] + '{' + marker.length + ',}[ \\t]*$');
    let end = n + 1;
    while (end < lines.length && !closing.test(lines[end])) end++;
    const lang = info.trim();
    if (end < lines.length && /^(ts|tsx|typescript)$/.test(lang)) {
      const source = lines.slice(n + 1, end).join('\n');
      const file = ts.createSourceFile(
        lang === 'tsx' ? 'sample.tsx' : 'sample.ts',
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      if (!file.parseDiagnostics.length) {
        parsed++;
        for (const node of namedDeclarations(file)) {
          if (node.getWidth(file) < 55) continue;
          const key = fingerprint(node, file);
          const entry = copies.get(key) ?? { name: node.name.text, fences: [], owners: [] };
          entry.fences.push({
            path,
            open: n + 1,
            close: end + 1,
            lines: range(node, file, n + 2),
            source,
          });
          copies.set(key, entry);
          names.add(entry.name);
        }
      }
    }
    n = end;
  }
});
visitBlobs(sources, (path, lines) => {
  const file = ts.createSourceFile(path, lines.join('\n'), ts.ScriptTarget.Latest, true);
  if (file.parseDiagnostics.length) return;
  for (const node of namedDeclarations(file)) {
    if (!names.has(node.name.text)) continue;
    const entry = copies.get(fingerprint(node, file));
    if (entry) entry.owners.push(path + ':' + range(node, file, 1).join('-'));
  }
});
const selected = [...copies].filter(([, entry]) => entry.owners.length);
const matchedPaths = new Set(selected.flatMap(([, entry]) => entry.fences.map((f) => f.path)));
const confirmed = new Map();
visitBlobs(
  docs.filter((row) => matchedPaths.has(row[2])),
  (path, lines) => {
    visit(fromMarkdown(lines.join('\n')), 'code', (node) => {
      confirmed.set(
        path + ':' + node.position.start.line + '-' + node.position.end.line,
        node.value,
      );
    });
  },
);
const rows = [
  'file_id\topen_line\tclose_line\tdeclaration_line\tlast_line\tname\tprinted_sha256\tsource_owners',
];
for (const [key, entry] of selected) {
  for (const f of entry.fences) {
    const literal = confirmed.get(f.path + ':' + f.open + '-' + f.close);
    if (literal !== f.source) continue;
    rows.push(
      [
        byPath.get(f.path)[0],
        f.open,
        f.close,
        ...f.lines,
        entry.name,
        key,
        entry.owners.join(' | '),
      ].join('\t'),
    );
  }
}
const ledger = rows.join('\n') + '\n';
const [mode, alternate] = process.argv.slice(2);
const target = alternate ?? resolve(import.meta.dir, 'declaration-copies.tsv.gz');
if (mode === '--write' && !alternate) writeFileSync(target, gzipSync(ledger));
else if (mode === '--verify') {
  if (gunzipSync(readFileSync(target)).toString() !== ledger)
    throw Error('Declaration copy ledger differs');
} else throw Error('Usage: declaration-copies.mjs --write | --verify [receipt]');
process.stdout.write(
  JSON.stringify({ docs: docs.length, sources: sources.length, parsed, copies: rows.length - 1 }) +
    '\n',
);
