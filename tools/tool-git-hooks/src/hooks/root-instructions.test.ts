import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'bun:test';
import { readNxJson } from 'nx/src/config/nx-json';
import { detectPackageManager } from 'nx/src/devkit-exports';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const aliases = ['CLAUDE.md', 'GEMINI.md'];

test('AGENTS.md is the root instruction file', () => {
  // Proof: removing AGENTS.md or changing it to a symlink failed this test in a scratch checkout.
  expect(lstatSync(join(root, 'AGENTS.md')).isFile()).toBe(true);
});

for (const alias of aliases) {
  test(`${alias} links to AGENTS.md`, () => {
    // Proof: removing, retargeting, or replacing each link with a copy failed its named test.
    expect(readlinkSync(join(root, alias))).toBe('AGENTS.md');
  });
}

test('Nx ignore patterns exclude both tracked aliases from formatting', () => {
  // Proof: adding a final negation for either alias dropped that name from the Git listing.
  const listing = Bun.spawnSync(
    ['git', 'ls-files', '-ci', '--exclude-from=.nxignore', '--', ...aliases],
    {
      cwd: root,
    },
  );
  expect(listing.exitCode, listing.stderr.toString()).toBe(0);
  expect(listing.stdout.toString().trimEnd().split('\n')).toEqual(aliases);
});

test('the root tracks only a regular bun.lock and the file is present', () => {
  // Proof: the previous CI command passed with a staged package-lock.json. Each competing
  // index entry, a missing lockfile, and a symlink in either the index or checkout failed here.
  const lockfiles = [
    'bun.lock',
    'bun.lockb',
    'package-lock.json',
    'npm-shrinkwrap.json',
    'pnpm-lock.yaml',
    'yarn.lock',
  ];
  const index = Bun.spawnSync(['git', 'ls-files', '--stage', '-z', '--', ...lockfiles], {
    cwd: root,
  });
  expect(index.exitCode, index.stderr.toString()).toBe(0);
  const records = index.stdout
    .toString()
    .split('\0')
    .filter((entry) => entry !== '' && !entry.includes('/'));
  expect(records).toHaveLength(1);
  expect(records[0]).toMatch(/^100(?:644|755) [0-9a-f]+ 0\tbun\.lock$/);
  expect(lstatSync(join(root, 'bun.lock')).isFile()).toBe(true);
});

test('Nx selects Bun for this workspace', () => {
  // Proof: a pnpm override in nx.json passed the lockfile check and made Nx select pnpm.
  expect(readNxJson(root).cli?.packageManager).toBe('bun');
  expect(detectPackageManager(root)).toBe('bun');
  // Proof: without the configured manager, a direct Nx invocation in tools/tool-git-hooks selected npm.
  expect(detectPackageManager(join(root, 'tools/tool-git-hooks'))).toBe('bun');
});

// Proof: making grill-with-docs implicit in either client failed its respective policy assertion.
test('grilling is discoverable and the optional interview commands are explicit in both clients', () => {
  for (const [name, explicit] of [
    ['grill-me', true],
    ['grill-with-docs', true],
    ['grilling', false],
  ] as const) {
    const claude = readFileSync(join(root, '.claude/skills', name, 'SKILL.md'), 'utf8');
    const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(claude)?.[1];
    if (!header) throw new Error('Missing skill front matter for ' + name);
    const frontMatter = Bun.YAML.parse(header);
    expect(frontMatter).toMatchObject({ name });
    if (explicit) expect(frontMatter).toHaveProperty('disable-model-invocation', true);
    else expect(frontMatter).not.toHaveProperty('disable-model-invocation', true);

    const codex = Bun.YAML.parse(
      readFileSync(join(root, '.agents/skills', name, 'agents/openai.yaml'), 'utf8'),
    );
    if (explicit) expect(codex).toHaveProperty('policy.allow_implicit_invocation', false);
    else expect(codex).not.toHaveProperty('policy.allow_implicit_invocation', false);
  }
});

test('Claude denies direct use of alternative workspace package managers', () => {
  // Proof: with the four denies removed, the native client executed all seven disallowed fixture commands.
  const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8')) as {
    permissions: { allow: string[]; deny?: string[] };
  };
  for (const manager of ['npm', 'npx', 'pnpm', 'yarn']) {
    expect(settings.permissions.deny).toContain(`Bash(${manager}:*)`);
    expect(
      settings.permissions.allow.filter(
        (rule) =>
          rule === `Bash(${manager})` ||
          rule.startsWith(`Bash(${manager} `) ||
          rule.startsWith(`Bash(${manager}:`),
      ),
    ).toEqual([]);
  }
});
