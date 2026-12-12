import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

const repository = resolve(import.meta.dir, '../../..');
const cli = join(import.meta.dir, 'generate.ts');
let fixture: string;
const skill = '.agents/skills/openspec-archive-change/SKILL.md';
const bulkSkill = '.agents/skills/openspec-bulk-archive-change/SKILL.md';
const variant = '.claude/commands/opsx/archive.md';
const prettierrc = '.prettierrc.json';

// These CLI cases run up to four fresh processes, each formatting 40 workflows.
// The parallel CI gate exceeded Bun's five-second default and killed a healthy
// child (exitCode: null). The `test` target's `--timeout` bounds each whole case,
// not the generator's latency; docs/test-budgets.md has its measurements.
// Proof: adding 1500ms before each real spawn made 'generation restores a missing
// installed variant' fail on Expected: 0 / Received: null at the default deadline;
// the same delayed case passed in 9.63s with a 30-second budget. The delay was removed.

/**
 * chmod 000 denies nothing to uid 0, so under root every "unreadable" case below
 * would pass while proving nothing. Fail loudly instead of reporting a green.
 *
 * Proof: `bun test --preload <file setting process.getuid = () => 0> ... -t
 * unreadable` failed all three cases on `error: Running as root: chmod 000
 * still reads, so this fault test cannot fail`, where without this call they
 * report green. Real uid 0 was not exercised; the condition was simulated.
 */
function assertFaultCanBite(): void {
  const uid = process.getuid?.();
  if (uid === undefined)
    throw new Error('No uid on this platform: a chmod-000 fault cannot be proven here');
  if (uid === 0)
    throw new Error('Running as root: chmod 000 still reads, so this fault test cannot fail');
}

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'workflow-test-'));
  cpSync(join(repository, '.agents/skills'), join(fixture, '.agents/skills'), { recursive: true });
  cpSync(join(repository, '.claude'), join(fixture, '.claude'), { recursive: true });
  cpSync(join(repository, prettierrc), join(fixture, prettierrc));
});
afterEach(() => {
  rmSync(fixture, { recursive: true, force: true });
});

function run(mode = '--check') {
  return Bun.spawnSync([process.execPath, cli, mode, fixture], { stdout: 'pipe', stderr: 'pipe' });
}

test('generation repairs a divergent provider command and preserves provider invocations', () => {
  writeFileSync(join(fixture, variant), 'corrupted workflow\n');
  const rejected = run();
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(variant);
  const generated = run('--write');
  expect(generated.exitCode).toBe(0);
  expect(readFileSync(join(fixture, variant), 'utf8')).toContain('`/opsx:archive');
  expect(
    readFileSync(join(fixture, '.claude/skills/openspec-archive-change/SKILL.md'), 'utf8'),
  ).toContain('`/opsx:archive');
  expect(readFileSync(join(fixture, skill), 'utf8')).toContain('`/openspec-archive-change');
  expect(run().exitCode).toBe(0);
});

for (const [command, skillName] of [
  ['new', 'new-change'],
  ['ff', 'ff-change'],
  ['sync', 'sync-specs'],
  ['explore', 'explore'],
  ['archive', 'archive-change'],
  ['bulk-archive', 'bulk-archive-change'],
  ['continue', 'continue-change'],
  ['apply', 'apply-change'],
  ['onboard', 'onboard'],
  ['verify', 'verify-change'],
] as const) {
  test(`the ${command} author edits one body for every client`, () => {
    const owner = `.agents/skills/openspec-${skillName}/SKILL.md`;
    const copy = `.agents/skills/source-command-opsx-${command}/SKILL.md`;
    const ownerPath = join(fixture, owner);
    writeFileSync(
      ownerPath,
      readFileSync(ownerPath, 'utf8') + '\nFixture: use `/openspec-continue-change`.\n',
    );
    expect(run('--check').exitCode).toBe(1);
    const generated = run('--write');
    expect(generated.exitCode, generated.stderr.toString()).toBe(0);
    for (const path of [
      copy,
      `.claude/commands/opsx/${command}.md`,
      `.claude/skills/openspec-${skillName}/SKILL.md`,
    ]) {
      expect(readFileSync(join(fixture, path), 'utf8'), path).toContain(
        'Fixture: use `/opsx:continue`.',
      );
    }
    expect(run('--check').exitCode).toBe(0);
  });
}

