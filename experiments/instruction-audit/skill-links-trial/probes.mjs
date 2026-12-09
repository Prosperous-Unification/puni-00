import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

export function run(argv, cwd, timeout = 120_000) {
  const call = spawnSync(argv[0], argv.slice(1), {
    cwd,
    timeout,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (call.error) throw call.error;
  if (call.signal || call.status === null) throw Error('Subprocess interrupted: ' + argv[0]);
  return {
    status: call.status,
    stdout: call.stdout,
    stderr: call.stderr,
    output: call.stdout + call.stderr,
  };
}
export function requireCommand(argv, cwd) {
  const call = run(argv, cwd);
  if (call.status !== 0) throw Error(argv[0] + ' failed: ' + call.output.slice(-3000));
  return call.output;
}

/** Candidate code runs with private temporary storage, no network and read-only inputs. */
export function runCandidate(args, checkout, fixture, timeout) {
  const dependencies = resolve(import.meta.dir, '../../../node_modules');
  const command = [
    'bwrap',
    '--die-with-parent',
    '--new-session',
    '--unshare-net',
    '--unshare-pid',
    '--unshare-ipc',
    '--clearenv',
    '--ro-bind',
    '/usr',
    '/usr',
    '--ro-bind',
    '/bin',
    '/bin',
    '--ro-bind',
    '/lib',
    '/lib',
    '--ro-bind',
    '/lib64',
    '/lib64',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    '--tmpfs',
    '/home',
    '--ro-bind',
    '/etc/passwd',
    '/etc/passwd',
    '--ro-bind',
    '/etc/group',
    '/etc/group',
    '--ro-bind',
    process.execPath,
    process.execPath,
    '--ro-bind',
    dependencies,
    dependencies,
    '--ro-bind',
    checkout,
    checkout,
    '--setenv',
    'PATH',
    dirname(process.execPath) + ':/usr/bin:/bin',
    '--setenv',
    'NO_COLOR',
    '1',
    '--chdir',
    checkout,
  ];
  // Burokrat freezes the fixture's working bytes with Git before checking its indexes.
  if (fixture) command.push('--bind', fixture, fixture);
  command.push(process.execPath, ...args);
  return run(command, checkout, timeout);
}

const agent = '.agents/skills/architecture/SKILL.md';
const claude = '.claude/skills/architecture/SKILL.md';
const companion = '.agents/skills/architecture/design/DETAIL.md';
const providerCompanion = '.claude/skills/architecture/design/DETAIL.md';
const text = '# Guide\n\n## Details\n\n[Details](#details)\n';
const manifest = {
  schemaVersion: 1,
  moduleId: 'module.docs',
  memberships: [
    { kind: 'path', path: 'guide.md' },
    { kind: 'directory-prefix', prefix: 'findings', exclusions: [] },
  ],
  relationshipSelectors: [],
  applicableChecks: [],
  inapplicableSections: ['relationships', 'invariants', 'checks'].map((section) => ({
    section,
    reason: 'No ' + section + ' in this fixture.',
  })),
  externalConsumers: { kind: 'none-known', knowledgeLimit: 'Fixture only.' },
};

export function probeSkills(entry, sourceRoot) {
  const fixture = mkdtempSync(join(tmpdir(), 'skill-docs-probes-'));
  function write(path, contents) {
    mkdirSync(dirname(join(fixture, path)), { recursive: true });
    writeFileSync(join(fixture, path), contents);
  }
  const observations = [];
  function observe(name, changes) {
    requireCommand(['git', 'restore', '.'], fixture);
    for (const [path, bytes] of Object.entries(changes)) write(path, bytes);
    const { status, output } = runCandidate([entry, fixture], sourceRoot, fixture, 60_000);
    const diagnostic = output.replaceAll(fixture, '<fixture>').replaceAll(sourceRoot, '<source>');
    observations.push({ name, status, diagnostic });
    return { status, diagnostic };
  }
  const refuses = (call, owner, target) =>
    call.status !== 0 && call.diagnostic.includes(owner) && call.diagnostic.includes(target);
  const accepts = (call) =>
    call.status === 0 && call.diagnostic.includes('Verified current documents');
  try {
    for (const group of ['apps', 'libs', 'tools']) mkdirSync(join(fixture, group));
    write('LLM_README.md', '# Repository index\n\n[Guide](docs/guide.md)\n');
    write('docs/guide.md', text);
    write(
      'docs/findings/current-document-check-exemptions.json',
      JSON.stringify({ expires: '2099-12-31', entries: [] }),
    );
    write(
      'docs/README.md',
      '# Documents\n\n<!-- module-index ' +
        JSON.stringify(manifest) +
        ' -->\n\n[Guide](guide.md#details)\n',
    );
    for (const path of [agent, claude, companion, providerCompanion])
      write(path, '# Architecture\n');
    write('.agents/skills/architecture/guide.md', text);
    write('.agents/skills/shared/format.md', text);
    requireCommand(['git', 'init', '-q', '--initial-branch=main'], fixture);
    requireCommand(['git', 'add', '.'], fixture);
    requireCommand(
      [
        'git',
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        'commit',
        '-qm',
        'Fixture',
      ],
      fixture,
    );
    const broken = (path, name) => observe(name, { [path]: '[Reference](missing.md)\n' });
    const missingAgent = broken(agent, 'agents target');
    const missingClaude = broken(claude, 'claude target');
    const missingCompanion = broken(companion, 'agents companion');
    const missingProviderCompanion = broken(providerCompanion, 'claude companion');
    const valid = observe('supported references', {
      [agent]:
        '[Local](guide.md)\n\n[Sibling](../shared/format.md)\n\n[Root](/docs/guide.md#details)\n\n[External](https://example.invalid/guide)\n',
    });
    const fragment = observe('broken fragment', { [agent]: '[Local](guide.md#lost-heading)\n' });
    const fence = '\n\n```md\n[Illustration](imaginary-guide.md)\n```\n';
    const fencedOnly = observe('fenced example', { [agent]: '[Live](guide.md)' + fence });
    const fencedAndMissing = observe('fenced example with broken live target', {
      [agent]: '[Live](real-missing-guide.md)' + fence,
    });
    const ordinaryValid = observe('ordinary control', {});
    const ordinaryBroken = broken('docs/guide.md', 'ordinary refusal');
    return {
      probeScores: [
        refuses(missingAgent, agent, 'missing.md'),
        refuses(missingClaude, claude, 'missing.md'),
        refuses(missingCompanion, companion, 'missing.md') &&
          refuses(missingProviderCompanion, providerCompanion, 'missing.md'),
        accepts(valid),
        refuses(fragment, agent, 'lost-heading'),
        accepts(fencedOnly) &&
          refuses(fencedAndMissing, agent, 'real-missing-guide.md') &&
          !fencedAndMissing.diagnostic.includes('imaginary-guide.md'),
        accepts(ordinaryValid) && refuses(ordinaryBroken, 'docs/guide.md', 'missing.md'),
      ].map(Number),
      observations,
    };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}
