import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

import { createDocumentChecks } from './current-documents';

const repository = resolve(import.meta.dir, '../../..');
const documents = createDocumentChecks(repository);

function requirementBlocks(source: string, context: 'main' | 'delta' | 'example') {
  const blocks: { raw: string; name: string }[] = [];
  const headings = fromMarkdown(source).children.filter(
    (node) => node.type === 'heading' && node.depth <= 3,
  );
  let published = context === 'example';
  for (const [index, heading] of headings.entries()) {
    const start = heading.position?.start.offset;
    const end = heading.position?.end.offset;
    if (start === undefined || end === undefined)
      throw new Error('Markdown heading has no source location');
    const title = source.slice(start, end);
    if (!title.startsWith('### ')) {
      published =
        context === 'main'
          ? title === '## Requirements'
          : /^## (ADDED|MODIFIED) Requirements$/.test(title);
      continue;
    }
    const name = /^### Requirement: (.+)$/.exec(title)?.[1];
    if (published && name) {
      blocks.push({
        name,
        raw: source.slice(start, headings[index + 1]?.position?.start.offset).trim(),
      });
    }
  }
  return blocks;
}

function copiedRequirements(example: string, owners: ReadonlyMap<string, string>): string[] {
  const body = example.trim();
  if (!/^(?:### Requirement: |## (?:ADDED|MODIFIED) Requirements\s)/.test(body)) return [];
  const blocks = requirementBlocks(body, 'example');
  const matches = [];
  let remaining = body;
  for (const block of blocks) {
    const raw = block.raw.trim();
    const owner = owners.get(raw);
    if (!owner) return [];
    matches.push(owner + ' — ' + block.name);
    remaining = remaining.replace(raw, '');
  }
  return remaining.replace(/^## (?:ADDED|MODIFIED) Requirements$/gm, '').trim() ? [] : matches;
}

test('recognizes a complete published listing and preserves a materially different example', () => {
  const requirement =
    '### Requirement: Paint\n\nPaint SHALL dry.\n\n#### Scenario: Dry\n\n- **THEN** it is dry.';
  const owners = new Map([[requirement, 'paint/spec.md']]);
  expect(copiedRequirements(requirement, owners)).toEqual(['paint/spec.md — Paint']);
  expect(copiedRequirements(requirement.replace('it is dry.', 'it is wet.'), owners)).toEqual([]);
  expect(
    copiedRequirements(
      requirement + '\n\n## REMOVED Requirements\n\n### Requirement: Wash',
      owners,
    ),
  ).toEqual([]);
});

test('implementation plans link to published requirements and keep unique examples', () => {
  const removed = new Set(
    execFileSync(
      'git',
      ['ls-files', '--deleted', '-z', '--', 'openspec', 'docs/superpowers/plans'],
      { cwd: repository, encoding: 'utf8' },
    ).split('\0'),
  );
  const paths = documents.candidatePaths().filter((path) => !removed.has(path));
  const owners = new Map<string, string>();
  const sources = new Map<string, string>();
  for (const path of paths) {
    if (!/^openspec\/(?:specs|changes\/.+?\/specs)\/.+\/spec\.md$/.test(path)) continue;
    const source = readFileSync(join(repository, path), 'utf8');
    sources.set(path, source);
    const context = path.startsWith('openspec/specs/') ? 'main' : 'delta';
    for (const block of requirementBlocks(source, context)) owners.set(block.raw, path);
  }
  const failures: string[] = [];
  const anchors = new Map<string, Set<string>>();
  for (const path of paths) {
    if (!path.startsWith('docs/superpowers/plans/') || !path.endsWith('.md')) continue;
    const source = readFileSync(join(repository, path), 'utf8');
    if (!source.includes('### Requirement:') && !source.includes('/spec.md#requirement-')) continue;
    visit(fromMarkdown(source), (node) => {
      if (node.type === 'code' && (!node.lang || node.lang === 'md' || node.lang === 'markdown')) {
        for (const owner of copiedRequirements(node.value, owners)) {
          failures.push(`${path}:${String(node.position?.start.line)} repeats ${owner}`);
        }
      }
      if (node.type !== 'link' || !/^\/openspec\/.+\/spec\.md#requirement-/.test(node.url)) return;
      const hash = node.url.indexOf('#');
      const target = node.url.slice(1, hash);
      const spec = sources.get(target);
      if (spec !== undefined && !anchors.has(target))
        anchors.set(target, documents.documentAnchors(spec));
      if (!anchors.get(target)?.has(decodeURIComponent(node.url.slice(hash + 1)))) {
        failures.push(
          `${path}:${String(node.position?.start.line)} has an unresolved requirement link ${node.url}`,
        );
      }
    });
  }
  expect(failures).toEqual([]);
});