test('the new-change store guidance propagates without rewriting either invocation form', () => {
  const owner = '.agents/skills/openspec-new-change/SKILL.md';
  const guidance = /^\*\*Store selection:\*\* .+$/m;
  const edited = '**Store selection:** Use the fixture store.';
  const expected = new Map<string, string>();
  for (const pattern of [
    '.agents/skills/*/SKILL.md',
    '.claude/skills/*/SKILL.md',
    '.claude/commands/opsx/*.md',
  ]) {
    for (const pathname of new Bun.Glob(pattern).scanSync({ cwd: fixture })) {
      const text = readFileSync(join(fixture, pathname), 'utf8');
      if (guidance.test(text)) expected.set(pathname, text.replace(guidance, edited));
    }
  }
  const ownerText = readFileSync(join(fixture, owner), 'utf8');
  writeFileSync(join(fixture, owner), ownerText.replace(guidance, edited));
  expect(run('--write').exitCode).toBe(0);
  for (const [pathname, text] of expected) {
    expect(readFileSync(join(fixture, pathname), 'utf8'), pathname).toBe(text);
  }
  expect(run().exitCode).toBe(0);
});

test('migrated command skills require explicit invocation and retain the provider commands', () => {
  const wrapped = '.agents/skills/source-command-opsx-new';
  const metadata = join(fixture, wrapped, 'agents/openai.yaml');
  const command = join(fixture, '.claude/commands/opsx/new.md');
  const previous = readFileSync(command, 'utf8');
  const generated = run('--write');
  expect(generated.stderr.toString()).toBe('');
  expect(generated.exitCode).toBe(0);
  expect(readFileSync(join(fixture, wrapped, 'SKILL.md'), 'utf8')).toContain(
    '\ndisable-model-invocation: true\n',
  );
  expect(Bun.YAML.parse(readFileSync(metadata, 'utf8'))).toMatchObject({
    policy: { allow_implicit_invocation: false },
  });
  expect(readFileSync(command, 'utf8')).toBe(previous);
  writeFileSync(metadata, 'policy:\n  allow_implicit_invocation: true\n');
  const rejected = run();
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(wrapped + '/agents/openai.yaml');
});

test('every canonical Codex workflow requires explicit invocation', () => {
  const generated = run('--write');
  expect(generated.exitCode, generated.stderr.toString()).toBe(0);
  const skills = [...new Bun.Glob('.agents/skills/openspec-*/SKILL.md').scanSync({ cwd: fixture })];
  expect(skills).toHaveLength(10);
  for (const skill of skills) {
    const metadata = skill.replace(/SKILL\.md$/, 'agents/openai.yaml');
    expect(Bun.YAML.parse(readFileSync(join(fixture, metadata), 'utf8')), metadata).toMatchObject({
      policy: { allow_implicit_invocation: false },
    });
  }
  const metadata = '.agents/skills/openspec-apply-change/agents/openai.yaml';
  writeFileSync(join(fixture, metadata), 'policy:\n  allow_implicit_invocation: true\n');
  const rejected = run();
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(metadata);
});

test('both Claude names require explicit invocation and deliver the same workflow body', () => {
  const generated = run('--write');
  expect(generated.exitCode, generated.stderr.toString()).toBe(0);
  const commands = [...new Bun.Glob('.claude/commands/opsx/*.md').scanSync({ cwd: fixture })];
  expect(commands.length).toBeGreaterThan(0);
  for (const path of commands) {
    const command = readFileSync(join(fixture, path), 'utf8');
    const owner = /<!-- Generated by tool-workflows from (\.agents\/skills\/[^ ]+);/.exec(
      command,
    )?.[1];
    if (!owner) throw new Error('Missing skill owner for ' + path);
    const alias = readFileSync(join(fixture, owner.replace('.agents/', '.claude/')), 'utf8');
    const frontMatter = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
    const commandParts = frontMatter.exec(command);
    const aliasParts = frontMatter.exec(alias);
    const commandHeader = commandParts?.[1];
    const aliasHeader = aliasParts?.[1];
    if (!commandHeader || !aliasHeader)
      throw new Error('Missing workflow front matter for ' + path);
    expect(Bun.YAML.parse(aliasHeader), path).toHaveProperty('disable-model-invocation', true);
    expect(Bun.YAML.parse(commandHeader), path).toHaveProperty('disable-model-invocation', true);
    expect(aliasParts[2], path).toBe(commandParts[2]);
  }
});

