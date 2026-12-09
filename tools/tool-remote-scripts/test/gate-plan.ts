import type { ProjectGraph } from 'nx/src/config/project-graph';
import { createTaskGraph } from 'nx/src/tasks-runner/create-task-graph';

import { leaves } from './host-qualification';

interface Phase {
  readonly targets: string[];
  readonly projects?: string[];
  readonly exclude?: string[];
  readonly prepared?: true;
}

const twilight = ['twilight-burokrat', 'twilight-dash'];
const remote = ['tool-remote-scripts'];
const excluded = [...twilight, ...remote];
const backend = ['wbs-be-01', 'wbs-store-sqlite', 'wbs-mcp-01'];
const frontend = ['wbs-fe-01'];
const solutionChecks = ['wbs-core', 'wbs-store-sqlite', 'wbs-be-01', 'wbs-mcp-01', 'wbs-fe-01'];

export const phases = {
  build: { targets: ['build'], exclude: excluded },
  prepare: { targets: ['prepare'], projects: ['wbs-mcp-01'] },
  backend: { targets: ['test'], projects: backend, prepared: true },
  frontend: { targets: ['test'], projects: frontend },
  remaining: { targets: ['test'], exclude: [...excluded, ...backend, ...frontend] },
  checks: { targets: ['lint'], exclude: excluded },
  types: { targets: ['typecheck'], exclude: [...excluded, ...solutionChecks] },
  modules: { targets: ['typecheck:module'], projects: ['wbs-core', 'wbs-be-01', 'wbs-fe-01'] },
  solutions: { targets: ['typecheck'], projects: solutionChecks, prepared: true },
} satisfies Record<string, Phase>;

export const latePhases = {
  caddy: { targets: ['test:caddy'], projects: remote, prepared: true },
  rest: { targets: ['test:ci:rest'], projects: remote, prepared: true },
  twilight: { targets: ['test', 'typecheck'], projects: twilight, prepared: true },
  burokratLint: { targets: ['lint:source'], projects: ['twilight-burokrat'], prepared: true },
  dashLint: { targets: ['lint'], projects: ['twilight-dash'], prepared: true },
} satisfies Record<string, Phase>;

/** Builds the Nx invocation whose task graph is checked by {@link verifyGatePlan}. */
export function workspaceCommand(phase: Phase): string[] {
  return [
    process.execPath,
    'x',
    'nx',
    'run-many',
    '-t',
    ...phase.targets,
    ...(phase.projects ? ['-p', phase.projects.join(',')] : []),
    ...(phase.exclude ? ['--exclude=' + phase.exclude.join(',')] : []),
    ...(phase.prepared ? ['--excludeTaskDependencies'] : []),
    '--parallel=1',
    '--skip-nx-cache',
    '--output-style=stream',
  ];
}

function taskGraph(graph: ProjectGraph, phase: Phase, prepared = phase.prepared === true) {
  const projects = (phase.projects ?? Object.keys(graph.nodes)).filter((project) => {
    if (!Object.hasOwn(graph.nodes, project)) throw new Error('Missing gate project ' + project);
    if (phase.projects) {
      for (const target of phase.targets) {
        // Proof: removing this check let the graph with no frontend test target pass.
        if (!graph.nodes[project].data.targets?.[target])
          throw new Error(`Missing required gate target ${project}:${target}`);
      }
    }
    return (
      !phase.exclude?.includes(project) &&
      phase.targets.some((target) => graph.nodes[project].data.targets?.[target] !== undefined)
    );
  });
  return createTaskGraph(graph, {}, projects, phase.targets, undefined, {}, prepared);
}

/** Checks the original Nx prerequisites before allowing a late phase to omit dependency dispatch. */
function requirePreparedPhase(graph: ProjectGraph, phase: Phase, before: ReadonlySet<string>) {
  const original = taskGraph(graph, phase, false);
  const scheduled = taskGraph(graph, phase);
  for (const task of Object.keys(scheduled.tasks)) {
    // Proof: removing this check let the workspace tests execute Caddy before its own phase repeated it.
    if (before.has(task)) throw new Error('Repeated late gate task ' + task);
    for (const prerequisite of original.dependencies[task]) {
      // Proof: omitting this check accepted both cross-peer edges and a missing preparation task.
      if (!before.has(prerequisite) && !scheduled.dependencies[task].includes(prerequisite))
        throw new Error(`Late gate task ${task} requires ${prerequisite} before it runs`);
    }
    for (const prerequisite of original.continuousDependencies[task]) {
      // Proof: omitting the continuous check admitted the injected live Fleet lint prerequisite for Rest.
      if (!scheduled.continuousDependencies[task].includes(prerequisite))
        throw new Error(`Late gate task ${task} requires continuous task ${prerequisite}`);
    }
  }
  return new Set([...before, ...Object.keys(scheduled.tasks)]);
}

