import type { NxJsonConfiguration } from 'nx/src/config/nx-json';
import type { ProjectGraph } from 'nx/src/config/project-graph';

import {
  projectTaskInputs,
  readSelectionGraph,
  validateSelectionGraph,
} from './ci-runtime-selection';
import { type Change, selectChanges } from './ci-selection';
import { isAffectedDispatch, resolveDispatchBase, resolvePrBase } from './pr-merge-base';

const inventory = [
  ['wbs-be-01', 'p10-http'],
  ['wbs-fe-01', 'p10-browser'],
  ['wbs-be-01', 'p10-steps'],
  ['twilight-burokrat', 'p10-catalogue'],
  ['wbs-mcp-01', 'p10-refresh'],
  ['wbs-mcp-01', 'p10-workflow-budget'],
  ['tool-remote-scripts', 'p10-exec'],
  ['tool-devsync', 'p10-performance'],
  ['tool-deploy', 'p10-schema'],
] as const;

/** Each projection resolves one executable target with its complete prerequisite graph. */
export async function selectSmokeTargets(
  graph: ProjectGraph,
  paths: string[] | null,
  nx: NxJsonConfiguration,
  pkg: Record<string, unknown>,
  requireSelection = true,
): Promise<string[]> {
  const { filterAffected } = await import('nx/src/project-graph/affected/affected-project-graph');
  const { WholeFileChange } = await import('nx/src/project-graph/file-utils');
  // Proof: malformed plugin inputs were accepted in full mode in the actual-graph regression.
  validateSelectionGraph(graph);
  const selected: string[] = [];
  const required = new Set(inventory.map(([project, target]) => project + ':' + target));
  const registered: [string, string][] = inventory.map(([project, target]) => [project, target]);
  for (const [owner, node] of Object.entries(graph.nodes)) {
    for (const [target, definition] of Object.entries(node.data.targets ?? {})) {
      const id = owner + ':' + target;
      if (required.has(id)) continue;
      // Proof: an additional untagged p10 target previously disappeared from the full run.
      if (target.startsWith('p10-') && definition.metadata?.['priority'] === undefined)
        throw new Error('Unregistered p10 target ' + id);
      if (definition.metadata?.['smoke'] === true) registered.push([owner, target]);
    }
  }
  for (const [project, target] of registered) {
    const id = project + ':' + target;
    // Proof: removing p10-http in the actual graph must refuse even full mode.
    const definition = Object.hasOwn(graph.nodes, project)
      ? graph.nodes[project].data.targets?.[target]
      : undefined;
    if (definition === undefined) throw new Error('Missing p10 target ' + id);
    const metadata = definition.metadata;
    if (
      metadata?.['priority'] !== 'p10' &&
      metadata?.['priority'] !== 'p20' &&
      metadata?.['priority'] !== 'p30'
    )
      throw new Error('Missing test priority on ' + id);
    if (metadata['smoke'] !== true) continue;
    if (paths !== null) {
      const projection = await projectTaskInputs(graph, [target], [project]);
      const files = paths.map((file) => ({ file, getChanges: () => [new WholeFileChange()] }));
      const affected = await filterAffected(projection, files, nx, pkg);
      if (!Object.hasOwn(affected.nodes, project)) continue;
    }
    selected.push(id);
  }
  // Proof: removing this refusal exited 0 and emitted three false outputs on the #1078 docs range.
  if (requireSelection && !selected.length)
    throw new Error('No affected p10 target for ' + JSON.stringify(paths));
  return selected;
}

/** Full priority always runs the inventory. Affected events must identify the exact checked-out range. */
export function smokeBase(env: NodeJS.ProcessEnv): string | null {
  switch (env['EVENT_NAME']) {
    case 'pull_request':
      return resolvePrBase(env);
    case 'push':
      return requireSha(env['PUSH_BEFORE']);
    case 'merge_group':
      // Proof: removing checkout comparison admitted a different queue head in the event test.
      if (requireSha(env['MERGE_GROUP_HEAD_SHA']) !== requireSha(env['GITHUB_SHA']))
        throw new Error('Merge group head differs from checkout');
      return requireSha(env['MERGE_GROUP_BASE_SHA']);
    case 'schedule':
      return null;
    case 'workflow_dispatch':
      if (env['CI_DISPATCH_SCOPE'] === 'p20') return resolveDispatchBase(env);
      if (env['CI_DISPATCH_SCOPE'] === 'p30') return null;
  }
  throw new Error('Unsupported p10 event or dispatch scope');
}

function requireSha(value: string | undefined): string {
  if (value === undefined || !/^[a-f0-9]{40}$/.test(value))
    throw new Error('Expected immutable p10 revision');
  return value;
}