test('generation restores a missing installed variant', () => {
  rmSync(join(fixture, variant));
  expect(run().exitCode).toBe(1);
  expect(run().stderr.toString()).toContain(variant);
  expect(run('--write').exitCode).toBe(0);
  expect(run().exitCode).toBe(0);
});

for (const source of [skill, '.agents/skills/openspec-ff-change/SKILL.md']) {
  for (const fault of ['absent', 'unreadable'] as const) {
    test(`${fault} canonical ${source} blocks check and generation`, () => {
      if (fault === 'absent') rmSync(join(fixture, source));
      else {
        assertFaultCanBite();
        chmodSync(join(fixture, source), 0);
      }
      for (const mode of ['--check', '--write']) {
        const rejected = run(mode);
        expect(rejected.exitCode).toBe(1);
        expect(rejected.stderr.toString()).toContain(source);
      }
      if (fault === 'unreadable') chmodSync(join(fixture, source), 0o600);
    });
  }
}

test('an unreadable installed variant fails check', () => {
  assertFaultCanBite();
  chmodSync(join(fixture, variant), 0);
  const rejected = run();
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(variant);
  chmodSync(join(fixture, variant), 0o600);
});

test('one authored skill restores a missing alias and supplies every published description', () => {
  const owner = '.agents/skills/openspec-ff-change/SKILL.md';
  const alias = '.agents/skills/source-command-opsx-ff';
  const description = 'Prepare the remaining artifacts for implementation.';
  const previous = readFileSync(join(fixture, owner), 'utf8');
  writeFileSync(
    join(fixture, owner),
    previous.replace(/^description:.*$/m, 'description: ' + description),
  );
  rmSync(join(fixture, alias), { recursive: true });
  expect(run().exitCode).toBe(1);
  expect(run('--write').exitCode).toBe(0);
  for (const path of [
    alias + '/SKILL.md',
    '.claude/skills/openspec-ff-change/SKILL.md',
    '.claude/commands/opsx/ff.md',
  ]) {
    const text = readFileSync(join(fixture, path), 'utf8');
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
    if (!frontmatter) throw Error('Missing generated frontmatter in ' + path);
    const header: unknown = Bun.YAML.parse(frontmatter);
    expect(header).toMatchObject({ description });
    expect(text).toContain('Generated by tool-workflows from ' + owner);
  }
  expect(run().exitCode).toBe(0);
});

test('a blank authored description stops publication before changing any client', () => {
  const source = join(fixture, skill);
  const original = readFileSync(source, 'utf8');
  writeFileSync(source, original.replace(/^description:.*$/m, "description: '  '"));
  const installed = join(fixture, variant);
  const previous = readFileSync(installed, 'utf8');
  const rejected = run('--write');
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(skill);
  expect(readFileSync(installed, 'utf8')).toBe(previous);
});

test('archive installations receive the canonical portable script', () => {
  const asset = 'scripts/archive-move.sh';
  const owner = join(fixture, '.agents/skills/openspec-archive-change', asset);
  const installed = join(fixture, '.claude/commands/opsx', asset);
  const amended = readFileSync(owner, 'utf8') + '\n# Test fixture revision.\n';
  writeFileSync(owner, amended);
  expect(run().exitCode).not.toBe(0);
  expect(run('--write').exitCode).toBe(0);
  expect(readFileSync(installed, 'utf8')).toBe(amended);
  expect(run().exitCode).toBe(0);
});

test('an empty authored workflow aborts before any client file is replaced', () => {
  const owner = '.agents/skills/openspec-apply-change/SKILL.md';
  const path = join(fixture, owner);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, original.slice(0, original.indexOf('\n---\n', 3) + 5) + '\n');
  writeFileSync(join(fixture, variant), 'unchanged probe\n');
  const attempt = run('--write');
  expect(attempt.exitCode).not.toBe(0);
  expect(attempt.stderr.toString()).toContain('Empty workflow body: ' + owner);
  expect(readFileSync(join(fixture, variant), 'utf8')).toBe('unchanged probe\n');
});

