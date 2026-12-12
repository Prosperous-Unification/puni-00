import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const workspace = new URL('../../../../', import.meta.url);
const hook = new URL('doc-caps.ts', import.meta.url).pathname;

function intentFixture() {
  const repo = scratchSync('intent-cap-');
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const check = (base: string) =>
    Bun.spawnSync([process.execPath, hook, '--changed-intents', base], { cwd: repo });
  const change = (name: string, words: number, schema: string, comment = '') => {
    const folder = join(repo, 'openspec/changes', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, '.openspec.yaml'), `schema: ${schema}\n`);
    writeFileSync(join(folder, 'proposal.md'), `${'word '.repeat(words)}\n${comment}\n`);
  };
  git('init', '-q');
  git('config', 'user.email', 'intent@example.invalid');
  git('config', 'user.name', 'Intent test');
  writeFileSync(join(repo, 'LLM_README.md'), 'index\n');
  symlinkSync(new URL('node_modules', workspace).pathname, join(repo, 'node_modules'));
  for (const schema of ['sdd-lean', 'twilight-v1']) {
    cpSync(
      new URL('openspec/schemas/' + schema, workspace),
      join(repo, 'openspec/schemas', schema),
      {
        recursive: true,
      },
    );
  }
  return { repo, git, commit, change, check };
}

test('CI caps changed intent text, preserves template comments and leaves legacy proposals alone', () => {
  const { repo, git, commit, change, check } = intentFixture();
  writeFileSync(join(repo, 'openspec/config.yaml'), 'schema: sdd-lean\n');
  const template = readFileSync(
    join(repo, 'openspec/schemas/sdd-lean/templates/proposal.md'),
    'utf8',
  );
  const comment = /<!--[\s\S]*?-->/.exec(template)?.[0];
  if (!comment) throw new Error('Missing intent template comment');
  change('untouched', 430, 'sdd-lean');
  change('switch-to-intent', 401, 'spec-driven');
  change('inherit-intent', 401, 'spec-driven');
  let base = commit();
  change('at-cap', 400, 'sdd-lean', comment);
  change('legacy', 410, 'spec-driven');
  commit();
  const allowed = check(base);
  expect(allowed.exitCode, allowed.stderr.toString()).toBe(0);
  base = git('rev-parse', 'HEAD');
  change('at-cap', 401, 'sdd-lean', comment);
  change('new-over', 401, 'sdd-lean');
  unlinkSync(join(repo, 'openspec/changes/new-over/.openspec.yaml'));
  change('custom-comment', 400, 'sdd-lean', '<!-- additional author words -->');
  commit();
  const refused = check(base);
  expect(refused.exitCode).toBe(1);
  for (const name of ['at-cap', 'new-over', 'custom-comment'])
    expect(refused.stderr.toString()).toContain(`openspec/changes/${name}/proposal.md`);
  expect(refused.stderr.toString()).toContain('401 words, capped at 400');

  base = git('rev-parse', 'HEAD');
  writeFileSync(
    join(repo, 'openspec/changes/switch-to-intent/.openspec.yaml'),
    'schema: twilight-v1\n',
  );
  unlinkSync(join(repo, 'openspec/changes/inherit-intent/.openspec.yaml'));
  commit();
  const transitioned = check(base);
  expect(transitioned.exitCode).toBe(1);
  for (const name of ['switch-to-intent', 'inherit-intent'])
    expect(transitioned.stderr.toString()).toContain(`openspec/changes/${name}/proposal.md`);

  const invalidBase = check('HEAD');
  expect(invalidBase.exitCode).toBe(1);
  expect(invalidBase.stderr.toString()).toContain('full Git base SHA');
  base = git('rev-parse', 'HEAD');
  const proposal = join(repo, 'openspec/changes/new-over/proposal.md');
  unlinkSync(proposal);
  symlinkSync('../at-cap/proposal.md', proposal);
  commit();
  const indirect = check(base);
  expect(indirect.exitCode).toBe(1);
  expect(indirect.stderr.toString()).toContain('requires a regular file');
}, 20_000);

