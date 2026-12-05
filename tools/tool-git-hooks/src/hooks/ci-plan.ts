import { partitionRuntimeProjects, type RuntimePartitions } from './ci-runtime-partitions';
import { selectRuntimeProjects } from './ci-runtime-selection';
import { selectChanges } from './ci-selection';
import { selectTestFiles, type TestSelection } from './ci-test-selection';
import { isAffectedDispatch } from './pr-merge-base';

/** Immutable PR execution plan; empty runtime partitions are explicit, never inferred from failure. */
export interface GatePlan {
  schemaVersion: 1;
  base: string;
  head: string;
  mode: 'docs' | 'affected';
  twilight: 'run' | 'skip';
  projects: string[];
  workspaceProjects: string[];
  partitions: RuntimePartitions;
  twilightProjects: string[];
  reasons: string[];
  tests: TestSelection[];
}

/** Reads the native affected projects when an operator asks for complete validation. */
async function readNativeAffected(repository: string, base: string, head: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      'x',
      'nx',
      'show',
      'projects',
      '--affected',
      `--base=${base}`,
      `--head=${head}`,
      '--json',
    ],
    {
      cwd: repository,
      env: { ...process.env, NX_DAEMON: 'false' },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );
  const [output, status] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (status !== 0) throw new Error(`Nx affected discovery exited ${String(status)}`);
  const projects: unknown = JSON.parse(output);
  if (
    !Array.isArray(projects) ||
    !projects.every((project): project is string => typeof project === 'string')
  )
    throw new Error('Nx affected discovery did not return a project list');
  return {
    projects,
    reasons: ['Complete Nx affected validation requested for the immutable range'],
  };
}

/** Builds the plan used by runtime jobs and the gate reducer. */
export async function createGatePlan(
  repository: string,
  base: string,
  head: string,
  completeAffected = false,
): Promise<GatePlan> {
  const selection = selectChanges(repository, base, head);
  if (selection.scope === 'docs' && !completeAffected) {
    return {
      schemaVersion: 1,
      base,
      head,
      mode: 'docs',
      twilight: 'skip',
      projects: [],
      workspaceProjects: [],
      partitions: partitionRuntimeProjects([]),
      twilightProjects: [],
      reasons: selection.reasons,
      tests: [],
    };
  }
  const runtime = completeAffected
    ? await readNativeAffected(repository, base, head)
    : await selectRuntimeProjects(repository, selection);
  const projects = [...runtime.projects].sort();
  if (
    new Set(projects).size !== projects.length ||
    projects.some((project) => !/^(?!-)[a-zA-Z0-9@_./-]+$/.test(project))
  ) {
    throw new Error('Runtime selection contains duplicate or unsupported Nx project names');
  }
  const twilightProjects: string[] = projects.filter(
    (project) => project === 'twilight-burokrat' || project === 'twilight-dash',
  );
  const workspaceProjects = projects.filter((project) => !twilightProjects.includes(project));
  return {
    schemaVersion: 1,
    base,
    head,
    mode: 'affected',
    twilight: twilightProjects.length > 0 ? 'run' : 'skip',
    projects,
    workspaceProjects,
    partitions: partitionRuntimeProjects(workspaceProjects),
    twilightProjects,
    reasons: [...selection.reasons, ...runtime.reasons],
    tests: projects.map((project) =>
      completeAffected
        ? { mode: 'module', project, reasons: runtime.reasons }
        : selectTestFiles(repository, selection, project),
    ),
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const base = args.at(0);
  const head = args.at(1);
  const repository = args.at(2);
  if (args.length !== 3 || base === undefined || head === undefined || repository === undefined) {
    throw new Error('Usage: ci-plan.ts <base-sha> <head-sha> <repository>');
  }
  process.stdout.write(
    `${JSON.stringify(await createGatePlan(repository, base, head, isAffectedDispatch(process.env)))}\n`,
  );
}
