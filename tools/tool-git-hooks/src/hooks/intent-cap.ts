import { execFileSync } from 'node:child_process';

import { type } from 'arktype';

import { parseChanges } from './ci-selection';
import type { CapIssue } from './doc-caps';

const artifacts = type({
  artifacts: type({ id: 'string', outputPath: 'string' }).array().atLeastLength(1),
});
const instructions = type({ artifactId: "'intent'", template: 'string' });
const maxIntentWords = 400;
const comments = /<!--[\s\S]*?-->/g;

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
 * Checks active intent proposals whose text or per-change schema selection changed.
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
    ),
  );
  const issues: CapIssue[] = [];
  // Proof: a schema-only transition and removal of a legacy override previously passed with 401 words.
  const proposals = new Set<string>();
  for (const { oldPath, newPath } of changes) {
    const path = newPath ?? oldPath;
    if (path === null) throw new Error('Intent change lacks a path');
    proposals.add(path.replace(/[^/]+$/, 'proposal.md'));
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