/** A candidate graph cannot establish former consumers after a deletion or rename. */
export function smokePaths(changes: Change[]): string[] | null {
  // Proof: preserving only candidate paths missed the former owner in the mixed frontend range.
  if (changes.some((change) => change.status === 'D' || change.status === 'R')) return null;
  return [
    ...new Set(
      changes.flatMap(({ oldPath, newPath }) =>
        [oldPath, newPath].filter((path): path is string => path !== null),
      ),
    ),
  ];
}

async function runCommand(command: string[]): Promise<void> {
  const child = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' });
  const status = await child.exited;
  // Proof: ignoring the exit status admitted the real invalid Nx invocation in the execution test.
  if (status !== 0) throw new Error(command.join(' ') + ' exited ' + String(status));
}

/** Selection and execution share one process so an omitted workflow output cannot skip a required target. */
export async function runSmokeTargets(targets: string[], run = runCommand): Promise<void> {
  // Proof: removing this guard admitted an empty invocation in the execution test.
  if (targets.length === 0) throw new Error('No p10 execution requested');
  for (const target of targets) {
    if (target === 'wbs-fe-01:p10-browser')
      await run([process.execPath, 'x', 'playwright', 'install', '--with-deps', 'chromium']);
    await run([process.execPath, 'x', 'nx', 'run', target]);
  }
}

/** Manual p20 keeps full smoke as a prerequisite after validating its integration comparison. */
export function smokeComparison(env: NodeJS.ProcessEnv) {
  const head = requireSha(env['GITHUB_SHA']);
  const base = smokeBase(env);
  const { changes } = selectChanges(process.cwd(), base ?? head, head);
  // Proof: narrowing p20 to its tooling-only diff lost the integration prerequisite in the real Git test.
  const boundedSmoke = base !== null && !isAffectedDispatch(env);
  const paths = boundedSmoke ? smokePaths(changes) : null;
  return { base, head, paths, removedOwnership: boundedSmoke && paths === null };
}

function readWorktreeChanges(base: string) {
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('Expected an immutable comparison SHA');
  const read = (args: string[]) => {
    const git = Bun.spawnSync(['git', ...args], { stderr: 'inherit' });
    if (git.exitCode !== 0) throw new Error('Could not read affected working-tree paths');
    return git.stdout.toString().split('\0').filter(Boolean);
  };
  const diff = ['--name-only', '--no-renames', '-z', base, '--'];
  return {
    paths: [
      ...new Set([
        ...read(['diff', ...diff]),
        ...read(['ls-files', '--others', '--exclude-standard', '-z']),
      ]),
    ],
    removed: read(['diff', '--diff-filter=D', ...diff]),
  };
}

async function runWorktreeSmoke(base: string) {
  const { paths, removed } = readWorktreeChanges(base);
  const { graph, nxJson, packageJson } = await readSelectionGraph(process.cwd());
  const roots = Object.values(graph.nodes).map(({ data }) => data.root + '/');
  const unowned = removed.filter(
    (path) => /^(apps|libs|tools)\//.test(path) && !roots.some((root) => path.startsWith(root)),
  );
  if (unowned.length !== 0) {
    throw new Error(
      'Cannot establish smoke scope for removed project paths: ' + JSON.stringify(unowned),
    );
  }
  const selected = await selectSmokeTargets(graph, paths, nxJson, packageJson, false);
  if (selected.length === 0) {
    console.log('No smoke-tagged target is affected.');
    return;
  }
  for (const id of selected) {
    const owner = id.slice(0, id.indexOf(':'));
    const target = id.slice(owner.length + 1);
    const otherOwners = Object.entries(graph.nodes)
      .filter(
        ([project, node]) => project !== owner && Object.hasOwn(node.data.targets ?? {}, target),
      )
      .map(([project]) => project);
    const scope = otherOwners.length === 0 ? [] : ['--exclude=' + otherOwners.join(',')];
    await runCommand([
      process.execPath,
      './node_modules/.bin/nx',
      'affected',
      '-t',
      target,
      '--base=' + base,
      ...scope,
      '--nxBail',
      '--output-style=stream',
    ]);
  }
}

const worktreeBase = process.argv.at(3);
if (import.meta.main && process.argv[2] === '--worktree' && worktreeBase !== undefined) {
  await runWorktreeSmoke(worktreeBase);
} else if (import.meta.main) {
  const { head, base, paths, removedOwnership } = smokeComparison(process.env);
  const { graph, nxJson, packageJson } = await readSelectionGraph(process.cwd());
  const selected = await selectSmokeTargets(graph, paths, nxJson, packageJson);
  console.log('p10 ' + (base ?? 'full') + ' -> ' + head + ': ' + selected.join(', '));
  if (removedOwnership) console.log('Deletion or rename requires the full p10 inventory');
  await runSmokeTargets(selected);
  console.log('Passed p10 targets: ' + selected.join(', '));
}
