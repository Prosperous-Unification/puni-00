import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

import { afterEach, expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

const cli = process.env['OPENSPEC_CLI'];
if (!cli) throw new Error('OPENSPEC_CLI must name the installed pinned 1.14.3 openspec.js');
const openspec = cli;

const fixtures: string[] = [];
afterEach(() => {
  fixtures.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true });
  });
});

interface ArtifactState {
  id: string;
  status: string;
  requires: string[];
  missingDeps?: string[];
}
interface Status {
  artifacts: ArtifactState[];
  applyRequires: string[];
  nextSteps: string[];
}
interface Instructions {
  instruction: string;
  dependencies: { id: string; done: boolean }[];
}

/**
 * A disposable repository carrying this repository's selected schema and
 * a change with intent and specs only. The CLI decides readiness from the schema
 * on disk, so the fixture must copy it rather than describe it.
 */
function newFixture(schema: 'twilight-v1' | 'sdd-lean' | 'sdd-plus-superpowers' = 'twilight-v1') {
  const directory = mkdtempSync(join(tmpdir(), 'workflow-cli-'));
  fixtures.push(directory);
  cpSync(
    resolve(import.meta.dir, '../../../openspec/schemas', schema),
    join(directory, 'openspec/schemas', schema),
    { recursive: true },
  );
  const change = join(directory, 'openspec/changes/architecture');
  mkdirSync(join(change, 'specs/example'), { recursive: true });
  writeFileSync(join(directory, 'openspec/config.yaml'), `schema: ${schema}\n`);
  writeFileSync(join(change, '.openspec.yaml'), `schema: ${schema}\n`);
  writeFileSync(join(change, 'proposal.md'), 'Architecture change\n');
  writeFileSync(join(change, 'specs/example/spec.md'), 'Contract\n');
  function invoke(...args: string[]) {
    return Bun.spawnSync([process.execPath, openspec, ...args], {
      cwd: directory,
      env: {
        ...process.env,
        OPENSPEC_TELEMETRY: '0',
        XDG_CONFIG_HOME: join(directory, 'config'),
        XDG_DATA_HOME: join(directory, 'user-data'),
        HOME: join(directory, 'home'),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
  }
  function runText(...args: string[]): string {
    const command = invoke(...args);
    expect(command.exitCode, command.stderr.toString()).toBe(0);
    return command.stdout.toString();
  }
  return {
    change,
    invoke,
    runText,
    run: (...args: string[]) => JSON.parse(runText(...args)) as unknown,
  };
}

test('published sync validation reaches the selected nested main spec', () => {
  const { change, invoke, run } = newFixture();
  const root = resolve(change, '../../..');
  const capability = 'group/reading';
  const main = join(root, 'openspec/specs', capability, 'spec.md');
  const neighbor = join(root, 'openspec/specs/other/spec.md');
  const requirement =
    '### Requirement: Reading\n\nReaders SHALL see the selected page.\n\n#### Scenario: Open\n\n- **WHEN** opened\n- **THEN** the page is visible.\n';
  const document =
    '# Reading Specification\n\n## Purpose\n\nPublish a readable main specification for the selected capability.\n\n## Requirements\n\n' +
    requirement;
  mkdirSync(dirname(main), { recursive: true });
  mkdirSync(dirname(neighbor), { recursive: true });
  writeFileSync(neighbor, document);

  for (const guide of [
    '.agents/skills/openspec-sync-specs/SKILL.md',
    '.agents/skills/source-command-opsx-sync/SKILL.md',
    '.claude/skills/openspec-sync-specs/SKILL.md',
    '.claude/commands/opsx/sync.md',
  ]) {
    const commands: string[] = [];
    visit(
      fromMarkdown(readFileSync(resolve(import.meta.dir, '../../..', guide), 'utf8')),
      'code',
      (block) => {
        if (block.lang === 'bash' && block.value.startsWith('openspec validate '))
          commands.push(block.value);
      },
    );
    expect(commands, guide).toHaveLength(1);
    const command = commands[0];
    if (!command) throw new Error('Missing selected-spec validation in ' + guide);
    const [tool, ...args] = command.split(/\s+/);
    expect(tool).toBe('openspec');
    const check = () => invoke(...args.map((arg) => (arg === '"<capability>"' ? capability : arg)));
    // Whole-store validation succeeds with only the neighbor. The selected main spec must exist.
    expect(run('validate', '--specs', '--json')).toMatchObject({
      summary: { totals: { failed: 0 } },
    });
    expect(check().exitCode, guide).toBe(1);
    writeFileSync(main, document + '\n```md\n## ADDED Requirements\n```\n');
    const valid = check();
    expect(valid.exitCode, valid.stderr.toString()).toBe(0);
    expect(JSON.parse(valid.stdout.toString())).toMatchObject({
      items: [{ id: capability, type: 'spec', valid: true }],
    });
    for (const section of [
      'ADDED Requirements',
      'MODIFIED Requirements',
      'REMOVED Requirements',
      'RENAMED Requirements',
      'Requirements',
    ]) {
      writeFileSync(
        main,
        document +
          '\n## ' +
          section +
          '\n\n' +
          requirement.replace('Requirement: Reading', 'Requirement: Other'),
      );
      const rejected = check();
      expect(rejected.exitCode, guide + ' ' + section).toBe(1);
      expect(JSON.parse(rejected.stdout.toString())).toMatchObject({
        items: [{ id: capability, type: 'spec', valid: false }],
      });
    }
    rmSync(main);
  }
});

test('all four delta operations produce a valid main spec and preserve surviving scenarios', () => {
  const { change, invoke, run } = newFixture('sdd-lean');
  const main = resolve(change, '../../specs/example/spec.md');
  mkdirSync(dirname(main), { recursive: true });
  const scenario = (name: string) =>
    `#### Scenario: ${name}\n\n- **WHEN** selected\n- **THEN** a page appears.\n`;
  const requirement = (name: string, cases: string[]) =>
    `### Requirement: ${name}\n\nReaders SHALL see the selected page.\n\n${cases.map(scenario).join('\n')}`;
  const purpose = 'A durable purpose describing the public reading workflow.';
  writeFileSync(
    main,
    '# Example Specification\n\n## Purpose\n\n' +
      purpose +
      '\n\n## Requirements\n\n' +
      ['Edited', 'Removed', 'Old name', 'Untouched']
        .map((name) => requirement(name, ['Existing']))
        .join('\n'),
  );
  writeFileSync(join(change, 'tasks.md'), '- [x] Verify the reading workflow.\n');
  const delta = (cases: string[]) =>
    [
      '## Purpose',
      'A proposed purpose for a capability that already exists.',
      '## ADDED Requirements',
      requirement('Added', ['First']),
      '## MODIFIED Requirements',
      requirement('Edited', cases),
      '## REMOVED Requirements',
      '### Requirement: Removed',
      '## RENAMED Requirements',
      '- FROM: `### Requirement: Old name`\n- TO: `### Requirement: New name`',
    ].join('\n\n') + '\n';
  const newPurpose =
    'Keep **both** paragraphs for this new capability.\n\nIts second paragraph gives the reader more context.';
  const created = join(change, 'specs/new/spec.md');
  const createdMain = resolve(change, '../../specs/new/spec.md');
  mkdirSync(dirname(created), { recursive: true });
  writeFileSync(
    created,
    '## Purpose\n\n' +
      newPurpose +
      '\n\n## ADDED Requirements\n\n' +
      requirement('New page', ['Open']),
  );
  const selected = join(change, 'specs/example/spec.md');
  writeFileSync(selected, delta(['Second']));
  const missing = invoke('validate', 'architecture', '--type', 'change', '--json');
  expect(missing.exitCode).toBe(1);
  expect(missing.stdout.toString()).toContain('Existing');
  const previous = readFileSync(main, 'utf8');
  const incomplete = invoke('archive', 'architecture', '--yes', '--json');
  expect(incomplete.exitCode).toBe(1);
  expect(incomplete.stdout.toString() + incomplete.stderr.toString()).toContain('Existing');
  expect(readFileSync(main, 'utf8')).toBe(previous);
  expect(existsSync(selected)).toBe(true);
  expect(existsSync(createdMain)).toBe(false);
  writeFileSync(selected, delta(['Existing', 'Second']));
  expect(run('validate', 'architecture', '--type', 'change', '--json')).toMatchObject({
    items: [{ valid: true }],
  });
  expect(run('archive', 'architecture', '--yes', '--json')).toMatchObject({
    archive: { specsUpdated: true },
  });
  expect(run('validate', 'example', '--type', 'spec', '--json')).toMatchObject({
    items: [{ valid: true }],
  });
  const merged = readFileSync(main, 'utf8');
  expect(merged).toContain(purpose);
  expect(merged).not.toContain('A proposed purpose');
  const publishedPurpose = /^## Purpose\s*?\n([\s\S]*?)^## Requirements\s*$/m.exec(
    readFileSync(createdMain, 'utf8'),
  )?.[1];
  expect(publishedPurpose?.trim()).toBe(newPurpose);
  for (const [name, cases] of [
    ['Edited', ['Existing', 'Second']],
    ['Untouched', ['Existing']],
    ['Added', ['First']],
    ['New name', ['Existing']],
  ] as const)
    expect(merged).toContain(requirement(name, [...cases]).trim());
  expect(merged).not.toContain('### Requirement: Removed');
  expect(merged).not.toContain('### Requirement: Old name');
});

test('native discovery and archive do not require a proposal filename', () => {
  const { change, run } = newFixture('sdd-lean');
  rmSync(join(change, 'proposal.md'));
  writeFileSync(join(change, 'tasks.md'), '- [x] Complete the example.\n');
  writeFileSync(
    join(change, 'specs/example/spec.md'),
    '## ADDED Requirements\n\n### Requirement: Reading\n\nReaders SHALL see the example.\n\n#### Scenario: Open\n\n- **WHEN** opened\n- **THEN** the example is visible.\n',
  );
  expect(run('list', '--json')).toMatchObject({ changes: [{ name: 'architecture' }] });
  const status = run('status', '--change', 'architecture', '--json') as Status;
  expect(artifact(status, 'intent').status).toBe('ready');
  const display = Bun.spawnSync(
    [process.execPath, openspec, 'show', 'architecture', '--type', 'change', '--json'],
    { cwd: resolve(change, '../../..'), env: { ...process.env, OPENSPEC_TELEMETRY: '0' } },
  );
  expect(display.exitCode).toBe(1);
  expect(JSON.parse(display.stdout.toString())).toMatchObject({
    status: [{ code: 'show_error' }],
  });
  expect(display.stdout.toString()).toContain('has no proposal.md yet');
  expect(run('validate', 'architecture', '--type', 'change', '--json')).toMatchObject({
    items: [{ valid: true }],
  });
  expect(run('archive', 'architecture', '--yes', '--json')).toMatchObject({
    archive: { change: 'architecture', specsUpdated: true },
  });
});

test('native archive keeps packet links verbatim when the packet moves', () => {
  const { change, run } = newFixture('sdd-lean');
  const root = resolve(change, '../../..');
  mkdirSync(join(root, 'libs'), { recursive: true });
  writeFileSync(join(root, 'libs/chart.test.ts'), 'export {};\n');
  const links =
    '[Old](../../../libs/chart.test.ts) [Test](/libs/chart.test.ts) [Criteria](specs/example/spec.md)\n';
  const proposal = '## Why\n\nShow the chart.\n\n## What Changes\n\n' + links;
  writeFileSync(join(change, 'proposal.md'), proposal);
  const guideNames = ['tasks.md', 'verify.md', 'design.md', 'plan.md', 'brainstorm.md'];
  const guide = '- [x] Demonstrate archive placement.\n\n' + links;
  for (const name of guideNames) writeFileSync(join(change, name), guide);
  expect(existsSync(resolve(change, '../../../libs/chart.test.ts'))).toBe(true);
  const reply = run('archive', 'architecture', '--yes', '--skip-specs', '--json') as {
    archive: { path: string };
  };
  expect(readFileSync(join(reply.archive.path, 'proposal.md'), 'utf8')).toBe(proposal);
  for (const name of guideNames)
    expect(readFileSync(join(reply.archive.path, name), 'utf8')).toBe(guide);
  expect(existsSync(resolve(reply.archive.path, '../../../libs/chart.test.ts'))).toBe(false);
  expect(existsSync(join(root, 'libs/chart.test.ts'))).toBe(true);
  expect(existsSync(join(reply.archive.path, 'specs/example/spec.md'))).toBe(true);
});

test('the published Plus route selects its schema and reaches apply without a separate design', () => {
  const { change, run, runText } = newFixture('sdd-lean');
  const root = resolve(change, '../../..');
  const directory = resolve(import.meta.dir, '../../../openspec/schemas/sdd-plus-superpowers');
  cpSync(directory, join(root, 'openspec/schemas/sdd-plus-superpowers'), { recursive: true });
  const guide = fromMarkdown(readFileSync(join(directory, 'README.md'), 'utf8'));
  const block = guide.children.find((node) => node.type === 'code' && node.lang === 'sh');
  if (block?.type !== 'code') throw new Error('Missing published creation command');
  const [create, inspect] = block.value.split('\n').map((line) => {
    const [program, ...args] = line.split(' ');
    expect(program).toBe('openspec');
    return args;
  });
  if (!create || !inspect) throw new Error('The example must create the change and inspect it');
  runText(...create);
  const status = () => run(...inspect) as Status & { schemaName: string };
  expect(status().schemaName).toBe('sdd-plus-superpowers');
  const selected = join(dirname(change), 'example-change');
  const plan = () => projectWorkflow('required-artifacts', JSON.stringify(status()), selected);
  const needed = ['brainstorm', 'proposal', 'specs', 'tasks', 'plan'];
  expect(plan()).toMatchObject({ pendingArtifacts: needed });

  const apply = () => run('instructions', 'apply', '--change', 'example-change', '--json');
  for (const name of ['brainstorm.md', 'proposal.md', 'specs/example/spec.md', 'tasks.md']) {
    const path = join(selected, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, name === 'tasks.md' ? '- [ ] 1.1 Read the plan.\n' : 'Prepared\n');
  }
  // Proof: requiring design for tasks or allowing apply before plan changes these native outputs.
  expect(plan()).toMatchObject({ pendingArtifacts: ['plan'] });
  expect(artifact(status(), 'verify')).toMatchObject({ status: 'blocked', missingDeps: ['plan'] });
  expect(apply()).toMatchObject({ state: 'blocked', missingArtifacts: ['plan'] });
  const draft = run('instructions', 'plan', '--change', 'example-change', '--json') as {
    template: string;
  };
  expect(draft.template).toContain('- [ ]');
  // Proof: the original published plan embedded the executor before apply selected it.
  expect(draft.template).not.toMatch(/superpowers:(?:subagent-driven-development|executing-plans)/);
  writeFileSync(join(selected, 'plan.md'), draft.template);
  expect(plan()).toMatchObject({ pendingArtifacts: [] });
  expect(artifact(status(), 'verify').status).toBe('ready');
  expect(apply()).toMatchObject({
    state: 'ready',
    progress: { total: 1, complete: 0, remaining: 1 },
    tasks: [{ sourcePath: join(selected, 'tasks.md'), done: false }],
  });
  const execution = apply() as { instruction: string };
  expect(execution.instruction).toContain('superpowers:subagent-driven-development');
  expect(execution.instruction).toContain('superpowers:executing-plans');
  expect(existsSync(join(selected, 'design.md'))).toBe(false);
  expect(existsSync(join(selected, 'verify.md'))).toBe(false);
});

function artifact(status: Status, id: string): ArtifactState {
  const found = status.artifacts.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing CLI artifact ${id}`);
  return found;
}

// Proof: both standalone templates omitted the migration and open-question headings returned to authors.
for (const schema of ['sdd-lean', 'sdd-plus-superpowers'] as const) {
  test(`${schema} exposes migration and unresolved decisions in the standalone design template`, () => {
    const { run } = newFixture(schema);
    const templates = run('templates', '--schema', schema, '--json') as {
      design: { path: string };
    };
    const template = readFileSync(templates.design.path, 'utf8');
    const headings = fromMarkdown(template).children.flatMap((node) =>
      node.type === 'heading' && node.depth === 2
        ? node.children.flatMap((child) => (child.type === 'text' ? [child.value] : []))
        : [],
    );
    expect(headings).toContain('Migration Plan');
    expect(headings).toContain('Open Questions');
    expect(run('instructions', 'design', '--change', 'architecture', '--json')).toMatchObject({
      template,
    });
  });
}

// Proof: removing Constraints from either template failed the corresponding native CLI projection.
for (const schema of ['sdd-lean', 'twilight-v1'] as const) {
  test(`${schema} gives intent authors fields for the problem, outcome, exclusions and constraints`, () => {
    const { run } = newFixture(schema);
    const { template } = run('instructions', 'intent', '--change', 'architecture', '--json') as {
      template: string;
    };
    const headings = fromMarkdown(template).children.flatMap((node) =>
      node.type === 'heading' && node.depth === 2
        ? node.children.flatMap((child) => (child.type === 'text' ? [child.value] : []))
        : [],
    );
    for (const field of ['Why', 'What Changes', 'Non-Goals', 'Constraints']) {
      expect(headings).toContain(field);
    }
  });
}

// Proof: the expanded schema returned a verification template with no place to record a fault.
for (const schema of ['sdd-lean', 'sdd-plus-superpowers', 'twilight-v1'] as const) {
  test(`${schema} publishes the failure proof fields to verification authors`, () => {
    const { run } = newFixture(schema);
    const templates = run('templates', '--schema', schema, '--json') as {
      verify: { path: string };
    };
    const template = readFileSync(templates.verify.path, 'utf8');
    expect(run('instructions', 'verify', '--change', 'architecture', '--json')).toMatchObject({
      template,
    });
    const lines = template.split('\n');
    const tables = fromMarkdown(template).children.flatMap((node) => {
      if (node.type !== 'paragraph' || !node.position) return [];
      const start = node.position.start.line - 1;
      if (!/^\|(?:\s*:?-+:?\s*\|)+$/.test(lines[start + 1] ?? '')) return [];
      const header = lines[start];
      if (header === undefined) throw new Error('Table begins outside the verification template');
      return [header.split('|').map((column) => column.trim().toLowerCase())];
    });
    expect(
      tables.some(
        (columns) =>
          columns.includes('check') &&
          columns.some((column) => ['fault injected', 'injected fault'].includes(column)) &&
          columns.includes('test observing failure') &&
          columns.includes('restored outcome'),
      ),
    ).toBe(true);
  });
}

for (const [schema, firstId] of [
  ['sdd-lean', 'intent'],
  ['sdd-plus-superpowers', 'brainstorm'],
] as const) {
  test(`onboarding requests the first ready artifact of ${schema}`, () => {
    const { change, run } = newFixture(schema);
    rmSync(join(change, 'proposal.md'));
    rmSync(join(change, 'specs'), { recursive: true });
    const status = run('status', '--change', 'architecture', '--json') as Status;
    const ready = status.artifacts.find((row) => row.status === 'ready');
    expect(ready?.id).toBe(firstId);
    const guide = readFileSync(
      resolve(import.meta.dir, '../../../.claude/commands/opsx/onboard.md'),
      'utf8',
    );
    const instructions = /^openspec instructions (\S+) --change "<name>" --json$/m.exec(guide);
    if (!instructions?.[1] || !ready) throw Error('Missing onboarding command or ready artifact');
    const requested = instructions[1].replace(/^"<artifact-id>"$/, ready.id);
    const response = run('instructions', requested, '--change', 'architecture', '--json') as {
      artifactId: string;
      template: string;
      resolvedOutputPath: string;
    };
    expect(response.artifactId).toBe(firstId);
    expect(response.template).not.toBe('');
    expect(response.resolvedOutputPath).toBe(
      join(change, firstId === 'intent' ? 'proposal.md' : 'brainstorm.md'),
    );
  });
}

test('published discovery commands resolve the schema separately for each listed change', () => {
  const { change, run } = newFixture();
  const other = join(dirname(change), 'second');
  mkdirSync(other);
  writeFileSync(join(other, '.openspec.yaml'), 'schema: spec-driven\n');
  const schemas = new Map([
    ['architecture', 'twilight-v1'],
    ['second', 'spec-driven'],
  ]);

  for (const [operation, skill, next] of [
    ['explore', 'explore', '### When no change exists'],
    ['bulk-archive', 'bulk-archive-change', '3. **Batch validation'],
    ['continue', 'continue-change', '2. **Check current status**'],
  ] as const) {
    for (const guide of [
      `.agents/skills/openspec-${skill}/SKILL.md`,
      `.agents/skills/source-command-opsx-${operation}/SKILL.md`,
      `.claude/skills/openspec-${skill}/SKILL.md`,
      `.claude/commands/opsx/${operation}.md`,
    ]) {
      const source = readFileSync(resolve(import.meta.dir, '../../..', guide), 'utf8');
      const end = source.indexOf(next);
      if (end < 0) throw new Error('Missing end of discovery in ' + guide);
      const discovery = fromMarkdown(source.slice(0, end));
      const listing = 'openspec list --json';
      const status = 'openspec status --change "<name>" --json';
      const commands = new Set<string>();
      visit(discovery, (node) => {
        if (node.type === 'inlineCode' || node.type === 'code') commands.add(node.value);
      });
      expect(commands, guide).toContain(listing);
      const selectors: string[] = [];
      visit(discovery, 'paragraph', ({ children }) => {
        const inline = children.flatMap((node) => (node.type === 'inlineCode' ? [node.value] : []));
        const index = inline.indexOf(status);
        const selector = inline[index - 1];
        if (index > 0 && selector) selectors.push(selector);
      });
      const [selector] = selectors;
      if (selectors.length !== 1 || !selector) throw new Error('Missing schema lookup in ' + guide);
      const { changes } = run(...listing.split(' ').slice(1)) as { changes: { name: string }[] };
      expect(changes.map(({ name }) => name).sort()).toEqual([...schemas.keys()].sort());
      for (const { name } of changes) {
        const args = status
          .split(' ')
          .slice(1)
          .map((word) => (word === '"<name>"' ? name : word));
        expect(run(...args), guide).toMatchObject({
          changeName: name,
          [selector]: schemas.get(name),
        });
      }
    }
  }
});

test('exploring a named change resolves its root without enumerating other changes', () => {
  const { change, invoke, run } = newFixture();
  const guide = readFileSync(
    resolve(import.meta.dir, '../../../.agents/skills/openspec-explore/SKILL.md'),
    'utf8',
  );
  const start = guide.indexOf('### Check for context');
  const end = guide.indexOf('### When no change exists', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const branches = new Map<string, string[]>();
  let section = '';
  visit(fromMarkdown(guide.slice(start, end)), (node) => {
    if (node.type === 'heading') {
      section = node.children.map((child) => ('value' in child ? child.value : '')).join('');
      branches.set(section, []);
    }
    if (node.type === 'code' && node.lang === 'bash') branches.get(section)?.push(node.value);
  });
  // Proof: the former guide's first command enumerated every change for a named request.
  expect(branches.get('Check for context')).toEqual([]);
  const named = branches.get('Named change');
  const discovery = branches.get('Find a change');
  expect(named).toEqual(['openspec status --change "<name>" --json']);
  expect(discovery).toEqual(['openspec list --json']);
  if (!named?.[0] || !discovery?.[0]) throw new Error('Missing exploration command');
  const args = (command: string, name: string) =>
    command
      .split(' ')
      .slice(1)
      .map((word) => (word === '"<name>"' ? name : word));
  expect(run(...args(named[0], 'architecture'))).toMatchObject({
    root: { path: resolve(change, '../../..') },
    changeName: 'architecture',
    changeRoot: change,
    schemaName: 'twilight-v1',
  });
  expect(invoke(...args(named[0], 'absent')).exitCode).not.toBe(0);
  expect(run(...args(discovery[0], ''))).toMatchObject({
    changes: [{ name: 'architecture' }],
  });
});

test('the integration target runs the pinned CLI', () => {
  const version = Bun.spawnSync([process.execPath, openspec, '--version']);
  // Proof: OPENSPEC_CLI pointed at 1.12.0 fails this test with expected 1.14.3, received 1.12.0.
  expect(version.stdout.toString().trim()).toBe('1.14.3');
});

function nativeApply(text: string): Record<string, unknown> & { tasks: Record<string, unknown>[] } {
  return JSON.parse(text) as Record<string, unknown> & { tasks: Record<string, unknown>[] };
}

function projectWorkflow(
  filename: 'task-completion' | 'required-artifacts',
  input: string,
  cwd: string,
  diagnostic?: string,
  args: readonly string[] = [],
): unknown {
  const reporter = resolve(import.meta.dir, filename + '.ts');
  const command = Bun.spawnSync([process.execPath, reporter, ...args], {
    cwd,
    stdin: Buffer.from(input),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(command.exitCode, command.stderr.toString()).toBe(diagnostic === undefined ? 0 : 1);
  if (diagnostic === undefined) return JSON.parse(command.stdout.toString()) as unknown;
  expect(command.stdout.toString()).toBe('');
  expect(command.stderr.toString()).toContain(diagnostic);
  return undefined;
}

for (const [workflow, skillName, operation, filename] of [
  ['apply', 'apply-change', 'instructions apply', 'task-completion.ts'],
  ['verify', 'verify-change', 'instructions apply', 'task-completion.ts'],
  ['ff', 'ff-change', 'status', 'required-artifacts.ts'],
  ['sync', 'sync-specs', 'status', 'sync-paths.ts'],
] as const)
  test(`the published ${workflow} pipelines report the required evidence`, () => {
    const { change, runText } = newFixture();
    const directory = resolve(change, '../../..');
    const commands = join(directory, 'bin');
    mkdirSync(commands);
    symlinkSync(process.execPath, join(commands, 'bun'));
    symlinkSync(openspec, join(commands, 'openspec'));
    // Only this executable exists under the allowed fixture path.
    const reporter = join(directory, 'tools/tool-workflows/src', filename);
    mkdirSync(dirname(reporter), { recursive: true });
    symlinkSync(join(import.meta.dir, filename), reporter);
    const tracking = join(change, 'tasks.md');
    writeFileSync(tracking, '- [x] Finished\n  + [ ] Pending publication\n');
    const searchPath = process.env['PATH'];
    if (!searchPath) throw new Error('PATH is required for the published Bash pipeline');
    const env = {
      ...process.env,
      PATH: commands + delimiter + searchPath,
      BASH_ENV: '',
      OPENSPEC_TELEMETRY: '0',
      XDG_CONFIG_HOME: join(directory, 'config'),
      XDG_DATA_HOME: join(directory, 'user-data'),
      HOME: join(directory, 'home'),
    };
    for (const guide of [
      `.agents/skills/openspec-${skillName}/SKILL.md`,
      `.agents/skills/source-command-opsx-${workflow}/SKILL.md`,
      `.claude/skills/openspec-${skillName}/SKILL.md`,
      `.claude/commands/opsx/${workflow}.md`,
    ]) {
      const examples: string[] = [];
      visit(
        fromMarkdown(readFileSync(resolve(import.meta.dir, '../../..', guide), 'utf8')),
        'code',
        (block) => {
          if (
            block.lang === 'bash' &&
            block.value.includes(`openspec ${operation}`) &&
            block.value.includes('|')
          )
            examples.push(block.value);
        },
      );
      const [example] = examples;
      if (
        examples.length !== 1 ||
        !example ||
        !/^set -o pipefail\nopenspec (?:instructions apply|status) --change "<name>" --json \| bun tools\/tool-workflows\/src\/[a-z][a-z0-9-]*\.ts(?: --pending)?$/.test(
          example,
        )
      )
        throw new Error(`Unexpected workflow pipeline in ${guide}`);
      const checked = Bun.spawnSync(
        [
          'bash',
          '--noprofile',
          '--norc',
          '-c',
          example.replace('"<name>"', '"$1"'),
          'verify',
          'architecture',
        ],
        { cwd: directory, env, stdout: 'pipe', stderr: 'pipe' },
      );
      expect(checked.exitCode, `${guide}: ${checked.stderr.toString()}`).toBe(0);
      const answer: unknown = JSON.parse(checked.stdout.toString());
      if (workflow === 'apply') {
        const native = nativeApply(
          runText('instructions', 'apply', '--change', 'architecture', '--json'),
        );
        expect(answer, guide).toEqual({
          ...native,
          tasks: native.tasks.filter((task) => !task['done']),
        });
      } else if (workflow === 'verify') {
        expect(answer, guide).not.toHaveProperty('tasks');
        expect(answer, guide).toMatchObject({
          status: 'incomplete',
          critical: {
            tasks: [{ description: 'Pending publication', sourcePath: tracking, line: 2 }],
            withoutDescription: 0,
          },
        });
      } else if (workflow === 'sync') {
        expect(answer, guide).toEqual([
          {
            delta: join(change, 'specs/example/spec.md'),
            main: join(directory, 'openspec/specs/example/spec.md'),
          },
        ]);
      } else {
        expect(answer, guide).toMatchObject({ changeRoot: change, pendingArtifacts: ['design'] });
      }
    }
  });

test('verification reports every unfinished task from pinned apply, including undescribed tasks', () => {
  const { change, runText } = newFixture();
  writeFileSync(join(change, 'design.md'), 'Design\n');
  const tracking = join(change, 'tasks.md');
  writeFileSync(
    tracking,
    '- [x] Covered path\n  + [ ] Nested task\n1. [~] Partly finished\n- [ ]\n',
  );
  const apply = () => runText('instructions', 'apply', '--change', 'architecture', '--json');
  const ready = apply();
  const incomplete = projectWorkflow('task-completion', ready, change);
  expect(incomplete).toHaveProperty('instruction', nativeApply(ready)['instruction']);
  expect(JSON.stringify(incomplete)).not.toContain('Covered path');
  expect(incomplete).toMatchObject({
    changeDir: change,
    status: 'incomplete',
    progress: { total: 4, complete: 1, remaining: 3 },
    critical: {
      tasks: [
        { description: 'Nested task', sourcePath: tracking, line: 2 },
        { description: 'Partly finished', sourcePath: tracking, line: 3 },
      ],
      withoutDescription: 1,
    },
  });
  writeFileSync(tracking, '- [x] Finished\n- [x]\n');
  expect(projectWorkflow('task-completion', apply(), change)).toMatchObject({
    status: 'complete',
    progress: { total: 2, complete: 2, remaining: 0 },
    critical: { tasks: [], withoutDescription: 0 },
  });
});

test('verification retains unavailable paths, reasons and known incomplete tasks', () => {
  const { change, runText } = newFixture();
  writeFileSync(join(change, 'design.md'), 'Design\n');
  writeFileSync(join(change, 'tasks.md'), '- [ ] Unfinished\n');
  const unreadable = join(change, 'tasks-other.md');
  writeFileSync(unreadable, '- [ ] Unverified work\n');
  chmodSync(unreadable, 0);
  const schema = resolve(change, '../../schemas/twilight-v1/schema.yaml');
  writeFileSync(
    schema,
    readFileSync(schema, 'utf8').replace('  tracks: tasks.md\n', '  tracks: tasks*.md\n'),
  );
  const input = runText('instructions', 'apply', '--change', 'architecture', '--json');
  const partial = projectWorkflow('task-completion', input, change);
  expect(partial).toHaveProperty(
    'unavailableTrackingFiles[0].reason',
    expect.stringContaining('EACCES'),
  );
  expect(partial).toMatchObject({
    status: 'unverified',
    state: 'ready',
    unavailableTrackingFiles: [{ path: unreadable }],
    critical: {
      tasks: [{ description: 'Unfinished', sourcePath: join(change, 'tasks.md'), line: 1 }],
      withoutDescription: 0,
    },
  });
});

test('missing tracking evidence and all-unnamed progress differ from tracking inapplicability', () => {
  const { change, runText } = newFixture();
  writeFileSync(join(change, 'design.md'), 'Design\n');
  const report = () =>
    projectWorkflow(
      'task-completion',
      runText('instructions', 'apply', '--change', 'architecture', '--json'),
      change,
    );
  const missing = report();
  expect(missing).toMatchObject({ status: 'unverified', state: 'blocked' });
  expect(missing).toHaveProperty(
    'instruction',
    expect.stringContaining('Missing artifacts: tasks'),
  );
  writeFileSync(join(change, 'tasks.md'), '- [ ]\n');
  const unnamed = report();
  expect(unnamed).toHaveProperty(
    'instruction',
    expect.stringContaining('contains no tasks to work on'),
  );
  expect(unnamed).toMatchObject({
    status: 'unverified',
    state: 'blocked',
    critical: { tasks: [], withoutDescription: 1 },
  });
  const schema = resolve(change, '../../schemas/twilight-v1/schema.yaml');
  writeFileSync(schema, readFileSync(schema, 'utf8').replace('  tracks: tasks.md\n', ''));
  expect(report()).toMatchObject({
    status: 'inapplicable',
    critical: { tasks: [], withoutDescription: 0 },
  });
});

test('OpenSpec prints follow-ups that retain an explicitly selected store', () => {
  const { change, invoke, run, runText } = newFixture();
  const store = resolve(change, '../../../registered-store');
  runText('store', 'setup', 'registered', '--path', store, '--no-init-git', '--json');
  const registered = run('store', 'list', '--json') as { stores: { id: string }[] };
  expect(registered.stores.map(({ id }) => id)).toContain('registered');
  const unsupported = invoke('store', 'list', '--store', 'registered', '--json');
  expect(unsupported.exitCode).toBe(1);
  expect(unsupported.stderr.toString()).toContain("unknown option '--store'");
  const created = runText('new', 'change', 'architecture', '--store', 'registered');
  expect(created).toContain('Next: openspec status --change architecture --store registered');

  const firstArtifact = 'openspec instructions proposal --change "architecture" --store registered';
  const args = ['status', '--change', 'architecture', '--store', 'registered'];
  const scoped = run(...args, '--json') as Status;
  expect(scoped).toMatchObject({
    root: { path: store, source: 'store', store_id: 'registered' },
    changeRoot: join(store, 'openspec/changes/architecture'),
  });
  expect(scoped.nextSteps.join('\n')).toContain(firstArtifact);
  expect(runText(...args)).toContain('Next: ' + firstArtifact);
  expect(run('status', '--change', 'architecture', '--json')).toMatchObject({
    root: { path: resolve(change, '../../..'), source: 'nearest' },
    changeRoot: change,
  });
});

test('the selected standalone store supplies the change and source locations even from another checkout', () => {
  const { change, runText } = newFixture();
  writeFileSync(join(change, 'tasks.md'), '- [x] Local decoy\n');
  const store = resolve(change, '../../../registered-store');
  runText('store', 'setup', 'registered', '--path', store, '--no-init-git', '--json');
  writeFileSync(
    join(store, 'openspec/config.yaml'),
    'schema: spec-driven\ncontext: Store verification context\noperations:\n  apply:\n    guidance:\n      - Preserve external evidence\n',
  );
  runText('new', 'change', 'architecture', '--store', 'registered', '--json');
  const remote = join(store, 'openspec/changes/architecture');
  const tracking = join(remote, 'tasks.md');
  writeFileSync(tracking, '- [ ] Store task\n');
  const flags = ['instructions', 'apply', '--change', 'architecture', '--json'];
  expect(projectWorkflow('task-completion', runText(...flags), change)).toMatchObject({
    changeDir: change,
    status: 'complete',
  });
  const remoteStatus = runText(
    'status',
    '--change',
    'architecture',
    '--store',
    'registered',
    '--json',
  );
  const remotePlan = projectWorkflow('required-artifacts', remoteStatus, change);
  for (const [name, value] of Object.entries(JSON.parse(remoteStatus) as Record<string, unknown>)) {
    if (name !== 'artifacts') expect(remotePlan).toHaveProperty(name, value);
  }
  expect(remotePlan).toHaveProperty('changeRoot', remote);
  expect(remotePlan).toHaveProperty('pendingArtifacts', expect.arrayContaining(['design']));
  const design = JSON.parse(
    runText(
      'instructions',
      'design',
      '--change',
      'architecture',
      '--store',
      'registered',
      '--json',
    ),
  ) as Instructions;
  expect(design.instruction).toContain('create only if');
  const selected = runText(...flags, '--store', 'registered');
  const native = nativeApply(selected);
  expect(native['context']).toBe('Store verification context');
  expect(native['operationGuidance']).toEqual(['Preserve external evidence']);
  const extendedNative = {
    ...native,
    tasks: native.tasks.map((entry) => ({ ...entry, externalTaskIdentity: 'store-reference' })),
  };
  expect(
    projectWorkflow('task-completion', JSON.stringify(extendedNative), change, undefined, [
      '--pending',
    ]),
  ).toEqual(extendedNative);
  projectWorkflow('task-completion', selected, change, 'Usage:', ['--unknown']);
  const report = projectWorkflow('task-completion', selected, change);
  for (const [field, value] of Object.entries(native)) {
    if (field !== 'tasks') expect(report).toHaveProperty(field, value);
  }
  expect(report).not.toHaveProperty('tasks');
  const extended = projectWorkflow(
    'task-completion',
    JSON.stringify({ ...native, externalExtension: { alpha: 'user-provided' } }),
    change,
  );
  expect(extended).toHaveProperty('externalExtension', { alpha: 'user-provided' });
  expect(report).toMatchObject({
    changeDir: remote,
    contextFiles: { tasks: [tracking] },
    status: 'incomplete',
    critical: { tasks: [{ description: 'Store task', sourcePath: tracking, line: 1 }] },
  });
  expect(report).toHaveProperty('contextFiles', nativeApply(selected)['contextFiles']);
});

test('checked tasks retain the native prerequisite and warning evidence', () => {
  const { change, runText } = newFixture();
  const apply = () => runText('instructions', 'apply', '--change', 'architecture', '--json');
  writeFileSync(join(change, 'tasks.md'), '- [x] Checked\n');
  rmSync(join(change, 'proposal.md'));
  const blockedJson = apply();
  const blocked = nativeApply(blockedJson);
  expect(blocked).toMatchObject({
    state: 'blocked',
    missingArtifacts: ['intent'],
    missingPrerequisites: ['intent', 'design'],
  });
  expect(projectWorkflow('task-completion', blockedJson, change)).toMatchObject({
    status: 'complete',
    state: 'blocked',
    instruction: blocked['instruction'],
    missingArtifacts: blocked['missingArtifacts'],
    missingPrerequisites: blocked['missingPrerequisites'],
  });
  writeFileSync(join(change, 'proposal.md'), 'Intent\n');
  writeFileSync(
    join(change, 'specs/example/notes.md'),
    '## ADDED Requirements\n\n### Requirement: Misplaced\nThe product SHALL preserve files.\n',
  );
  const warnedJson = apply();
  const warned = nativeApply(warnedJson);
  expect(warned['warnings']).toContainEqual(expect.stringContaining('notes.md'));
  expect(projectWorkflow('task-completion', warnedJson, change)).toHaveProperty(
    'warnings',
    warned['warnings'],
  );
});

test('verification rejects malformed or contradictory apply evidence without producing a completion report', () => {
  const { change, runText } = newFixture();
  writeFileSync(join(change, 'tasks.md'), '- [ ] Open task\n');
  const apply = nativeApply(runText('instructions', 'apply', '--change', 'architecture', '--json'));
  for (const input of [
    '',
    '{',
    '{}',
    ...[
      { progress: { total: 4, complete: 0, remaining: 1 } },
      { progress: { total: 1, complete: 0, remaining: 0 } },
      { progress: { total: 1, complete: 1, remaining: 0 } },
      { progress: { total: 1, complete: -1, remaining: 2 } },
      { tasks: [{ ...apply.tasks[0], line: 0 }] },
      { tasks: [{ ...apply.tasks[0], done: 'false' }] },
      { contextFiles: { other: 'tasks.md' } },
      { contextFiles: { other: ['relative.md'] } },
      { contextFiles: [] },
      { taskTrackingConfigured: false },
      { missingArtifacts: ['design'], state: 'ready' },
      {
        tasks: [apply.tasks[0], apply.tasks[0]],
        progress: { total: 2, complete: 0, remaining: 2 },
      },
      { state: 'all_done' },
      { state: 'unknown' },
      { unavailableTrackingFiles: [{ path: 'missing' }] },
    ].map((mutation) => JSON.stringify({ ...apply, ...mutation })),
  ])
    projectWorkflow('task-completion', input, change, 'Invalid OpenSpec task evidence');
});

// Proof: removing each fixture schema's apply.tracks made its real CLI report taskTrackingConfigured: false.
for (const schema of ['sdd-lean', 'sdd-plus-superpowers'] as const) {
  test(`${schema} reports all_done only after its tracked task is complete`, () => {
    const { change, run } = newFixture(schema);
    for (const name of ['brainstorm.md', 'design.md', 'plan.md'])
      writeFileSync(join(change, name), 'Prepared\n');
    const apply = () => run('instructions', 'apply', '--change', 'architecture', '--json');
    const tracking = join(change, 'tasks.md');
    writeFileSync(tracking, '- [ ] Verify the boundary\n');
    expect(apply()).toMatchObject({
      schemaName: schema,
      taskTrackingConfigured: true,
      state: 'ready',
      progress: { total: 1, complete: 0, remaining: 1 },
      tasks: [{ description: 'Verify the boundary', done: false, sourcePath: tracking, line: 1 }],
    });
    writeFileSync(tracking, '- [x] Verify the boundary\n');
    expect(apply()).toMatchObject({
      state: 'all_done',
      progress: { total: 1, complete: 1, remaining: 0 },
      tasks: [{ done: true }],
    });
  });
}

test('fast-forward finds holes behind completed artifacts and stops before optional verification', () => {
  const { change, runText } = newFixture();
  const spec = join(change, 'specs/example/spec.md');
  rmSync(spec);
  writeFileSync(join(change, 'tasks.md'), '- [ ] Work written early\n');
  const status = () => runText('status', '--change', 'architecture', '--json');
  const native = status();
  const plan = projectWorkflow('required-artifacts', native, change);
  expect(plan).toMatchObject({
    requiredArtifacts: [
      { id: 'intent', status: 'done' },
      { id: 'specs', status: 'ready' },
      { id: 'design', status: 'blocked' },
      { id: 'tasks', status: 'done' },
    ],
    pendingArtifacts: ['specs', 'design'],
  });
  for (const [name, v] of Object.entries(JSON.parse(native) as Record<string, unknown>)) {
    if (name !== 'artifacts') expect(plan).toHaveProperty(name, v);
  }
  writeFileSync(spec, 'Contract\n');
  writeFileSync(join(change, 'design.md'), 'Design\n');
  expect(projectWorkflow('required-artifacts', status(), change)).toMatchObject({
    pendingArtifacts: [],
  });
});

test('fast-forward respects a schema skipped spec and never schedules it for creation', () => {
  const { change, runText } = newFixture();
  rmSync(join(change, 'specs/example/spec.md'));
  writeFileSync(join(change, '.openspec.yaml'), 'schema: twilight-v1\nskip_specs: true\n');
  expect(
    projectWorkflow(
      'required-artifacts',
      runText('status', '--change', 'architecture', '--json'),
      change,
    ),
  ).toMatchObject({
    requiredArtifacts: [
      { id: 'intent' },
      { id: 'specs', status: 'skipped' },
      { id: 'design', status: 'ready' },
      { id: 'tasks', status: 'blocked' },
    ],
    pendingArtifacts: ['design', 'tasks'],
  });
});

test('fast-forward rejects malformed, duplicate, cyclic or unknown graph evidence', () => {
  const { change, runText } = newFixture();
  const native = JSON.parse(runText('status', '--change', 'architecture', '--json')) as Status;
  const [first] = native.artifacts;
  if (!first) throw new Error('Expected a native graph fixture');
  for (const raw of ['{', '{}'])
    projectWorkflow('required-artifacts', raw, change, 'Invalid OpenSpec artifact graph');
  const reject = (mutation: Record<string, unknown>, diagnostic: string) =>
    projectWorkflow(
      'required-artifacts',
      JSON.stringify({ ...native, ...mutation }),
      change,
      diagnostic,
    );
  reject({ applyRequires: ['not-an-artifact'] }, 'Unknown artifact: not-an-artifact');
  reject({ applyRequires: 42 }, 'applyRequires');
  reject({ artifacts: [...native.artifacts, first] }, 'Duplicate artifact identifier');
  const rewrite = (fields: Record<string, unknown>) => ({
    artifacts: [{ ...first, ...fields }, ...native.artifacts.slice(1)],
  });
  reject(rewrite({ requires: ['absent'] }), 'Unknown artifact: absent');
  reject(rewrite({ requires: ['tasks'] }), 'Cyclic artifact dependency');
  reject(
    { artifacts: [...native.artifacts, { id: 'outside', status: 'ready', requires: ['outside'] }] },
    'Cyclic artifact dependency',
  );
  reject(rewrite({ status: 'unknown' }), 'status');
  reject(rewrite({ status: 'blocked', missingDeps: ['phantom'] }), 'Blocked dependencies');
});

function archiveFixture() {
  const { change, runText } = newFixture();
  const directory = resolve(change, '../../..');
  const bin = join(directory, 'archive-bin');
  mkdirSync(bin);
  const installed = join(bin, 'openspec');
  symlinkSync(openspec, installed);
  const searchPath = process.env['PATH'];
  if (!searchPath) throw new Error('PATH required for archive fixture');
  const env = {
    ...process.env,
    PATH: bin + delimiter + searchPath,
    FORCE_COLOR: '0',
    NO_COLOR: undefined,
    XDG_CONFIG_HOME: join(directory, 'config'),
    XDG_DATA_HOME: join(directory, 'user-data'),
    HOME: join(directory, 'home'),
    OPENSPEC_TELEMETRY: '0',
  };
  function lookup(
    args: string[],
    expectedCode = 0,
    executable = join(import.meta.dir, 'archive-inputs.ts'),
  ): string {
    const invoked = Bun.spawnSync([process.execPath, executable, ...args], {
      cwd: directory,
      env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(invoked.exitCode, invoked.stderr.toString()).toBe(expectedCode);
    if (expectedCode === 0) return invoked.stdout.toString();
    expect(invoked.stdout.toString()).toBe('');
    return invoked.stderr.toString();
  }
  function replaceCli(exit: number, stdout: string, stderr: string) {
    rmSync(installed);
    writeFileSync(
      installed,
      [
        '#!' + process.execPath,
        "import { writeSync } from 'node:fs';",
        "const expected = ['instructions', 'archive', '--change', 'architecture', '--json'];",
        'if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(expected)) process.exit(99);',
        `writeSync(1, ${JSON.stringify(stdout)});`,
        `writeSync(2, ${JSON.stringify(stderr)});`,
        'process.exitCode = ' + String(exit) + ';',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
  }
  return { change, directory, runText, lookup, replaceCli };
}

test('the installed single and bulk archive lookups read the selected disposable change', () => {
  const { change, directory, lookup, runText } = archiveFixture();
  const schema = resolve(change, '../../schemas/twilight-v1/schema.yaml');
  writeFileSync(
    schema,
    readFileSync(schema, 'utf8').replace('  tracks: tasks.md', '  tracks: tracking.md'),
  );
  writeFileSync(join(change, 'tasks.md'), '- [x] Decoy artifact\n');
  writeFileSync(
    join(change, 'tracking.md'),
    '- [x] Finished\n  + [ ] Nested\n1. [~] Partial\n- [ ]\n',
  );
  const executable = join(directory, 'tools/tool-workflows/src/archive-inputs.ts');
  mkdirSync(dirname(executable), { recursive: true });
  symlinkSync(join(import.meta.dir, 'archive-inputs.ts'), executable);
  for (const operation of ['archive', 'bulk-archive']) {
    for (const guide of [
      `.agents/skills/openspec-${operation}-change/SKILL.md`,
      `.agents/skills/source-command-opsx-${operation}/SKILL.md`,
      `.claude/skills/openspec-${operation}-change/SKILL.md`,
      `.claude/commands/opsx/${operation}.md`,
    ]) {
      const examples: string[] = [];
      const document = fromMarkdown(
        readFileSync(resolve(import.meta.dir, '../../..', guide), 'utf8'),
      );
      const taskCommands: string[] = [];
      visit(document, 'inlineCode', ({ value }) => {
        if (value.startsWith('openspec instructions apply ')) taskCommands.push(value);
      });
      // Proof: counting the published literal checkboxes missed tasks from this schema's tracking file.
      const [taskCommand] = taskCommands;
      if (
        taskCommands.length !== 1 ||
        taskCommand !== 'openspec instructions apply --change "<name>" --json'
      )
        throw new Error('Missing native task lookup in ' + guide);
      const args = taskCommand
        .split(' ')
        .slice(1)
        .map((word) => (word === '"<name>"' ? 'architecture' : word));
      expect(nativeApply(runText(...args)), guide).toMatchObject({
        taskTrackingConfigured: true,
        progress: { total: 4, complete: 1, remaining: 3 },
      });
      visit(document, 'code', (block) => {
        if (
          block.lang === 'bash' &&
          block.value.startsWith('bun ') &&
          block.value.includes(' --change ')
        )
          examples.push(block.value);
      });
      const [example] = examples;
      const match = example?.match(
        /^bun (tools\/tool-workflows\/src\/[a-z-]+\.ts) --change "<name>"$/,
      );
      if (examples.length !== 1 || !match?.[1])
        throw new Error(`Unexpected archive lookup in ${guide}`);
      // Only the archive-inputs executable is present under this fixture path.
      const reply: unknown = JSON.parse(
        lookup(['--change', 'architecture'], 0, join(directory, match[1])),
      );
      expect(reply, guide).toMatchObject({
        status: 'available',
        inputs: { changeName: 'architecture', root: { path: directory } },
      });
    }
  }
});

/** Resolve the installed helper advertised by this guide, including command-only installations. */
function publishedMove(guide: string): string {
  const file = resolve(import.meta.dir, '../../..', guide);
  const asset = 'scripts/archive-move.sh';
  const moves: string[] = [];
  const links: string[] = [];
  const document = fromMarkdown(readFileSync(file, 'utf8'));
  visit(document, 'code', ({ lang, value }) => {
    if (lang === 'bash' && value.startsWith('bash ')) moves.push(value);
  });
  visit(document, 'link', ({ url }) => {
    if (url === asset) links.push(url);
  });
  expect(moves, guide).toEqual([
    'bash "<workflow-dir>/scripts/archive-move.sh" "<changeRoot>" "<planningHome.changesDir>"',
  ]);
  expect(links, guide).toEqual([asset]);
  return join(dirname(file), asset);
}

test('published archive moves refuse collisions and preserve approved store changes', () => {
  const { change, directory, runText } = archiveFixture();
  const store = join(directory, 'registered store');
  runText('store', 'setup', 'outside', '--path', store, '--no-init-git', '--json');
  runText('new', 'change', '2001-05-09-architecture', '--store', 'outside', '--json');
  const native = JSON.parse(
    runText('status', '--change', '2001-05-09-architecture', '--store', 'outside', '--json'),
  ) as { changeRoot: string; planningHome: { changesDir: string } };
  const archived = join(native.planningHome.changesDir, 'archive');
  const datedName = '2001-05-09-architecture';
  const target = join(archived, datedName);
  expect(native.changeRoot).toBe(join(store, 'openspec/changes', datedName));
  mkdirSync(archived, { recursive: true });
  const meta = readFileSync(join(native.changeRoot, '.openspec.yaml'), 'utf8');
  writeFileSync(join(native.changeRoot, 'tasks.md'), '- [ ] Explicitly confirmed pending task\n');
  const clock = join(directory, 'clock');
  mkdirSync(clock);
  writeFileSync(join(clock, 'date'), '#!/bin/sh\n[ "$1" = +%F ] && echo 2030-07-18\n', {
    mode: 0o755,
  });
  const silentSkip = join(directory, 'silent-skip');
  mkdirSync(silentSkip);
  writeFileSync(join(silentSkip, 'mv'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const otherMove = join(directory, 'competing-move');
  mkdirSync(otherMove);
  writeFileSync(
    join(otherMove, 'mv'),
    '#!/bin/bash\nsource="${@: -2:1}"\ncommand -p mv -- "$source" "$source.elsewhere"\n',
    { mode: 0o755 },
  );
  const basePath = process.env['PATH'];
  if (!basePath) throw new Error('PATH required for archive move fixtures');
  const commandPath = clock + delimiter + basePath;
  for (const operation of ['archive', 'bulk-archive']) {
    for (const guide of [
      `.agents/skills/openspec-${operation}-change/SKILL.md`,
      `.agents/skills/source-command-opsx-${operation}/SKILL.md`,
      `.claude/skills/openspec-${operation}-change/SKILL.md`,
      `.claude/commands/opsx/${operation}.md`,
    ]) {
      const script = publishedMove(guide);
      function move(source: string, path = commandPath) {
        return Bun.spawnSync(
          ['bash', '--noprofile', '--norc', script, source, native.planningHome.changesDir],
          {
            cwd: directory,
            env: { PATH: path, BASH_ENV: '' },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
          },
        );
      }
      // A different store can have an active change with the same name.
      const wrongStore = move(change);
      expect(wrongStore.exitCode, guide).not.toBe(0);
      expect(readFileSync(join(change, 'proposal.md'), 'utf8')).toBe('Architecture change\n');
      // Some no-clobber implementations return success without moving the source.
      expect(
        move(native.changeRoot, silentSkip + delimiter + commandPath).exitCode,
        guide,
      ).not.toBe(0);
      mkdirSync(target);
      const concurrent = move(native.changeRoot, otherMove + delimiter + commandPath);
      expect(concurrent.exitCode, guide).not.toBe(0);
      expect(concurrent.stdout.toString(), guide).toBe('');
      renameSync(native.changeRoot + '.elsewhere', native.changeRoot);
      rmSync(target, { recursive: true });
      for (const collision of ['empty', 'occupied', 'dangling']) {
        if (collision === 'dangling') symlinkSync(join(directory, 'absent'), target);
        else mkdirSync(target);
        if (collision === 'occupied') writeFileSync(join(target, 'original'), 'untouched');
        expect(move(native.changeRoot).exitCode, guide + ' ' + collision).not.toBe(0);
        expect(existsSync(join(target, datedName)), guide).toBe(false);
        expect(readFileSync(join(native.changeRoot, '.openspec.yaml'), 'utf8')).toBe(meta);
        if (collision === 'occupied')
          expect(readFileSync(join(target, 'original'), 'utf8')).toBe('untouched');
        rmSync(target, { recursive: true });
      }
      expect(move(native.changeRoot).exitCode, guide).toBe(0);
      expect(existsSync(native.changeRoot)).toBe(false);
      expect(readFileSync(join(target, '.openspec.yaml'), 'utf8')).toBe(meta);
      expect(readFileSync(join(target, 'tasks.md'), 'utf8')).toContain(
        'Explicitly confirmed pending task',
      );
      const undated = join(native.planningHome.changesDir, 'architecture');
      renameSync(target, undated);
      const moved = move(undated);
      expect(moved.exitCode, moved.stderr.toString()).toBe(0);
      expect(moved.stdout.toString().trim()).toBe(join(archived, '2030-07-18-architecture'));
      renameSync(join(archived, '2030-07-18-architecture'), native.changeRoot);
      expect(readFileSync(join(change, 'proposal.md'), 'utf8')).toBe('Architecture change\n');
    }
  }
});

test('read-only archive inputs distinguish native optional absence, configured store inputs and unreadability', () => {
  const { change, directory, runText, lookup } = archiveFixture();
  const args = ['--change', 'architecture'];
  const config = join(directory, 'openspec/config.yaml');
  const absent = JSON.parse(lookup(args)) as unknown;
  expect(absent).toMatchObject({
    status: 'available',
    inputs: { changeName: 'architecture', root: { path: directory } },
  });
  expect(absent).not.toHaveProperty('inputs.context');
  const store = join(directory, 'registered');
  runText('store', 'setup', 'external', '--path', store, '--no-init-git', '--json');
  writeFileSync(
    join(store, 'openspec/config.yaml'),
    'schema: spec-driven\ncontext: Archive project facts\noperations:\n  archive:\n    guidance:\n      - Optional archive advice\n',
  );
  runText('new', 'change', 'architecture', '--store', 'external', '--json');
  expect(JSON.parse(lookup([...args, '--store', 'external'])) as unknown).toMatchObject({
    status: 'available',
    inputs: {
      context: 'Archive project facts',
      operationGuidance: ['Optional archive advice'],
      root: { path: store, store_id: 'external' },
    },
  });
  chmodSync(config, 0);
  // The pinned producer succeeds with blank optional fields and reports EACCES only on stderr.
  expect(lookup(args, 1)).toContain('EACCES');
  chmodSync(config, 0o644);
  writeFileSync(config, 'schema: twilight-v1\ncontext: [not a string]\n');
  expect(lookup(args, 1)).toContain("Invalid 'context'");
  writeFileSync(config, 'schema: twilight-v1\noperations:\n  archive:\n    guidance: invalid\n');
  expect(lookup(args, 1)).toContain("Guidance for operation 'archive'");
  writeFileSync(config, 'schema: twilight-v1\ncontext: Kept facts\noperations:\n  unknown: {}\n');
  const advisory = JSON.parse(lookup(args)) as Record<string, unknown>;
  expect(advisory).toMatchObject({ status: 'review', inputs: { context: 'Kept facts' } });
  expect(advisory['diagnostic']).toContain('Unknown operation ID');
  expect(lookup(['--change', 'absent'], 1)).toContain("Change 'absent' not found");
  expect(readFileSync(join(change, 'proposal.md'), 'utf8')).toBe('Architecture change\n');
});

test('archive input classification accepts old optional fields and only an identified missing capability', () => {
  const { lookup, replaceCli } = archiveFixture();
  const args = ['--change', 'architecture'];
  const identified =
    "Artifact 'archive' not found in schema 'example'. Valid artifacts:\n  proposal\n  tasks";
  const diagnostic = (message: string) =>
    JSON.stringify({ status: [{ severity: 'error', code: 'change_error', message }] });
  replaceCli(0, '{}', '');
  expect(JSON.parse(lookup(args)) as unknown).toEqual({ status: 'available', inputs: {} });
  const otherWarning = 'Warning: could not parse docs/cache.json (optional metadata); ignoring it.';
  replaceCli(0, '{"extended":true}', otherWarning);
  expect(JSON.parse(lookup(args)) as unknown).toEqual({
    status: 'review',
    inputs: { extended: true },
    diagnostic: otherWarning,
  });
  for (const [stdout, stderr] of [
    [diagnostic(identified), ''],
    ['', '✖ Error: ' + identified + '\n'],
  ]) {
    replaceCli(1, stdout ?? '', stderr ?? '');
    const answer = JSON.parse(lookup(args)) as Record<string, unknown>;
    expect(answer['status']).toBe('unavailable');
    expect(answer['diagnostic']).toContain('Valid artifacts');
    expect(answer['command']).toEqual([
      'openspec',
      'instructions',
      'archive',
      '--change',
      'architecture',
      '--json',
    ]);
  }
  for (const [code, stdout, stderr, reason] of [
    [0, '{wrong', '', 'JSON'],
    [0, '{wrong', 'upstream parse diagnostic', 'upstream parse diagnostic'],
    [0, '[]', '', 'object'],
    [0, '{"context":false}', '', 'context'],
    [0, '{"operationGuidance":[1]}', '', 'operationGuidance'],
    [1, diagnostic("Change 'archive' not found."), '', 'not found'],
    [1, '', 'support for transport unavailable', 'transport'],
    [1, diagnostic(identified), 'EACCES: read denied', 'EACCES'],
    [1, diagnostic(identified + '\nUnrelated failure'), '', 'Unrelated failure'],
    [0, diagnostic('input failed'), '', 'input failed'],
  ] as const) {
    replaceCli(code, stdout, stderr);
    expect(lookup(args, 1)).toContain(reason);
  }
});

test('the pinned CLI blocks planning while design.md is absent', () => {
  const { run } = newFixture();
  const status = run('status', '--change', 'architecture', '--json') as Status;
  expect(artifact(status, 'tasks').status).toBe('blocked');
  expect(artifact(status, 'tasks').missingDeps).toEqual(['design']);
  expect(artifact(status, 'design').status).toBe('ready');
  expect(status.nextSteps.join('\n')).toContain('instructions design');
  const tasks = run('instructions', 'tasks', '--change', 'architecture', '--json') as Instructions;
  expect(tasks.dependencies.map((entry) => `${entry.id}:${String(entry.done)}`)).toContain(
    'design:false',
  );
  const design = run(
    'instructions',
    'design',
    '--change',
    'architecture',
    '--json',
  ) as Instructions;
  expect(design.instruction).toContain('REQUIRED for every twilight-v1 change');
  expect(design.instruction).toContain('## Applicability');
});

test('an applicability-only design.md unblocks planning, and apply needs no verify.md', () => {
  const { change, run } = newFixture();
  writeFileSync(
    join(change, 'design.md'),
    '# Technical design\n\n## Applicability\n\nMechanically obvious: one renamed constant.\n',
  );
  const planning = run('status', '--change', 'architecture', '--json') as Status;
  expect(artifact(planning, 'design').status).toBe('done');
  expect(artifact(planning, 'tasks').status).toBe('ready');
  writeFileSync(join(change, 'tasks.md'), '# Implementation tasks\n\n- [ ] 1.1 Rename it.\n');
  // verify.md is deliberately absent: it is a handoff/archive obligation, not an
  // apply prerequisite. Assert the CLI's answer before the graph that produced it.
  const apply = run('instructions', 'apply', '--change', 'architecture', '--json') as {
    state: string;
  };
  expect(apply.state).toBe('ready');
  const planned = run('status', '--change', 'architecture', '--json') as Status;
  expect(artifact(planned, 'verify').status).toBe('ready');
  expect(planned.applyRequires).toEqual(['intent', 'specs', 'tasks']);
});

function syncPaths(status: unknown, ...selection: string[]) {
  return Bun.spawnSync([process.execPath, join(import.meta.dir, 'sync-paths.ts'), ...selection], {
    stdin: Buffer.from(JSON.stringify(status)),
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

test('sync maps native nested deltas without collapsing sibling names or widening a selection', () => {
  const { change, run } = newFixture('sdd-lean');
  const specs = join(change, 'specs');
  for (const area of ['billing', 'security']) {
    mkdirSync(join(specs, area, 'events'), { recursive: true });
    writeFileSync(join(specs, area, 'events/spec.md'), '# Delta\n');
  }
  const status = run('status', '--change', 'architecture', '--json');
  const roots = ['billing/events', 'example', 'security/events'];
  const paths = roots.map((id) => ({
    delta: join(specs, id, 'spec.md'),
    main: resolve(change, '../../specs', id, 'spec.md'),
  }));
  for (const [args, expected] of [
    [[], paths],
    [
      ['--only', paths[2]!.delta, paths[0]!.delta],
      [paths[0], paths[2]],
    ],
    [['--only'], []],
  ] as const) {
    const child = syncPaths(status, ...args);
    expect(child.exitCode, child.stderr.toString()).toBe(0);
    expect(JSON.parse(child.stdout.toString())).toEqual(expected);
  }
  for (const name of ['billing/events', join(specs, 'absent/spec.md')]) {
    const child = syncPaths(status, '--only', name);
    expect(child.exitCode).toBe(1);
    expect(child.stdout.toString()).toBe('');
    expect(child.stderr.toString()).toContain(name);
  }
});

test('sync uses only the advertised specs artifact, and refuses a malformed source mapping', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sync-root-'));
  fixtures.push(directory);
  const changeRoot = join(directory, 'change');
  const envelope = { planningHome: { root: directory }, changeRoot };
  const unrelated = { existingOutputPaths: [join(changeRoot, 'proposal.md')] };
  const empty = syncPaths({ ...envelope, artifactPaths: { intent: unrelated } });
  expect(empty.exitCode).toBe(0);
  expect(JSON.parse(empty.stdout.toString())).toEqual([]);
  for (const specs of [
    {},
    { existingOutputPaths: 'missing' },
    { existingOutputPaths: [join(directory, 'sibling/spec.md')] },
    { existingOutputPaths: [join(changeRoot, 'specs/example/notes.md')] },
  ]) {
    const rejected = syncPaths({ ...envelope, artifactPaths: { specs } });
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stdout.toString()).toBe('');
    expect(rejected.stderr.toString()).toMatch(/spec|delta/i);
  }
});

test('sync pairs nested paths in the selected standalone store', () => {
  const { change, run, runText } = newFixture('sdd-lean');
  const store = resolve(change, '../../../registered store');
  runText('store', 'setup', 'external', '--path', store, '--no-init-git', '--json');
  runText('new', 'change', 'architecture', '--store', 'external', '--json');
  const nested = 'design/people/spec.md';
  const delta = join(store, 'openspec/changes/architecture/specs', nested);
  mkdirSync(dirname(delta), { recursive: true });
  writeFileSync(delta, '# Delta\n');
  const native = run('status', '--change', 'architecture', '--json', '--store', 'external');
  const pairs = syncPaths(native, '--only', delta);
  expect(pairs.exitCode, pairs.stderr.toString()).toBe(0);
  expect(JSON.parse(pairs.stdout.toString())).toEqual([
    { delta, main: join(store, 'openspec/specs', nested) },
  ]);
});

test('the bulk archive guide reads native operations from a nested delta with proposed and fenced headings', () => {
  const { change, run } = newFixture('sdd-lean');
  writeFileSync(
    join(change, 'proposal.md'),
    '## Why\n\nA valid proposal.\n\n## What Changes\n\n- Update the contract.\n',
  );
  const nested = join(change, 'specs/identity/events');
  mkdirSync(nested, { recursive: true });
  writeFileSync(
    join(nested, 'spec.md'),
    [
      '## ADDED Requirements',
      '### Requirement: Publish event',
      'The API SHALL publish an event.',
      '#### Scenario: Stored event',
      '- **WHEN** the request succeeds',
      '- **THEN** the event is stored',
      '```md',
      '### Requirement: Example heading',
      '```',
      '',
      '## ADDED Requirements — proposal only',
      '### Requirement: Future operation',
      'The API SHALL eventually support a second operation.',
    ].join('\n'),
  );
  const guide = readFileSync(
    resolve(import.meta.dir, '../../../.agents/skills/openspec-bulk-archive-change/SKILL.md'),
    'utf8',
  );
  const command = /`(openspec show "<name>" [^`]+)`/.exec(guide)?.[1];
  if (!command) throw new Error('Missing native delta lookup in the bulk archive guide');
  const { deltas } = run(
    ...command
      .split(' ')
      .slice(1)
      .map((arg) => (arg === '"<name>"' ? 'architecture' : arg)),
  ) as {
    deltas: { spec: string; operation: string; requirement: { name: string } }[];
  };
  expect(
    deltas.map(({ spec, operation, requirement }) => [spec, operation, requirement.name]),
  ).toEqual([['identity/events', 'ADDED', 'Publish event']]);
});

test('bulk archive groups only the selected full capability paths from one store', () => {
  const { change, run } = newFixture('sdd-lean');
  const directory = resolve(change, '../../..');
  const source = join(change, 'specs');
  rmSync(join(source, 'example'), { recursive: true });
  for (const capability of ['billing/events', 'identity/events']) {
    mkdirSync(join(source, capability), { recursive: true });
    writeFileSync(join(source, capability, 'spec.md'), 'Contract');
  }
  const peer = join(dirname(change), 'peer');
  cpSync(change, peer, { recursive: true });
  rmSync(join(peer, 'specs/billing'), { recursive: true });
  const saveStatus = (name: string) => {
    const file = join(directory, name + '.json');
    writeFileSync(file, JSON.stringify(run('status', '--change', name, '--json')));
    return file;
  };
  const named = [saveStatus('architecture'), saveStatus('peer')] as const;
  const guide = readFileSync(
    resolve(import.meta.dir, '../../../.agents/skills/openspec-bulk-archive-change/SKILL.md'),
    'utf8',
  );
  const examples: string[] = [];
  visit(fromMarkdown(guide), 'code', (block) => {
    if (block.lang === 'bash' && block.value.includes(' --batch ')) examples.push(block.value);
  });
  expect(examples).toEqual([
    'bun tools/tool-workflows/src/sync-paths.ts --batch "<first-status.json>" "<second-status.json>"',
  ]);
  const batch = (...files: string[]) =>
    Bun.spawnSync([process.execPath, join(import.meta.dir, 'sync-paths.ts'), '--batch', ...files], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
  const actual = batch(...named);
  expect(actual.exitCode, actual.stderr.toString()).toBe(0);
  expect(JSON.parse(actual.stdout.toString())).toEqual({
    changes: [
      { change: 'architecture', capabilities: ['billing/events', 'identity/events'] },
      { change: 'peer', capabilities: ['identity/events'] },
    ],
    conflicts: [{ capability: 'identity/events', changes: ['architecture', 'peer'] }],
  });
  const peerStatus = JSON.parse(readFileSync(named[1], 'utf8')) as {
    planningHome: { root: string };
    artifactPaths: Record<string, unknown>;
  };
  delete peerStatus.artifactPaths['specs'];
  writeFileSync(named[1], JSON.stringify(peerStatus));
  const noSpecs = batch(...named);
  expect(noSpecs.exitCode).toBe(0);
  expect(JSON.parse(noSpecs.stdout.toString())).toMatchObject({
    changes: [{ change: 'architecture' }, { change: 'peer', capabilities: [] }],
    conflicts: [],
  });
  peerStatus.planningHome.root = join(directory, 'other-store');
  writeFileSync(named[1], JSON.stringify(peerStatus));
  for (const files of [[], [named[0], named[0]], named]) {
    const rejected = batch(...files);
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stdout.toString()).toBe('');
  }
});

test('published funnel requirements retain anonymous entry and exclude retired prospect sign-in', () => {
  const workspace = resolve(import.meta.dir, '../../..');
  const capabilities = ['request-windows', 'build-experience', 'prospect-sign-out', 'funnel-scope'];
  const changes = new Set<string>();
  const published = new Map<string, string[]>();
  function keep(capability: string, name: string) {
    const names = published.get(capability) ?? [];
    names.push(name);
    published.set(capability, names);
  }
  function show(name: string, type: 'change' | 'spec') {
    const command = Bun.spawnSync(
      [process.execPath, openspec, 'show', name, '--type', type, '--json'],
      { cwd: workspace, env: { ...process.env, OPENSPEC_TELEMETRY: '0' } },
    );
    expect(command.exitCode).toBe(0);
    return JSON.parse(command.stdout.toString()) as {
      requirements: { name: string }[];
      deltas: {
        spec: string;
        operation: string;
        requirement?: { name: string };
        rename?: { to: string };
      }[];
    };
  }
  for (const capability of capabilities) {
    if (existsSync(join(workspace, 'openspec/specs', capability, 'spec.md'))) {
      for (const { name } of show(capability, 'spec').requirements) keep(capability, name);
    }
    const glob = new Bun.Glob(`*/specs/${capability}/spec.md`);
    for (const path of glob.scanSync({ cwd: join(workspace, 'openspec/changes') })) {
      changes.add(path.slice(0, path.indexOf('/')));
    }
  }
  for (const change of changes) {
    for (const delta of show(change, 'change').deltas) {
      if (delta.operation === 'ADDED' || delta.operation === 'MODIFIED') {
        if (!delta.requirement) throw new Error(`Missing requirement in ${change}/${delta.spec}`);
        keep(delta.spec, delta.requirement.name);
      }
      if (delta.operation === 'RENAMED' && delta.rename) keep(delta.spec, delta.rename.to);
    }
  }
  expect(published.get('funnel-scope')).toContain('One conversation design');
  expect(published.get('request-windows')).toContain('General request window over every route');
  expect(published.get('build-experience')).toContain('Customer conversation');
  expect(published.get('prospect-sign-out') ?? []).not.toContain('Explicit prospect sign-out');
  expect(published.get('request-windows')).not.toContain(
    'Per-path windows include the OIDC routes',
  );
  expect(published.get('build-experience')).not.toContain('Google sign-in');
  expect(published.get('build-experience')).not.toContain('Brief, preview and conversion');
});

for (const schema of ['sdd-lean', 'sdd-plus-superpowers', 'twilight-v1'] as const) {
  test(`${schema} apply requires an authored task even if the template examples are ticked`, () => {
    const { change, run } = newFixture(schema);
    for (const name of ['brainstorm.md', 'design.md', 'plan.md'])
      writeFileSync(join(change, name), 'Prepared\n');
    const instructions = run('instructions', 'tasks', '--change', 'architecture', '--json') as {
      template: string;
    };
    const tracking = join(change, 'tasks.md');
    const apply = () => run('instructions', 'apply', '--change', 'architecture', '--json');
    // Proof: verbatim templates exposed four, four and one sample tasks through native apply.
    for (const draft of [instructions.template.replaceAll('[ ]', '[x]'), instructions.template]) {
      writeFileSync(tracking, draft);
      expect(apply()).toMatchObject({
        state: 'blocked',
        progress: { total: 0, complete: 0, remaining: 0 },
        tasks: [],
      });
    }
    writeFileSync(tracking, instructions.template + '\n- [ ] Record the failed payment\n');
    expect(apply()).toMatchObject({
      state: 'ready',
      progress: { total: 1, complete: 0, remaining: 1 },
      tasks: [{ description: 'Record the failed payment', done: false }],
    });
    writeFileSync(tracking, instructions.template + '\n- [x] Record the failed payment\n');
    expect(apply()).toMatchObject({
      state: 'all_done',
      progress: { total: 1, complete: 1, remaining: 0 },
      tasks: [{ description: 'Record the failed payment', done: true }],
    });
  });
}

for (const [schema, samples] of [
  [
    'sdd-lean',
    [
      '1.1 <!-- What changes --> — test: <!-- test that proves it -->',
      '2.2 <!-- Safety check added --> — test: <!-- positive -->; negative: <!-- fault injected, test that observed the failure -->',
    ],
  ],
  ['sdd-plus-superpowers', ['1.1 <!-- Task description -->']],
  ['twilight-v1', ['1.1 Deliver the named behavior and evidence.']],
] as const) {
  test(`${schema} reporters identify previously published example tasks at their source`, () => {
    const { change, runText } = newFixture(schema);
    for (const name of ['brainstorm.md', 'design.md', 'plan.md'])
      writeFileSync(join(change, name), 'Prepared\n');
    const source = join(change, 'tasks.md');
    const apply = () => runText('instructions', 'apply', '--change', 'architecture', '--json');
    for (const sample of samples) {
      for (const mark of [' ', 'x']) {
        writeFileSync(source, `- [x] Preserve the directory\n- [${mark}] ${sample}\n`);
        const native = apply();
        for (const args of [[], ['--pending']])
          projectWorkflow(
            'task-completion',
            native,
            change,
            source + ':2 contains an unfilled task template',
            args,
          );
        const custom = { ...nativeApply(native), schemaName: 'client-checklist' };
        expect(projectWorkflow('task-completion', JSON.stringify(custom), change)).toMatchObject({
          status: mark === 'x' ? 'complete' : 'incomplete',
        });
      }
    }
    writeFileSync(source, '- [ ] 1.1 Preserve <!-- original --> the directory\n');
    expect(projectWorkflow('task-completion', apply(), change)).toMatchObject({
      status: 'incomplete',
    });
  });
}
