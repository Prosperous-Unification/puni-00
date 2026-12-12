import { execFileSync } from 'node:child_process';

import { type } from 'arktype';
import { parse as parseYaml } from 'yaml';

import { parseChanges } from './ci-selection';
import type { CapIssue } from './doc-caps';

const artifacts = type({
  artifacts: type({ id: 'string', outputPath: 'string' }).array().atLeastLength(1),
});
const instructions = type({ artifactId: "'intent'", template: 'string' });
const maxIntentWords = 400;
const comments = /<!--[\s\S]*?-->/g;
const projectConfigs = new Set(['openspec/config.yaml', 'openspec/config.yml']);
const configuredSchema = type({ 'schema?': 'string > 0' });
type GitRead = (...args: string[]) => string;

function committedProjectSchema(git: GitRead, ref: string): string {
  for (const path of projectConfigs) {
    const entry = git('ls-tree', '-z', ref, '--', ':(literal)' + path);
    if (entry === '') continue;
    if (!/^100(?:644|755) blob [0-9a-f]{40}\t/.test(entry))
      throw new Error(`Intent cap requires a regular file: ${path}`);
    const source = git('show', `${ref}:${path}`);
    try {
      const config = configuredSchema(parseYaml(source));
      if (!(config instanceof type.errors) && config.schema !== undefined) return config.schema;
    } catch {
      // OpenSpec falls back when its selected project config cannot be parsed.
    }
    break;
  }
  return 'spec-driven';
}

function inheritedProposals(git: GitRead): string[] {
  const paths = new Set(
    git('ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', 'openspec/changes').split('\0'),
  );
  return [...paths].filter(
    (path) =>
      /^openspec\/changes\/(?!archive\/)[^/]+\/proposal\.md$/.test(path) &&
      !paths.has(path.replace(/proposal\.md$/, '.openspec.yaml')),
  );
}

function readOpenSpec(change: string, args: readonly string[]): unknown {
  const json = execFileSync(
    process.execPath,
    ['./node_modules/.bin/openspec', ...args, '--change', change, '--json'],
    {
      encoding: 'utf8',
      env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
    },
  );
  return JSON.parse(json);
}

function countWords(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

/**
 * Checks active intents whose proposal or effective schema selection changed.
 * OpenSpec determines which proposal is an intent and which template comments are excluded.
 */
export function checkChangedIntents(base: string): CapIssue[] {
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('Intent cap requires a full Git base SHA');
  const git = (...args: string[]): string =>
    execFileSync('git', ['--no-replace-objects', ...args], { encoding: 'utf8' });
  const changes = parseChanges(
    git(
      'diff',
      '--raw',
      '--no-abbrev',
      '--no-renames',
      '-z',
      base,
      'HEAD',
      '--',
      ':(glob)openspec/changes/*/proposal.md',
      ':(glob)openspec/changes/*/.openspec.yaml',
      ...projectConfigs,
    ),
  );
  const issues: CapIssue[] = [];
  // Proof: a schema-only transition and removal of a legacy override previously passed with 401 words.
  const proposals = new Set<string>();
  let projectConfigChanged = false;
  for (const { oldPath, newPath } of changes) {
    const path = newPath ?? oldPath;
    if (path === null) throw new Error('Intent change lacks a path');
    if (projectConfigs.has(path)) {
      projectConfigChanged = true;
      continue;
    }
    proposals.add(path.replace(/[^/]+$/, 'proposal.md'));
  }
  if (
    projectConfigChanged &&
    committedProjectSchema(git, base) !== committedProjectSchema(git, 'HEAD')
  ) {
    // Proof: removing the project default previously left a newly inherited 401-word intent unchecked.
    for (const file of inheritedProposals(git)) proposals.add(file);
  }
  for (const file of proposals) {
    const entry = git('ls-tree', '-z', 'HEAD', '--', ':(literal)' + file);
    if (entry === '') continue;
    const mode = /^([0-7]{6}) blob [0-9a-f]{40}\t/.exec(entry)?.[1];
    if (mode !== '100644' && mode !== '100755')
      throw new Error(`Intent cap requires a regular file: ${file}`);
    const content = git('show', `HEAD:${file}`);
    if (countWords(content) <= maxIntentWords) continue;
    const change = file.split('/')[2];
    const status = artifacts.assert(readOpenSpec(change, ['status']));
    if (
      !status.artifacts.some(
        ({ id, outputPath }) => id === 'intent' && outputPath === 'proposal.md',
      )
    )
      continue;
    const { template } = instructions.assert(readOpenSpec(change, ['instructions', 'intent']));
    const excluded = new Set(template.match(comments));
    const words = countWords(
      content.replace(comments, (comment) => (excluded.has(comment) ? ' ' : comment)),
    );
    // Proof: the old hook exited zero for new and edited 401-word intents and an over-limit author comment.
    if (words > maxIntentWords)
      issues.push({ file, reason: `${String(words)} words, capped at ${String(maxIntentWords)}` });
  }
  return issues;
}
