import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';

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
const schemaArtifacts = type({
  artifacts: type({ id: 'string', generates: 'string', template: 'string' }).array(),
});
const activeProposal = /^openspec\/changes\/(?!archive\/)[^/]+\/proposal\.md$/;
type GitRead = (...args: string[]) => string;

function committedText(git: GitRead, ref: string, path: string): string | undefined {
  const entry = git('ls-tree', '-z', ref, '--', ':(literal)' + path);
  if (entry === '') return undefined;
  if (!/^100(?:644|755) blob [0-9a-f]{40}\t/.test(entry))
    throw new Error(`Intent cap requires a regular file: ${path}`);
  return git('show', `${ref}:${path}`);
}

function committedProjectSchema(git: GitRead, ref: string): string {
  for (const path of projectConfigs) {
    const source = committedText(git, ref, path);
    if (source === undefined) continue;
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

function localIntentComments(
  git: GitRead,
  ref: string,
  name: string,
): ReadonlySet<string> | undefined {
  const root = `openspec/schemas/${name}`;
  const schema = committedText(git, ref, root + '/schema.yaml');
  if (schema === undefined) return undefined;
  const intent = schemaArtifacts
    .assert(parseYaml(schema))
    .artifacts.find(({ id, generates }) => id === 'intent' && generates === 'proposal.md');
  if (intent === undefined) return undefined;
  const template = committedText(git, ref, posix.join(root, 'templates', intent.template));
  return new Set(template?.match(comments));
}

function narrowsIntentPolicy(git: GitRead, base: string, name: string): boolean {
  const before = localIntentComments(git, base, name);
  const after = localIntentComments(git, 'HEAD', name);
  if (before === undefined || after === undefined) return before !== after;
  return [...before].some((comment) => !after.has(comment));
}

function addPolicyAffectedProposals(
  git: GitRead,
  proposals: Set<string>,
  projectSchema: string,
  projectSchemaChanged: boolean,
  schemas: ReadonlySet<string>,
): void {
  const paths = new Set(
    git('ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', 'openspec/changes').split('\0'),
  );
  for (const path of paths) {
    if (!activeProposal.test(path)) continue;
    const metadata = path.replace(/proposal\.md$/, '.openspec.yaml');
    if (!paths.has(metadata)) {
      if (projectSchemaChanged || schemas.has(projectSchema)) proposals.add(path);
    } else if (schemas.size > 0) {
      const source = committedText(git, 'HEAD', metadata);
      if (source === undefined) continue;
      const selection = configuredSchema.assert(parseYaml(source)).schema ?? projectSchema;
      if (schemas.has(selection)) proposals.add(path);
    }
  }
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
 * Checks active intents whose proposal or effective schema policy changed.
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
      ':(glob)openspec/schemas/*/schema.yaml',
      ':(glob)openspec/schemas/*/templates/**',
      ...projectConfigs,
    ),
  );
  const issues: CapIssue[] = [];
  // Proof: a schema-only transition and removal of a legacy override previously passed with 401 words.
  const proposals = new Set<string>();
  let projectConfigChanged = false;
  const changedSchemas = new Set<string>();
  for (const { oldPath, newPath } of changes) {
    const path = newPath ?? oldPath;
    if (path === null) throw new Error('Intent change lacks a path');
    if (projectConfigs.has(path)) {
      projectConfigChanged = true;
      continue;
    }
    if (path.startsWith('openspec/schemas/')) {
      changedSchemas.add(path.split('/')[2]);
      continue;
    }
    proposals.add(path.replace(/[^/]+$/, 'proposal.md'));
  }
  const narrowed = new Set(
    [...changedSchemas].filter((name) => narrowsIntentPolicy(git, base, name)),
  );
  if (projectConfigChanged || narrowed.size > 0) {
    const projectSchema = committedProjectSchema(git, 'HEAD');
    const changed = projectConfigChanged && committedProjectSchema(git, base) !== projectSchema;
    // Proof: config removal and loss of a template exemption previously missed an oversized intent.
    if (changed || narrowed.size > 0)
      addPolicyAffectedProposals(git, proposals, projectSchema, changed, narrowed);
  }
  for (const file of proposals) {
    const content = committedText(git, 'HEAD', file);
    if (content === undefined) continue;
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
