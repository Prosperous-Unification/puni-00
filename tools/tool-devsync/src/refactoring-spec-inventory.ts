import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';

const root = resolve(import.meta.dir, '../../..');
const changes = [
  ['account-store-failures', 'authentication'],
  ['login-admission', 'authentication'],
  ['websocket-ingress', 'realtime'],
  ['scoped-presence', 'realtime'],
  ...[
    'team-removal-revisions',
    'project-assignment-reads',
    'bounded-replay-sweep',
    'gateway-request-deadlines',
    'plan-refresh',
  ].map((name) => [name, name] as const),
] as const;

type Heading = readonly [requirement: string, scenario: string];
type ArchiveHeading = readonly [change: string, capability: string, ...heading: Heading];

function readHeadings(markdown: string, section: string): Heading[] {
  const paths: Heading[] = [];
  let active = false;
  let requirement: string | undefined;
  for (const node of fromMarkdown(markdown).children) {
    if (node.type !== 'heading') continue;
    const title = toString(node);
    if (node.depth <= 2) {
      active = node.depth === 2 && title === section;
      requirement = undefined;
    } else if (active && node.depth === 3) {
      requirement = title.startsWith('Requirement: ')
        ? title.slice('Requirement: '.length)
        : undefined;
      if (requirement) paths.push([requirement, '']);
    } else if (active && requirement && node.depth === 4 && title.startsWith('Scenario: ')) {
      paths.push([requirement, title.slice('Scenario: '.length)]);
    }
  }
  return paths;
}

export function archivedHeadings(): ArchiveHeading[] {
  return changes.flatMap(([change, capability]) => {
    const spec = resolve(
      root,
      'openspec/changes/archive/2026-09-08-' + change,
      'specs',
      capability,
      'spec.md',
    );
    const headings = readHeadings(readFileSync(spec, 'utf8'), 'ADDED Requirements');
    if (!headings.length) throw new Error('Missing added requirements in ' + spec);
    return headings.map((heading): ArchiveHeading => [change, capability, ...heading]);
  });
}

export function missingHeadings(
  expected: readonly ArchiveHeading[],
  readLive: (capability: string) => string,
): ArchiveHeading[] {
  const capabilities = new Map<string, Set<string>>();
  return expected.filter(([, capability, ...heading]) => {
    let live = capabilities.get(capability);
    if (!live) {
      live = new Set(
        readHeadings(readLive(capability), 'Requirements').map((parts) => JSON.stringify(parts)),
      );
      capabilities.set(capability, live);
    }
    return !live.has(JSON.stringify(heading));
  });
}

if (import.meta.main) {
  const [mode, revision, ...extra] = process.argv.slice(2);
  const expected = archivedHeadings();
  if (mode === '--list' && !revision)
    console.log(expected.map((parts) => parts.join('\t')).join('\n'));
  else if (mode === '--check-at' && revision && !extra.length) {
    const commit = execFileSync(
      'git',
      ['rev-parse', '--verify', '--end-of-options', revision + '^{commit}'],
      { cwd: root, encoding: 'utf8' },
    ).trim();
    const missing = missingHeadings(expected, (capability) =>
      execFileSync(
        'git',
        ['cat-file', 'blob', commit + ':openspec/specs/' + capability + '/spec.md'],
        { cwd: root, encoding: 'utf8' },
      ),
    );
    // Proof: a scenario moved to a different requirement is reported even when its title survives.
    if (missing.length)
      throw new Error(
        'Missing requirement or scenario at ' +
          commit +
          '\n' +
          missing.map((parts) => parts.join('\t')).join('\n'),
      );
    console.log(
      'Preserved ' +
        String(expected.length) +
        ' archived requirement and scenario headings at ' +
        commit,
    );
  } else throw new Error('Expected --list or --check-at REVISION');
}