test('CI caps proposals newly governed by an inherited project schema', () => {
  const { repo, git, commit, change, check } = intentFixture();
  const config = join(repo, 'openspec/config.yaml');
  const alternate = join(repo, 'openspec/config.yml');
  writeFileSync(config, 'schema: spec-driven\n');
  writeFileSync(alternate, 'schema: spec-driven\n');
  change('implicit-old', 401, 'spec-driven');
  unlinkSync(join(repo, 'openspec/changes/implicit-old/.openspec.yaml'));
  change('implicit-at-cap', 400, 'spec-driven');
  unlinkSync(join(repo, 'openspec/changes/implicit-at-cap/.openspec.yaml'));
  change('explicit-legacy', 430, 'spec-driven');
  change('explicit-existing-intent', 430, 'sdd-lean');
  change('archive/old-change', 430, 'sdd-lean');
  let base = commit();
  writeFileSync(alternate, 'schema: sdd-lean\n');
  commit();
  const shadowed = check(base);
  expect(shadowed.exitCode, shadowed.stderr.toString()).toBe(0);

  base = git('rev-parse', 'HEAD');
  unlinkSync(config);
  commit();
  const inherited = check(base);
  expect(inherited.exitCode).toBe(1);
  const errors = inherited.stderr.toString();
  expect(errors).toContain('openspec/changes/implicit-old/proposal.md');
  expect(errors).not.toContain('implicit-at-cap');
  expect(errors).not.toContain('explicit-legacy');
  expect(errors).not.toContain('explicit-existing-intent');
  expect(errors).not.toContain('archive/old-change');

  base = git('rev-parse', 'HEAD');
  writeFileSync(alternate, 'schema: sdd-lean\ncontext: Background only.\n');
  commit();
  const unchanged = check(base);
  expect(unchanged.exitCode, unchanged.stderr.toString()).toBe(0);
}, 20_000);

test('CI checks unchanged intent text when its template stops exempting words', () => {
  const { repo, git, change, check, commit } = intentFixture();
  const templatePath = join(repo, 'openspec/schemas/sdd-lean/templates/proposal.md');
  const template = readFileSync(templatePath, 'utf8');
  const comment = /<!--[\s\S]*?-->/.exec(template)?.[0];
  if (!comment) throw new Error('Missing intent template comment');
  writeFileSync(join(repo, 'openspec/config.yaml'), 'schema: sdd-lean\n');
  change('template-bound-intent', 400, 'sdd-lean', comment);
  change('inherited-intent', 400, 'sdd-lean', comment);
  unlinkSync(join(repo, 'openspec/changes/inherited-intent/.openspec.yaml'));
  change('independent-intent', 430, 'twilight-v1');
  let base = commit();
  writeFileSync(templatePath, template + '\nExtra template guidance.\n');
  commit();
  const allowed = check(base);
  expect(allowed.exitCode, allowed.stderr.toString()).toBe(0);

  base = git('rev-parse', 'HEAD');
  writeFileSync(templatePath, template.replace(comment, '<!-- Updated template. -->'));
  commit();
  const refused = check(base);
  expect(refused.exitCode, refused.stderr.toString()).toBe(1);
  expect(refused.stderr.toString()).toContain('template-bound-intent/proposal.md');
  expect(refused.stderr.toString()).toContain('inherited-intent/proposal.md');
  expect(refused.stderr.toString()).not.toContain('independent-intent');
}, 20_000);

test('CI checks unchanged proposals that a local schema newly treats as intents', () => {
  const { repo, change, check, commit } = intentFixture();
  const schemaPath = join(repo, 'openspec/schemas/sdd-lean/schema.yaml');
  const schema = readFileSync(schemaPath, 'utf8');
  writeFileSync(schemaPath, schema.replace(/\bintent\b/g, 'proposal'));
  writeFileSync(join(repo, 'openspec/config.yaml'), 'schema: spec-driven\n');
  change('new-policy-intent', 401, 'sdd-lean');
  const base = commit();
  writeFileSync(schemaPath, schema);
  commit();

  const refused = check(base);
  expect(refused.exitCode, refused.stderr.toString()).toBe(1);
  expect(refused.stderr.toString()).toContain('new-policy-intent/proposal.md');
}, 20_000);
