import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';

import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString as readMarkdownText } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

// eslint-disable-next-line @nx/enforce-module-boundaries -- Use the installed converter behind openspec show --deltas-only.
import { JsonConverter } from '../../../node_modules/@fission-ai/openspec/dist/core/converters/json-converter.js';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Exercise the installed archive parser itself.
import { parseDeltaSpec } from '../../../node_modules/@fission-ai/openspec/dist/core/parsers/requirement-blocks.js';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Check the sibling capability the installed writer would publish.
import { buildUpdatedSpec } from '../../../node_modules/@fission-ai/openspec/dist/core/specs-apply.js';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Check the overview the installed validator reads after publication.
import { Validator } from '../../../node_modules/@fission-ai/openspec/dist/core/validation/validator.js';
import { createDocumentChecks } from './current-documents';

const repository = resolve(import.meta.dir, '../../..');
const checks = createDocumentChecks(repository);
const delta = /^openspec\/changes\/(?!archive\/)([^/]+)\/specs\/(.+\/spec\.md)$/;
const active = /^openspec\/changes\/(?!archive\/)/;
const pinned =
  /^https:\/\/github\.com\/Prosperous-Unification\/puni-00\/blob\/([^/]+)\/(openspec\/changes\/(?!archive\/)[^?#]+)(?:\?[^#]*)?(?:#(.*))?$/;

function publishedLinks(source: string, draft: boolean): string[] {
  if (draft) {
    const plan = parseDeltaSpec(source);
    source = [...plan.added, ...plan.modified].map((block) => block.raw).join('\n\n');
  }
  const links: string[] = [];
  visit(fromMarkdown(source), (node) => {
    if ('url' in node) links.push(node.url);
  });
  return links;
}

test('OpenSpec requirement links keep the same owner in the canonical specification', async () => {
  const failures: string[] = [];
  const anchors = new Map<string, Set<string>>();
  const candidates = new Set(checks.candidatePaths());
  const drafts = [...new Bun.Glob('openspec/changes/*/specs/**/spec.md').scanSync(repository)];
  const contracts = [...new Bun.Glob('openspec/specs/**/spec.md').scanSync(repository)];
  // Proof: combining both paths in one brace group selected no files and reported success.
  for (const group of [drafts, contracts])
    expect(group.some((path) => candidates.has(path))).toBe(true);
  for (const path of [...drafts, ...contracts]) {
    if (!candidates.has(path)) continue;
    const match = delta.exec(path);
    if (!match && !path.startsWith('openspec/specs/')) continue;
    const source = readFileSync(join(repository, path), 'utf8');
    if (!source.includes(']')) continue;
    for (const link of publishedLinks(source, Boolean(match))) {
      const snapshot = pinned.exec(link);
      if (snapshot) {
        if (!/^[0-9a-f]{40}$/.test(snapshot[1])) {
          failures.push(path + ' -> ' + link + ' (mutable revision)');
          continue;
        }
        const object = snapshot[1] + ':' + decodeURIComponent(snapshot[2]);
        if (!anchors.has(object)) {
          const bytes = execFileSync('git', ['cat-file', 'blob', object], {
            cwd: repository,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024,
          });
          anchors.set(object, checks.documentAnchors(bytes));
        }
        if (snapshot[3] && !anchors.get(object)?.has(decodeURIComponent(snapshot[3])))
          failures.push(path + ' -> ' + link + ' (missing revision heading)');
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) continue;
      const route = decodeURIComponent(link.split(/[?#]/, 1)[0]);
      if (!route) continue;
      const rooted = route.startsWith('/');
      const target = rooted
        ? posix.normalize(route.slice(1))
        : posix.join(posix.dirname(path), route);
      if (!active.test(target)) continue;
      const owner = delta.exec(target);
      if (!rooted && match && owner?.[1] === match[1]) {
        const projected = posix.join('openspec/specs', posix.dirname(match[2]), route);
        const targetRoot = join(repository, 'openspec/specs');
        const canonical = join(targetRoot, owner[2]);
        if (projected === 'openspec/specs/' + owner[2]) {
          const { rebuilt, noRequirementBlocks } = await buildUpdatedSpec(
            {
              id: posix.dirname(owner[2]),
              sourceRoot: join(repository, 'openspec/changes', match[1], 'specs'),
              source: join(repository, target),
              targetRoot,
              target: canonical,
              exists: existsSync(canonical),
            },
            match[1],
            { silent: true },
          );
          const hash = link.indexOf('#');
          if (
            !noRequirementBlocks &&
            (hash < 0 ||
              checks.documentAnchors(rebuilt).has(decodeURIComponent(link.slice(hash + 1))))
          )
            continue;
        }
      }
      failures.push(path + ' -> ' + link + ' (loses its owner after archive)');
    }
  }
  // Proof: native projection preserved 22 links to owners outside the promoted capability set.
  expect(failures).toEqual([]);
});

test('authored text inside a delta operation reaches the archive parser', () => {
  const failures: string[] = [];
  const candidates = checks.candidatePaths().filter((path) => delta.test(path));
  expect(candidates.length).toBeGreaterThan(0);
  for (const path of candidates) {
    const { unappliedContent } = parseDeltaSpec(readFileSync(join(repository, path), 'utf8'));
    for (const { section, line } of unappliedContent) {
      if (section && /^(ADDED|MODIFIED|REMOVED|RENAMED) Requirements$/i.test(section))
        failures.push(`${path}:${String(line)}: text would be lost from ${section}`);
    }
  }
  // Proof: native validation passed six preambles, including four owners absent from archive output.
  expect(failures).toEqual([]);
});

test('an authored purpose survives publication as a valid new capability overview', async () => {
  const validator = new Validator(true);
  const failures: string[] = [];
  const candidates = new Set(checks.candidatePaths());
  for (const path of new Bun.Glob('openspec/changes/*/specs/**/spec.md').scanSync(repository)) {
    const match = delta.exec(path);
    if (!match || !candidates.has(path)) continue;
    const targetRoot = join(repository, 'openspec/specs');
    const target = join(targetRoot, match[2]);
    if (existsSync(target)) continue;
    const source = join(repository, path);
    const markdown = readFileSync(source, 'utf8');
    if (!/purpose/i.test(markdown)) continue;
    const hasPurpose = fromMarkdown(markdown).children.some(
      (node) =>
        node.type === 'heading' &&
        node.depth === 2 &&
        /^purpose$/i.test(readMarkdownText(node).trim()),
    );
    if (!hasPurpose) continue;
    const id = posix.dirname(match[2]);
    const { rebuilt } = await buildUpdatedSpec(
      {
        id,
        sourceRoot: join(repository, 'openspec/changes', match[1], 'specs'),
        source,
        targetRoot,
        target,
        exists: false,
      },
      match[1],
      { silent: true },
    );
    const report = await validator.validateSpecContent(id, rebuilt);
    for (const issue of report.issues) {
      if (issue.path === 'overview' || issue.path === 'file')
        failures.push(path + ': ' + issue.message);
    }
  }
  // Proof: the control-plane delta passed change validation, then its published overview failed strict validation.
  expect(failures).toEqual([]);
}, 60_000);

test('active proposals with delta files can be read by the native change viewer', async () => {
  const candidates = new Set(checks.candidatePaths());
  const proposals = new Set<string>();
  for (const path of candidates) {
    const match = delta.exec(path);
    if (!match) continue;
    const proposal = `openspec/changes/${match[1]}/proposal.md`;
    if (candidates.has(proposal)) proposals.add(proposal);
  }
  expect(proposals.size).toBeGreaterThan(0);
  const converter = new JsonConverter();
  const failures: string[] = [];
  for (const proposal of proposals) {
    try {
      await converter.convertChangeToJson(join(repository, proposal));
    } catch (error) {
      failures.push(proposal + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  }
  // Proof: 31 proposals passed validation but the native viewer refused their delta files.
  expect(failures).toEqual([]);
}, 60_000);