test('archive policy changes propagate to bulk and command forms', () => {
  const original = readFileSync(join(fixture, skill), 'utf8');
  writeFileSync(
    join(fixture, skill),
    original.replace(
      'Keep the same selected-root flags',
      'Report this probe. Keep the same selected-root flags',
    ),
  );
  expect(run().exitCode).toBe(1);
  expect(run('--write').exitCode).toBe(0);
  for (const pathname of [
    variant,
    bulkSkill,
    '.agents/skills/source-command-opsx-archive/SKILL.md',
    '.claude/commands/opsx/bulk-archive.md',
  ]) {
    expect(readFileSync(join(fixture, pathname), 'utf8')).toContain('Report this probe.');
  }
  expect(run().exitCode).toBe(0);
});

for (const [source, previous, replacement] of [
  [skill, 'description:', 'missing-description:'],
  ['.agents/skills/openspec-new-change/SKILL.md', '**Store selection:', '**No store selection:'],
  ['.agents/skills/openspec-explore/SKILL.md', '**Store selection:', '**No store selection:'],
  [skill, '**Load current archive inputs', '**Missing archive inputs'],
  [bulkSkill, '**Load current archive inputs', '**Missing archive inputs'],
] as const) {
  test(`damaged source boundary ${previous} in ${source} stops generation before writes`, () => {
    const original = readFileSync(join(fixture, source), 'utf8');
    writeFileSync(join(fixture, source), original.replace(previous, replacement));
    writeFileSync(join(fixture, variant), 'unchanged probe\n');
    const rejected = run('--write');
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stderr.toString()).toContain(source);
    expect(readFileSync(join(fixture, variant), 'utf8')).toBe('unchanged probe\n');
  });
}

test('unsupported CLI arguments fail without writing', () => {
  expect(run('--unknown').exitCode).toBe(1);
});

test('an unrecognized workflow source cannot be silently omitted', () => {
  const source = '.agents/skills/openspec-unrecognized';
  cpSync(join(fixture, '.agents/skills/openspec-ff-change'), join(fixture, source), {
    recursive: true,
  });
  const rejected = run('--write');
  expect(rejected.exitCode).toBe(1);
  expect(rejected.stderr.toString()).toContain(source);
});

for (const stray of [
  '.claude/commands/opsx/stray.md',
  '.claude/skills/openspec-explore/REFERENCE.md',
  '.agents/skills/source-command-opsx-new/NOTES.md',
]) {
  // Proof: with the scan replaced by `void ownedRoots;` all three cases failed
  // on `Expected: 1 / Received: 0`; --check only ever compared its own set.
  test(`an added file under a generated output root is refused: ${stray}`, () => {
    writeFileSync(join(fixture, stray), 'added by hand\n');
    for (const mode of ['--check', '--write']) {
      const rejected = run(mode);
      expect(rejected.exitCode).toBe(1);
      expect(rejected.stderr.toString()).toContain(stray);
    }
  });
}

// Proof: with markGenerated returning its input, this failed on `Expected to
// contain: "<!-- Generated by tool-workflows from
// .agents/skills/openspec-ff-change/SKILL.md; edit that file, not this copy. -->"`.
// With the marker strip removed from readSource it failed on the re-check line
// instead, `Expected: 0 / Received: 1`, markers stacked one per run.
test('a generated copy names the file a human should edit instead', () => {
  expect(run('--write').exitCode).toBe(0);
  const marks: [string, string][] = [
    ['.claude/skills/openspec-ff-change/SKILL.md', '.agents/skills/openspec-ff-change/SKILL.md'],
    ['.claude/commands/opsx/new.md', '.agents/skills/openspec-new-change/SKILL.md'],
    ['.claude/skills/openspec-bulk-archive-change/SKILL.md', bulkSkill],
    [
      '.agents/skills/source-command-opsx-ff/SKILL.md',
      '.agents/skills/openspec-ff-change/SKILL.md',
    ],
  ];
  for (const [copy, owner] of marks) {
    expect(readFileSync(join(fixture, copy), 'utf8')).toContain(
      `<!-- Generated by tool-workflows from ${owner}; edit that file, not this copy. -->`,
    );
  }
  for (const owner of [skill, bulkSkill])
    expect(readFileSync(join(fixture, owner), 'utf8')).not.toContain('Generated by tool-workflows');
  // Re-running must not stack a second marker on an explicit alias.
  expect(run('--write').exitCode).toBe(0);
  expect(run().exitCode).toBe(0);
  const wrapper = '.agents/skills/source-command-opsx-ff/SKILL.md';
  expect(
    readFileSync(join(fixture, wrapper), 'utf8').split('Generated by tool-workflows'),
  ).toHaveLength(2);
});

