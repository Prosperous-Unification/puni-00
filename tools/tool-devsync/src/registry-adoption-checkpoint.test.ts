import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { type } from '@shared/validation';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

const root = resolve(import.meta.dir, '../../..');
const originalPacket = 'openspec/changes/bound-registry-storage';
const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const specification = 'specs/registry-storage-lifecycle/spec.md';
const checkpointFile = 'adoption-checkpoint.json';
const checkpointShape = type({
  schemaVersion: '1',
  adoptionStatus: "'unverified'",
  specification: type.unit(specification),
  sourceSpecification: type({
    revision: /^[a-f0-9]{40}$/,
    requirements: 'number.integer > 0',
    scenarios: 'number.integer > 0',
  }).onUndeclaredKey('reject'),
  requirements: type({
    title: /\S/,
    evidenceStillRequired: /\S/,
  })
    .onUndeclaredKey('reject')
    .array(),
  evidenceGroups: type({
    scenarios: type(/^scenario-[a-z0-9-]+$/)
      .array()
      .atLeastLength(1),
    evidenceStillRequired: /\S/,
  })
    .onUndeclaredKey('reject')
    .array(),
}).onUndeclaredKey('reject');

function originalFile(revision: string, path: string) {
  return execFileSync('git', ['show', `${revision}:${originalPacket}/${path}`], {
    cwd: root,
    encoding: 'utf8',
  });
}

function headingTitles(source: string, depth: number) {
  return fromMarkdown(source)
    .children.filter((node) => node.type === 'heading' && node.depth === depth)
    .map((node) => toString(node));
}

test('the registry storage checkpoint preserves all unverified evidence and owner links', () => {
  const original = originalFile(revision, 'verify.md');
  const start = original.indexOf('## Named scenario completion audit\n');
  const end = original.indexOf('\n## Permission sampling development proof', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const historical = new Map(
    Array.from(
      original
        .slice(start, end)
        .matchAll(/^\| \[([^\]]+)\]\(([^#]+)#(scenario-[a-z0-9-]+)\)\s+\| (.*?)\s*\|$/gm),
      ([, title, spec, anchor, note]) => [anchor, { title, spec, note }],
    ),
  );
  expect(historical.size).toBe(55);
  const requirementStart = original.indexOf('## Requirement completion audit\n');
  expect(requirementStart).toBeGreaterThanOrEqual(0);
  expect(requirementStart).toBeLessThan(start);
  const requirements = Array.from(
    original.slice(requirementStart, start).matchAll(/^\| ([^|]+?) +\| (.*?)\s*\|$/gm),
    ([, title, evidenceStillRequired]) => ({ title, evidenceStillRequired }),
  ).filter(({ title }) => title !== 'Requirement' && !title.startsWith('---'));
  expect(requirements).toHaveLength(19);

  const packets = [originalPacket, 'openspec/changes/archive/*-bound-registry-storage'].flatMap(
    (pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: root, onlyFiles: false })],
  );
  expect(packets).toHaveLength(1);
  for (const packet of packets) {
    const document = fromMarkdown(readFileSync(join(root, packet, 'verify.md'), 'utf8'));
    const links: string[] = [];
    visit(document, 'link', (link) => {
      links.push(link.url);
    });
    // Proof: changing the verify link to another JSON filename failed this assertion.
    expect(links.filter((url) => url === checkpointFile)).toHaveLength(1);

    // Proof: changing the recorded adoption status to verified failed schema validation.
    const checkpoint = checkpointShape.assert(
      JSON.parse(readFileSync(join(root, packet, checkpointFile), 'utf8')),
    );
    const source = readFileSync(join(root, packet, checkpoint.specification), 'utf8');
    const titles = headingTitles(source, 4);
    const requirementTitles = headingTitles(source, 3);
    // Proof: dropping a recorded requirement failed the original roster comparison.
    expect(checkpoint.requirements).toEqual(requirements);
    for (const { title } of requirements)
      expect(
        requirementTitles.filter((heading) => heading === `Requirement: ${title}`),
      ).toHaveLength(1);

    const origin = checkpoint.sourceSpecification;
    expect(origin.revision).toBe('043f75f0e1e27bdd3e95c6a8d33e323e5e5135fc');
    // Proof: substituting the 19 audited rows for the historical count of 21 failed this replay.
    const originalSpec = originalFile(origin.revision, checkpoint.specification);
    expect(
      headingTitles(originalSpec, 3).filter((heading) => heading.startsWith('Requirement: ')),
    ).toHaveLength(origin.requirements);
    expect(
      headingTitles(originalSpec, 4).filter((heading) => heading.startsWith('Scenario: ')),
    ).toHaveLength(origin.scenarios);
    const observed = new Map<string, string>();
    const groups = new Set<string>();
    for (const group of checkpoint.evidenceGroups) {
      expect(groups.has(group.evidenceStillRequired)).toBe(false);
      groups.add(group.evidenceStillRequired);
      for (const anchor of group.scenarios) {
        // Proof: inserting an existing scenario in a second evidence group failed here.
        expect(observed.has(anchor)).toBe(false);
        const row = historical.get(anchor);
        if (row === undefined)
          throw new Error(`Scenario absent from original adoption audit: ${anchor}`);
        expect(row.spec).toBe(specification);
        // Proof: renaming the original scenario in the spec failed its exact title match.
        expect(titles.filter((title) => title === `Scenario: ${row.title}`)).toHaveLength(1);
        observed.set(anchor, group.evidenceStillRequired);
      }
    }
    // Proof: dropping the final group and replacing an evidence note failed independently.
    expect(observed).toEqual(
      new Map(Array.from(historical, ([anchor, row]) => [anchor, row.note])),
    );
  }
});