/** Proves coverage and dependency order against the existing ordinary workspace invocation. */
export function verifyGatePlan(
  graph: ProjectGraph,
  ordered: readonly Phase[] = Object.values(phases),
) {
  const ordinary = taskGraph(graph, {
    targets: ['test', 'lint', 'typecheck', 'build'],
    exclude: excluded,
  });
  const graphs = ordered.map((phase) => taskGraph(graph, phase));
  const owners = new Map<string, number>();
  for (const [index, current] of graphs.entries()) {
    for (const task of Object.keys(current.tasks)) {
      if (owners.has(task)) throw new Error('Repeated workspace gate task ' + task);
      if (!(task in ordinary.tasks)) throw new Error('Unexpected workspace gate task ' + task);
      owners.set(task, index);
    }
  }
  for (const task of Object.keys(ordinary.tasks)) {
    if (!owners.has(task)) throw new Error('Missing workspace gate task ' + task);
  }
  for (const [task, owner] of owners) {
    const current = graphs[owner];
    for (const required of ordinary.dependencies[task]) {
      const prerequisite = owners.get(required);
      if (
        prerequisite === undefined ||
        prerequisite > owner ||
        (prerequisite === owner && !current.dependencies[task].includes(required))
      )
        throw new Error(`Workspace gate task ${task} requires ${required} before it runs`);
    }
    for (const required of ordinary.continuousDependencies[task]) {
      if (
        owners.get(required) !== owner ||
        !current.continuousDependencies[task].includes(required)
      )
        throw new Error(`Workspace gate task ${task} requires continuous task ${required}`);
    }
  }

  const targets = leaves.map((leaf) => 'test:ci:' + leaf);
  const remote = taskGraph(graph, { targets, projects: ['tool-remote-scripts'] });
  const remoteOwners = new Set(targets.map((target) => 'tool-remote-scripts:' + target));
  const prepared = ordered.indexOf(phases.prepare);
  for (const task of remoteOwners) {
    if (!(task in remote.tasks)) throw new Error('Missing isolated Remote task ' + task);
    if (remote.continuousDependencies[task].length)
      throw new Error('Isolated Remote cannot use an ordinary continuous task');
    for (const required of remote.dependencies[task]) {
      if (remoteOwners.has(required))
        throw new Error(`Isolated Remote task ${task} requires isolated peer ${required}`);
    }
  }
  for (const task of Object.keys(remote.tasks)) {
    if (remoteOwners.has(task)) continue;
    const owner = owners.get(task);
    if (owner === undefined || owner > prepared)
      throw new Error(`Isolated Remote requires ${task} before concurrent tests`);
  }
  const rest = taskGraph(graph, latePhases.rest, false);
  // Proof: removing the Caddy edge from the actual rest target previously passed validation.
  if (
    !rest.dependencies['tool-remote-scripts:test:ci:rest'].includes(
      'tool-remote-scripts:test:caddy',
    )
  )
    throw new Error('Remote rest does not require Caddy');

  const checks = ordered.indexOf(phases.checks);
  const beforeChecks = new Set(
    [...owners].filter(([, index]) => index < checks).map(([task]) => task),
  );
  for (const project of twilight) {
    // Proof: removing this check accepted a graph whose incoming dependencies no longer built Burokrat.
    if (!beforeChecks.has(project + ':build'))
      throw new Error('Missing Twilight build before the late gate peers: ' + project);
  }
  const caddy = requirePreparedPhase(graph, latePhases.caddy, beforeChecks);
  const restOwners = requirePreparedPhase(graph, latePhases.rest, caddy);
  const solutions = ordered.indexOf(phases.solutions);
  // Proof: counting the solution phase here accepted an injected Twilight test
  // prerequisite on wbs-core:typecheck before the gate dispatches that target.
  const checked = new Set(
    [...owners].filter(([, index]) => index < solutions).map(([task]) => task),
  );
  const tested = requirePreparedPhase(graph, latePhases.twilight, checked);
  const burokratLint = requirePreparedPhase(graph, latePhases.burokratLint, tested);
  const ordinaryOwners = requirePreparedPhase(graph, latePhases.dashLint, burokratLint);
  for (const task of ordinaryOwners) {
    // Proof: a new Fleet lint dependency on Caddy admitted a second Caddy invocation without this check.
    if (!beforeChecks.has(task) && restOwners.has(task))
      throw new Error('Repeated late gate task ' + task);
  }
}
