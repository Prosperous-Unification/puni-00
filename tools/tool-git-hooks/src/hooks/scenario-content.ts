import { writeSync } from 'node:fs';

import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

import { git } from './changed-source';
import { parseChanges } from './ci-selection';

function isContract(path: string): boolean {
  return /^openspec\/(?:specs|changes\/(?!archive\/)[^/]+\/specs)\/(?:[^/]+\/)+spec\.md$/.test(
    path,
  );
}

function authored(node: Nodes): boolean {
  if (node.type === 'html') return Boolean(node.value.replace(/<!--[\s\S]*?(?:-->|$)/g, '').trim());
  if (node.type === 'text')
    return Boolean(
      node.value
        .replace(/(?:^|\s)(?:WHEN|THEN|GIVEN|AND|BUT)(?=\s|:|$)/gi, '')
        .replace(/[\s:]/g, ''),
    );
  if (node.type === 'code' || node.type === 'inlineCode') return Boolean(node.value.trim());
  if (node.type === 'image' || node.type === 'imageReference') return true;
  return node.type !== 'heading' && 'children' in node && node.children.some(authored);
}

/** Each empty body's source and requirement identify unchanged legacy occurrences. */
export function emptyScenarios(source: string): { line: number; key: string }[] {
  const missing: { line: number; key: string }[] = [];
  let requirement = '',
    operation = '';
  let scenario: { start: number; line: number } | undefined;
  function finish(end: number) {
    if (scenario)
      missing.push({
        line: scenario.line,
        key: JSON.stringify([operation, requirement, source.slice(scenario.start, end).trimEnd()]),
      });
    scenario = undefined;
  }
  for (const node of fromMarkdown(source).children) {
    if (node.type !== 'heading' || node.depth > 4) {
      if (scenario && authored(node)) scenario = undefined;
      continue;
    }
    const start = node.position?.start.offset,
      end = node.position?.end.offset;
    if (start === undefined || end === undefined || !node.position)
      throw Error('Missing Markdown heading location');
    finish(start);
    const heading = source.slice(start, end);
    if (node.depth < 3) {
      operation = heading;
      requirement = '';
    } else if (node.depth === 3) requirement = heading;
    else if (/^####[ \t]+Scenario\s*:/i.test(heading))
      scenario = { start, line: node.position.start.line };
  }
  finish(source.length);
  return missing;
}

function tableColumnFailures(source: string, path: string): string[] {
  if (!source.includes('|')) return [];
  const tree = fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
  const failures: string[] = [];
  function inspect(node: Nodes): void {
    if (node.type === 'table') {
      const [header, ...rows] = node.children;
      const columns = header.children.length;
      for (const row of rows) {
        // Proof: the CI reader accepted a two-column table that hid the reported failure after a filter containing a pipe.
        if (row.children.slice(columns).some((cell) => cell.children.length > 0)) {
          if (!row.position) throw Error('Missing GFM table row location');
          failures.push(
            path +
              ':' +
              String(row.position.start.line) +
              ': rendered table drops content beyond column ' +
              String(columns),
          );
        }
      }
    } else if ('children' in node) node.children.forEach(inspect);
  }
  inspect(tree);
  return failures;
}

function checkChangedMarkdown(base: string): string[] {
  if (!/^[\da-f]{40}$/.test(base)) throw Error('Expected a full Git base SHA');
  const failures: string[] = [];
  for (const { oldPath, newPath, oldMode, newMode } of parseChanges(
    git('diff', '--find-renames', '--raw', '--no-abbrev', '-z', base, 'HEAD', '--'),
  )) {
    if (!newPath?.endsWith('.md') || !/^100(?:644|755)$/.test(newMode)) continue;
    const source = git('show', 'HEAD:' + newPath);
    failures.push(...tableColumnFailures(source, newPath));
    if (!isContract(newPath)) continue;
    const missing = emptyScenarios(source);
    if (!missing.length) continue;
    const legacy = new Map<string, number>();
    if (oldPath && isContract(oldPath) && /^100(?:644|755)$/.test(oldMode)) {
      for (const { key } of emptyScenarios(git('show', base + ':' + oldPath)))
        legacy.set(key, (legacy.get(key) ?? 0) + 1);
    }
    for (const { line, key } of missing) {
      const previous = legacy.get(key) ?? 0;
      if (previous) legacy.set(key, previous - 1);
      // Proof: a no-op comparator accepted the comment-only, empty and unfilled template fixtures.
      else failures.push(newPath + ':' + String(line) + ': scenario has no authored content');
    }
  }
  return failures;
}

if (import.meta.main) {
  const base = process.argv[2];
  if (!base) throw Error('Usage: scenario-content.ts <base SHA>');
  const failures = checkChangedMarkdown(base);
  if (failures.length) {
    writeSync(2, failures.join('\n') + '\n');
    process.exitCode = 1;
  }
}