// Proof: hardcoding the options in readFormatOptions left this on
// `Expected: 1 / Received: 0` — the changed configuration moved nothing.
test('the repository prettier configuration decides the generated formatting', () => {
  expect(run('--write').exitCode).toBe(0);
  expect(run().exitCode).toBe(0);
  const configured = JSON.parse(readFileSync(join(fixture, prettierrc), 'utf8')) as Record<
    string,
    unknown
  >;
  writeFileSync(
    join(fixture, prettierrc),
    JSON.stringify({ ...configured, proseWrap: 'always', printWidth: 40 }),
  );
  expect(run().exitCode).toBe(1);
});

for (const fault of ['absent', 'unreadable', 'malformed'] as const) {
  test(`a ${fault} .prettierrc.json stops generation`, () => {
    if (fault === 'absent') rmSync(join(fixture, prettierrc));
    else if (fault === 'malformed') writeFileSync(join(fixture, prettierrc), '[]\n');
    else {
      assertFaultCanBite();
      chmodSync(join(fixture, prettierrc), 0);
    }
    writeFileSync(join(fixture, variant), 'unchanged probe\n');
    for (const mode of ['--check', '--write']) {
      const rejected = run(mode);
      expect(rejected.exitCode).toBe(1);
      expect(rejected.stderr.toString()).toContain(prettierrc);
    }
    expect(readFileSync(join(fixture, variant), 'utf8')).toBe('unchanged probe\n');
    if (fault === 'unreadable') chmodSync(join(fixture, prettierrc), 0o600);
  });
}

const onboardingSkill = '.agents/skills/openspec-onboard/SKILL.md';
const onboardingCommand = '.claude/commands/opsx/onboard.md';

function onboardingProbe(
  path: string,
  command: string,
  env: Record<string, string | undefined> = {},
) {
  const body = readFileSync(join(fixture, path), 'utf8');
  const scripts = [...body.matchAll(/^```(?:bash|sh)\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
  const matches = scripts.filter((script) =>
    script?.split('\n').some((line) => line.startsWith(command)),
  );
  expect(matches).toHaveLength(1);
  const fragment = matches[0];
  if (!fragment) throw Error('Missing onboarding probe: ' + command);
  return Bun.spawnSync(['/bin/bash', '-c', fragment], {
    cwd: fixture,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

test('published onboarding routes resolve in both provider namespaces', () => {
  for (const page of [
    onboardingSkill,
    '.agents/skills/source-command-opsx-onboard/SKILL.md',
    '.claude/skills/openspec-onboard/SKILL.md',
    onboardingCommand,
  ]) {
    const text = readFileSync(join(fixture, page), 'utf8');
    const commands = [...text.matchAll(/\/(?:openspec-[a-z-]+|opsx:[a-z-]+)/g)].map((match) =>
      match[0].slice(1),
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const command of new Set(commands)) {
      const path = command.startsWith('opsx:')
        ? `.claude/commands/opsx/${command.slice(5)}.md`
        : `.agents/skills/${command}/SKILL.md`;
      expect(readFileSync(join(fixture, path), 'utf8').length).toBeGreaterThan(0);
    }
  }
});

test('onboarding preserves the failing installed OpenSpec exit and diagnostic', () => {
  const shim = join(fixture, 'openspec');
  writeFileSync(shim, '#!/bin/sh\necho onboarding-version-fault >&2\nexit 42\n', { mode: 0o755 });
  for (const page of [onboardingSkill, onboardingCommand]) {
    const probe = onboardingProbe(page, 'openspec --version', {
      PATH: fixture,
    });
    expect(probe.exitCode).toBe(42);
    expect(probe.stderr.toString()).toContain('onboarding-version-fault');
  }
});

test('optional onboarding history exposes a failed Git read', () => {
  for (const page of [onboardingSkill, onboardingCommand]) {
    const probe = onboardingProbe(page, 'git log', {
      GIT_CEILING_DIRECTORIES: tmpdir(),
      LC_ALL: 'C',
    });
    expect(probe.exitCode).not.toBe(0);
    expect(probe.stderr.toString()).toContain('not a git repository');
  }
});
