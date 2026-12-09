import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';

import { readFrontier } from './wayfinder';

const tracker = resolve(import.meta.dir, '../../../.scratch/twilight-structure');
const personal = 'issues/01-personal-delivery-acceptance.md';
const controls = 'issues/04-personal-delivery-controls.md';
const layout = 'issues/06-everyday-work-view.md';

function makeTracker(): string {
  const root = scratchSync('wayfinder-');
  mkdirSync(join(root, 'issues'));
  const tickets = [
    [personal, 'Define the personal phase', 'none'],
    [controls, 'Select controls', '01'],
    [layout, 'Choose a layout', 'none'],
  ] as const;
  const links = [];
  for (const [file, title, blockers] of tickets) {
    writeFileSync(
      join(root, file),
      [
        '# ' + title,
        'Parent: [Test map](../map.md)',
        'Labels: wayfinder:grilling',
        'Type: grilling',
        'Mode: HITL',
        'Status: resolved',
        'Assignee: Dany',
        'Blocked by: ' + blockers,
        '## Question',
        'Which option?',
        '## Answer',
        '2026-09-07 — The team chose A.',
      ].join('\n\n'),
    );
    links.push('- [' + title + '](' + file + '): Chose A.');
  }
  writeFileSync(
    join(root, 'map.md'),
    [
      '# Test map',
      'Labels: wayfinder:map',
      'Status: resolved',
      '## Destination',
      'Choose the release scope.',
      '## Notes',
      '## Decisions so far',
      links.join('\n'),
      '## Deferred decisions',
      '## Out of scope',
    ].join('\n\n'),
  );
  return root;
}

function replace(root: string, file: string, before: string | RegExp, after: string): void {
  const path = join(root, file);
  const original = readFileSync(path, 'utf8');
  const revised = original.replace(before, after);
  expect(revised).not.toBe(original);
  writeFileSync(path, revised);
}

function reopen(root: string, file: string, status: 'open' | 'claimed'): void {
  replace(root, file, 'Status: resolved', 'Status: ' + status);
  if (status === 'open') replace(root, file, 'Assignee: Dany', 'Assignee: unassigned');
  const index = readFileSync(join(root, 'map.md'), 'utf8').split('\n');
  const entry = index.find((line) => line.includes('](' + file + ')'));
  if (entry === undefined) throw Error('Missing decision in fixture: ' + file);
  replace(root, 'map.md', entry, '');
}

test('both published local commands read the checked-in map', () => {
  const root = resolve(tracker, '../..');
  for (const file of [
    '.agents/skills/wayfinder/SKILL.md',
    '.scratch/twilight-structure/tracker.md',
  ]) {
    const blocks = fromMarkdown(readFileSync(join(root, file), 'utf8')).children;
    const commands = blocks.flatMap((node) =>
      node.type === 'code' && node.lang === 'sh' ? [node.value] : [],
    );
    expect(commands).toEqual([
      'bun tools/tool-devsync/src/wayfinder.ts .scratch/twilight-structure',
    ]);
    const run = Bun.spawnSync([process.execPath, ...commands[0].split(' ').slice(1)], {
      cwd: root,
    });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    expect(JSON.parse(run.stdout.toString())).toEqual(readFrontier(tracker));
  }
});

test('frontier uses numeric order and excludes assigned and blocked children', () => {
  const root = makeTracker();
  replace(root, 'map.md', 'Status: resolved', 'Status: open');
  reopen(root, personal, 'open');
  reopen(root, controls, 'open');
  reopen(root, layout, 'open');
  expect(readFrontier(root).map((ticket) => ticket.id)).toEqual([1, 6]);
  replace(root, layout, 'Status: open', 'Status: claimed');
  replace(root, layout, 'Assignee: unassigned', 'Assignee: Dany');
  expect(readFrontier(root).map((ticket) => ticket.id)).toEqual([1]);
});

test('ticket numbers keep numeric order when the map grows past 99', () => {
  const root = makeTracker();
  replace(root, 'map.md', 'Status: resolved', 'Status: open');
  reopen(root, layout, 'open');
  reopen(root, personal, 'open');
  renameSync(join(root, personal), join(root, 'issues/100-long-running-map.md'));
  replace(root, controls, 'Blocked by: 01', 'Blocked by: 100');
  expect(readFrontier(root).map((ticket) => ticket.id)).toEqual([6, 100]);
});

test('a scope closure belongs in Out of scope and can unblock another ticket', () => {
  const root = makeTracker();
  const map = readFileSync(join(root, 'map.md'), 'utf8');
  const line = map.split('\n').find((entry) => entry.includes('](' + personal + ')'));
  if (line === undefined) throw Error('Missing decision in fixture');
  replace(root, 'map.md', line, '');
  replace(root, 'map.md', '## Out of scope', '## Out of scope\n\n' + line);
  replace(root, personal, /\n## Answer[\s\S]*$/, '\n');
  replace(root, 'map.md', 'Status: resolved', 'Status: open');
  reopen(root, controls, 'open');
  expect(readFrontier(root).map((ticket) => ticket.id)).toEqual([4]);
});

test('a claimed ticket requires resolved blockers', () => {
  const root = makeTracker();
  replace(root, 'map.md', 'Status: resolved', 'Status: open');
  reopen(root, personal, 'open');
  reopen(root, controls, 'claimed');
  expect(() => readFrontier(root)).toThrow(/claimed.*blocker/i);
});

test.each([
  [controls, 'Blocked by: 01', 'Blocked by: 01, 99', /unknown blocker 99/i],
  [personal, 'Blocked by: none', 'Blocked by: 04', /cycle/i],
  [personal, '../map.md', '../unrelated.md', /parent/i],
  [personal, 'wayfinder:grilling', 'wayfinder:research', /label/i],
  [personal, 'Mode: HITL', 'Mode: AFK', /mode/i],
  [personal, 'Status: resolved', 'Status: finished', /status/i],
  [personal, /\n## Answer[\s\S]*$/, '\n\n```md\n## Answer\nExample\n```\n', /answer/i],
  ['map.md', /- \[Define the personal phase[^\n]+\n/, '', /missing.*decision/i],
  [
    'map.md',
    'personal-delivery-acceptance.md): Chose A.',
    'personal-delivery-acceptance.md): ',
    /gist/i,
  ],
  ['map.md', '- [Define the personal phase', '- [Wrong title for the personal phase', /title/i],
] as const)('rejects invalid tracker content in %s (%s)', (file, before, after, diagnostic) => {
  const root = makeTracker();
  replace(root, file, before, after);
  expect(() => readFrontier(root)).toThrow(diagnostic);
});
