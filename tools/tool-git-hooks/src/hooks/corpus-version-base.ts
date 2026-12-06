import { resolvePrBase } from './pr-merge-base';

type Environment = Readonly<Record<string, string | undefined>>;

export const CORPUS_BOUNDARY_EVENTS = [
  'pull_request',
  'push',
  'merge_group',
  'schedule',
  'workflow_dispatch',
] as const;

type CorpusBoundaryEvent = (typeof CORPUS_BOUNDARY_EVENTS)[number];

function requireEnv(environment: Environment, name: string): string {
  const value = environment[name];
  if (value === undefined || value.length === 0) throw new Error(`${name} is required`);
  return value;
}

function requireSha(environment: Environment, name: string): string {
  const sha = requireEnv(environment, name);
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error(`${name} is not a full lowercase Git SHA: ${sha}`);
  }
  return sha;
}

function isCorpusBoundaryEvent(eventName: string): eventName is CorpusBoundaryEvent {
  return CORPUS_BOUNDARY_EVENTS.some((supportedEvent) => supportedEvent === eventName);
}

function readGit(args: readonly string[]): string {
  const invocation = Bun.spawnSync({
    cmd: ['git', ...args],
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (invocation.exitCode !== 0) {
    const message = new TextDecoder().decode(invocation.stderr).trim();
    throw new Error(message.length === 0 ? `git ${args.join(' ')} failed` : message);
  }
  return new TextDecoder().decode(invocation.stdout).trim();
}

function mergeBase(revision: string): string {
  return readGit(['merge-base', '--', revision, 'HEAD']);
}

function fullCheckoutParent(environment: Environment): string {
  const head = requireSha(environment, 'GITHUB_SHA');
  // Proof: omitting checkout equality admitted the stale SHA in the full corpus test.
  if (readGit(['rev-parse', '--verify', 'HEAD']) !== head)
    throw new Error('Full CI checkout does not match GITHUB_SHA');
  return readGit(['rev-parse', '--verify', 'HEAD^']);
}

/**
 * Chooses the immutable revision that CI compares with `HEAD`.
 *
 * Pull-request events use {@link resolvePrBase} to validate their synthetic
 * merge and return its actual first parent. A named base branch may move before
 * a rerun, so it is never a PR comparison fallback.
 */
export function chooseCorpusBase(environment: Environment): string {
  const eventName = requireEnv(environment, 'EVENT_NAME');
  if (!isCorpusBoundaryEvent(eventName)) {
    throw new Error(`corpus-version-lint has no boundary rule for event ${eventName}`);
  }
  switch (eventName) {
    case 'pull_request': {
      // Proof: restoring payload-base selection returned the stale ancestor;
      // the real-history corpus consumer test failed (29 pass / 1 fail).
      return resolvePrBase(environment);
    }
    case 'push':
      return requireEnv(environment, 'PUSH_BEFORE');
    case 'merge_group':
      return mergeBase(requireSha(environment, 'MERGE_GROUP_BASE_SHA'));
    case 'schedule':
      return fullCheckoutParent(environment);
    case 'workflow_dispatch': {
      const scope = environment['CI_DISPATCH_SCOPE'];
      // Proof: using the dispatch base for p30 compared HEAD to itself and missed a real unbumped corpus edit.
      if (scope === undefined || scope === '' || scope === 'p30')
        return fullCheckoutParent(environment);
      if (scope === 'p20') return mergeBase(requireEnv(environment, 'DISPATCH_BASE_REF'));
      // Proof: using the full boundary for an unknown scope admitted p300 in the production selector test.
      throw new Error('Unknown corpus comparison dispatch scope: ' + scope);
    }
  }
}

if (import.meta.main) process.stdout.write(`${chooseCorpusBase(process.env)}\n`);
