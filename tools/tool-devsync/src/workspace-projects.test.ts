import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'bun:test';
import {
  type DependencyType,
  fileDataDepTarget,
  fileDataDepType,
} from 'nx/src/config/project-graph';
import { createProjectGraphAsync, type ProjectGraph } from 'nx/src/devkit-exports';
import { getFileMap } from 'nx/src/project-graph/build-project-graph';

import { APPLICATION_SUITES, productConstraints, readProjects } from '../workspace-projects.mjs';

const WORKSPACE = new URL('../../../', import.meta.url);

// Every app and library, each one qualified by the product directory it sits
// in. The product is read back off the root below rather than spelled out per
// row, so a second product cannot be added here without its directory agreeing.
const EXPECTED_PRODUCT_PROJECTS = [
  // Proof: omitting PUNI failed the exact root/identity and product-axis cases with this new row.
  ['apps/puni/cli', 'puni-cli'],
  // Proof: leaving this row out after Twilight Burokrat moved into the Twilight Structure
  // suite failed the owning Nx target on the exact extra
  // `['apps/twilight-structure/twilight-burokrat/cli', 'twilight-burokrat']` tuple, and the
  // product-axis case below on its `product:twilight-burokrat` companion (2026-09-25).
  ['apps/twilight-structure/twilight-burokrat/cli', 'twilight-burokrat'],
  ['apps/twilight-structure/twilight-dash/cli', 'twilight-dash'],
  ['apps/twilight-structure/twilight-navigator/cli', 'twilight-navigator'],
  ['apps/wbs/be-01', 'wbs-be-01'],
  ['apps/wbs/fe-01', 'wbs-fe-01'],
  ['apps/wbs/gw-01', 'wbs-gw-01'],
  ['apps/wbs/mcp-01', 'wbs-mcp-01'],
  ['apps/website/be-01', 'website-be-01'],
  ['apps/website/fe-01', 'website-fe-01'],
  // Proof: omitting the browser fixture failed both exact hosted inventories in p30 run 47509262625.
  ['libs/shared/adapters/browser-fixture', 'shared-browser-fixture'],
  // Proof: omitting both delivery projects failed the root/identity and product-axis
  // inventory cases with these exact additional tuples (2026-10-23).
  ['libs/shared/adapters/bun-output', 'shared-bun-output'],
  ['libs/shared/adapters/bun-startup', 'shared-bun-startup'],
  ['libs/shared/adapters/delivery-github', 'shared-delivery-github'],
  ['libs/shared/adapters/heavy-lock', 'shared-heavy-lock'],
  ['libs/shared/adapters/ui-core-01', 'shared-ui-core-01'],
  ['libs/shared/adapters/ui-saas-01', 'shared-ui-saas-01'],
  ['libs/shared/domain/delivery', 'shared-delivery'],
  ['libs/shared/domain/failures', 'shared-failures'],
  ['libs/shared/domain/portability-format', 'shared-portability-format'],
  // Proof: omitting these committed candidates failed both the root/identity
  // and product-axis exhaustiveness cases on their exact product:shared tuples.
  ['libs/shared/domain/test-evidence', 'shared-test-evidence'],
  ['libs/shared/domain/test-levels', 'shared-test-levels'],
  ['libs/shared/domain/validation', 'shared-validation'],
  ['libs/wbs/adapters/auth', 'wbs-auth'],
  ['libs/wbs/adapters/config', 'wbs-config'],
  ['libs/wbs/adapters/observability', 'wbs-observability'],
  ['libs/wbs/adapters/realtime', 'wbs-realtime'],
  ['libs/wbs/adapters/runtime-portable', 'wbs-runtime-portable'],
  ['libs/wbs/adapters/solver-py', 'wbs-solver-py'],
  ['libs/wbs/adapters/solver-supervisor-protocol', 'wbs-solver-supervisor-protocol'],
  ['libs/wbs/adapters/store-memory', 'wbs-store-memory'],
  ['libs/wbs/adapters/store-sqlite', 'wbs-store-sqlite'],
  ['libs/wbs/application/conformance', 'wbs-conformance'],
  ['libs/wbs/application/core', 'wbs-core'],
  ['libs/wbs/domain/contracts', 'wbs-contracts'],
  ['libs/wbs/domain/domain', 'wbs-domain'],
  ['libs/wbs/domain/validation', 'wbs-validation'],
  // Proof: omitting analytics failed both the destination-map and product-axis cases
  // with this exact root/identity and its product:website tag (2026-10-26).
  ['libs/website/adapters/analytics', 'website-analytics'],
  ['libs/website/adapters/portability-fixture', 'website-portability-fixture'],
  ['libs/website/adapters/store-sqlite', 'website-store-sqlite'],
  ['libs/website/domain/contracts', 'website-contracts'],
] as const;

/**
 * The root ESLint config's `allow` list, each alias paired with the project it reaches. It is
 * repeated here rather than imported because loading `eslint.config.js` runs product lint policy
 * discovery at import time; `eslint-boundaries.test.ts` pins the list itself against the
 * effective config and fails once an entry stops being imported.
 */
const ALLOWED_INFRA_TO_PRODUCT_EDGES = [
  ['@wbs/contracts/solver/supervisor-protocol', 'wbs-solver-supervisor-protocol'],
  ['@wbs/domain', 'wbs-domain'],
] as const;

// Proof: omitting the fleet pair made the real graph oracle report
// `twilight-dash -> tool-fleet`; omitting the scratch pair reported
// `twilight-dash -> tool-test-scratch` (2026-10-11). Omitting the Burokrat pair, after the
// runtime authority moved to Dash, reported `twilight-dash -> twilight-burokrat` (2026-10-11).
// This graph oracle sees project pairs, not source files or import specifiers. The
// product-local effective ESLint tests pin @tools/fleet-plan to cli.ts and its tests,
// @tools/fleet-ssh-transport to `compute/`,
// @tools/test-scratch to tests and @twilight-burokrat/judge to cli.ts, `authority/` and tests,
// and refuse a sibling alias and a relative path into Burokrat.
// Source-bundled SQLite activation has exact importer/leaf ESLint exceptions.
// This project-pair oracle retains the actual static product edges; the effective lint tests
// refuse every sibling importer, barrel, relative path and extra leaf.
// Proof: removing either activation pair independently exposed its actual graph edge (R10, 2026-10-26).
const ALLOWED_ACTIVATION_EDGES = [
  ['tool-remote-scripts', 'wbs-store-sqlite'],
  ['tool-remote-scripts', 'wbs-contracts'],
] as const;

// Proof: omitting the WBS pair reported `twilight-dash -> wbs-contracts` in the real graph oracle.
// Effective ESLint tests separately pin its public alias to the four runtime history consumers.
const ALLOWED_DASH_EDGES = [
  ['twilight-dash', 'tool-fleet'],
  ['twilight-dash', 'tool-test-clock-reads'],
  ['twilight-dash', 'tool-test-scratch'],
  ['twilight-dash', 'twilight-burokrat'],
  // The resources-only exact-alias ESLint regression pins this transport boundary.
  // Proof: omitting this pair reported twilight-dash -> wbs-contracts (2026-10-25).
  // Proof: removing this pair exposed the actual Dash-to-contracts graph edge after the runtime merge (R10, 2026-10-26).
  ['twilight-dash', 'wbs-contracts'],
  // The coordination topology/facts exact-alias ESLint regression pins this boundary to
  // `@wbs/domain` at three files. Proof: without this pair the real graph oracle reported
  // twilight-dash -> wbs-domain (CI run 41244462158 and locally, 2026-11-01).
  ['twilight-dash', 'wbs-domain'],
] as const;

// Both suite apps' `no-ambient-clock.test.ts` apply the shared clock-read detector. Proof:
// omitting the Burokrat pair made the real graph oracle report
// `twilight-burokrat -> tool-test-clock-reads`, and omitting the Dash pair above reported
// `twilight-dash -> tool-test-clock-reads` (2026-10-12). The product-local effective ESLint
// tests pin `@tools/test-clock-reads` to each app's tests.
const ALLOWED_BUROKRAT_EDGES = [['twilight-burokrat', 'tool-test-clock-reads']] as const;

// Navigator exchanges records, not calls: it reads Burokrat's record contracts and WBS's plan
// export and command batch contracts. Proof: omitting the Burokrat pair made the real graph
// oracle report `twilight-navigator -> twilight-burokrat`; omitting the WBS pair reported
// `twilight-navigator -> wbs-contracts` (2026-10-11). The product-local effective ESLint test
// pins the two exact aliases and refuses a sibling alias.
const ALLOWED_NAVIGATOR_RECORD_EDGES = [
  ['twilight-navigator', 'twilight-burokrat'],
  ['twilight-navigator', 'wbs-contracts'],
] as const;

/** Every `from '…';` specifier under `root`, skipping comment lines that merely name one. */
async function importSpecifiersOf(root: string): Promise<readonly string[]> {
  const entries = await readdir(join(fileURLToPath(WORKSPACE), root), {
    recursive: true,
    withFileTypes: true,
  });
  const sources = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => readFile(join(entry.parentPath, entry.name), 'utf8')),
  );
  return sources.flatMap((source) =>
    source
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
      .flatMap((line) => /from '([^']+)';$/.exec(line)?.slice(1) ?? []),
  );
}

interface ProjectManifest {
  readonly name: string;
  readonly tags: readonly string[];
  readonly targets: Readonly<Record<string, object>>;
}

async function createWorkspace(): Promise<string> {
  const workspace = await mkdtemp(join(tmpdir(), 'workspace-projects-'));
  await Promise.all(
    ['apps', 'libs', 'tools'].map((group) => mkdir(join(workspace, group), { recursive: true })),
  );
  return workspace;
}

function manifestOf(name: string): ProjectManifest {
  return {
    name,
    tags: ['scope:lib', 'ring:domain', 'runtime:isomorphic'],
    targets: { test: { executor: 'nx:run-commands' } },
  };
}

async function writeManifest(
  workspace: string,
  root: string,
  manifest: ProjectManifest = manifestOf(root.replaceAll('/', '-')),
): Promise<string> {
  const directory = join(workspace, root);
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'project.json');
  await writeFile(path, `${JSON.stringify(manifest)}\n`);
  return path;
}

async function runNxProjectNames(): Promise<string[]> {
  const nxCli = fileURLToPath(import.meta.resolve('nx/bin/nx.js'));
  const nxRun = Bun.spawn([process.execPath, nxCli, 'show', 'projects', '--json'], {
    cwd: new URL(WORKSPACE).pathname,
    env: { ...process.env, NX_DAEMON: 'false', NX_ISOLATE_PLUGINS: 'false' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(nxRun.stdout).text(),
    new Response(nxRun.stderr).text(),
    nxRun.exited,
  ]);
  if (code !== 0) throw new Error(`Nx project graph failed: ${stderr}`);
  // Proof: spawning `bunx nx` from this Bun test exited 0 with empty stdout,
  // and JSON parsing failed on `Unexpected EOF` (2026-09-14). Resolving the
  // installed CLI makes empty output a failure instead of accepting no graph.
  const names: unknown = JSON.parse(stdout);
  if (!Array.isArray(names) || !names.every((name) => typeof name === 'string')) {
    throw new Error('Nx project graph did not return a string array');
  }
  return names;
}

async function nxProjectGraph(): Promise<ProjectGraph> {
  const inheritedDaemon = process.env['NX_DAEMON'];
  const inheritedIsolation = process.env['NX_ISOLATE_PLUGINS'];
  process.env['NX_DAEMON'] = 'false';
  process.env['NX_ISOLATE_PLUGINS'] = 'false';
  try {
    return await createProjectGraphAsync({ exitOnError: true });
  } finally {
    if (inheritedDaemon === undefined) delete process.env['NX_DAEMON'];
    else process.env['NX_DAEMON'] = inheritedDaemon;
    if (inheritedIsolation === undefined) delete process.env['NX_ISOLATE_PLUGINS'];
    else process.env['NX_ISOLATE_PLUGINS'] = inheritedIsolation;
  }
}

async function nxProjectPairs(): Promise<(readonly [string, string])[]> {
  const graph = await nxProjectGraph();
  return Object.values(graph.nodes)
    .map(({ name, data: { root } }) => [root, name] as const)
    .sort(([left], [right]) => left.localeCompare(right));
}

async function failureMessageOf(reading: Promise<readonly unknown[]>): Promise<string> {
  try {
    await reading;
  } catch (failure) {
    if (failure instanceof Error) return failure.message;
    throw new Error('readProjects rejected without an Error', { cause: failure });
  }
  throw new Error('readProjects unexpectedly succeeded');
}

describe('readProjects', () => {
  it('matches the Nx graph and includes its nested supervisor protocol project', async () => {
    const projects = await readProjects(WORKSPACE);
    const names = projects.map((project) => project.name).sort();
    const pairs = projects.map(({ root, name }) => [root, name] as const);

    expect(names).toContain('wbs-solver-supervisor-protocol');
    expect(names).toEqual((await runNxProjectNames()).sort());
    expect(pairs).toEqual(await nxProjectPairs());
  });

  it('pins every product root and qualified Nx identity in the destination map', async () => {
    const projects = await readProjects(WORKSPACE);
    const productProjects = projects
      .filter(({ root }) => root.startsWith('apps/') || root.startsWith('libs/'))
      .map(({ root, name }) => [root, name] as const);

    // Proof: before the coordinated move this owning Nx target returned all 18
    // unqualified roots and names against this exact destination oracle.
    expect(productProjects).toEqual([...EXPECTED_PRODUCT_PROJECTS]);
  });

  it('activates the product axis of its own directory on every app and library', async () => {
    const projects = await readProjects(WORKSPACE);
    const products = projects
      .filter(({ root }) => root.startsWith('apps/') || root.startsWith('libs/'))
      .map(({ root, tags }) => [root, tags.filter((tag) => tag.startsWith('product:'))] as const);

    // Proof: removing product:wbs from libs/wbs/domain/contracts made the owning Nx target
    // report its exact root with an empty product-tag collection (2026-09-14).
    // Proof: removing product:shared from libs/shared/domain/validation made it
    // report that root with an empty product-tag collection (2026-09-15).
    expect(products).toEqual(
      EXPECTED_PRODUCT_PROJECTS.map(([root]) => {
        const segments = root.split('/');
        const suite = segments[0] === 'apps' && APPLICATION_SUITES.includes(segments[1]);
        return [root, [`product:${segments[suite ? 2 : 1]}`]];
      }),
    );
  });

  it('discovers projects below another project and ignores only named generated trees', async () => {
    const workspace = await createWorkspace();
    await Promise.all([
      writeManifest(workspace, 'libs/outer', manifestOf('outer')),
      writeManifest(workspace, 'libs/outer/nested/protocol', manifestOf('protocol')),
      writeManifest(workspace, 'libs/probe/application/nested/core', manifestOf('probe-core')),
      writeManifest(workspace, 'libs/outer/node_modules/hidden', manifestOf('dependency-copy')),
      writeManifest(workspace, 'libs/outer/dist/hidden', manifestOf('generated-copy')),
      writeManifest(workspace, 'libs/outer/.nx/hidden', manifestOf('nx-copy')),
      writeManifest(workspace, 'libs/outer/coverage/hidden', manifestOf('coverage-copy')),
      writeManifest(workspace, 'libs/outer/.git/hidden', manifestOf('git-copy')),
    ]);

    expect(await readProjects(workspace)).toEqual([
      expect.objectContaining({ root: 'libs/outer', name: 'outer' }),
      expect.objectContaining({ root: 'libs/outer/nested/protocol', name: 'protocol' }),
      expect.objectContaining({
        root: 'libs/probe/application/nested/core',
        name: 'probe-core',
      }),
    ]);
  });

  it('models an ordinary directory without a manifest', async () => {
    const workspace = await createWorkspace();
    await mkdir(join(workspace, 'apps', 'ordinary'), { recursive: true });

    expect(await readProjects(workspace)).toEqual([]);
  });

  it('rejects a duplicate project name', async () => {
    const workspace = await createWorkspace();
    await Promise.all([
      writeManifest(workspace, 'apps/one', manifestOf('duplicate')),
      writeManifest(workspace, 'libs/two', manifestOf('duplicate')),
    ]);

    expect(await failureMessageOf(readProjects(workspace))).toBe(
      'duplicate project name duplicate: apps/one and libs/two',
    );
  });

  it('rejects malformed and structurally invalid manifests', async () => {
    const malformedWorkspace = await createWorkspace();
    const malformed = await writeManifest(malformedWorkspace, 'apps/broken');
    await writeFile(malformed, '{');
    expect(await failureMessageOf(readProjects(malformedWorkspace))).toMatch(
      /cannot parse apps\/broken\/project\.json/,
    );

    const invalidWorkspace = await createWorkspace();
    const invalid = await writeManifest(invalidWorkspace, 'apps/broken');
    await writeFile(
      invalid,
      '{"name":"broken","tags":["scope:lib","ring:domain","runtime:isomorphic"],"targets":[]}',
    );
    expect(await failureMessageOf(readProjects(invalidWorkspace))).toMatch(
      /apps\/broken\/project\.json has invalid targets/,
    );
  });

  it('rejects a manifest with no ring tag', async () => {
    const workspace = await createWorkspace();
    const manifest = manifestOf('missing-ring');
    await writeManifest(workspace, 'libs/missing-ring', {
      ...manifest,
      tags: manifest.tags.filter((tag) => !tag.startsWith('ring:')),
    });

    expect(await failureMessageOf(readProjects(workspace))).toMatch(
      /libs\/missing-ring\/project\.json must carry exactly one ring: tag; found 0/,
    );
  });

  it('rejects a manifest with two ring tags', async () => {
    const workspace = await createWorkspace();
    const manifest = manifestOf('duplicate-ring');
    await writeManifest(workspace, 'libs/duplicate-ring', {
      ...manifest,
      tags: [...manifest.tags, 'ring:adapter'],
    });

    expect(await failureMessageOf(readProjects(workspace))).toMatch(
      /libs\/duplicate-ring\/project\.json must carry exactly one ring: tag; found 2/,
    );
  });

  it('rejects a manifest with no targets', async () => {
    const workspace = await createWorkspace();
    await writeManifest(workspace, 'tools/no-targets', {
      ...manifestOf('no-targets'),
      targets: {},
    });

    expect(await failureMessageOf(readProjects(workspace))).toMatch(
      /tools\/no-targets\/project\.json must declare at least one target/,
    );
  });

  it('rejects a project directory reached through a symlink', async () => {
    const workspace = await createWorkspace();
    const source = join(workspace, 'source-project');
    await mkdir(source, { recursive: true });
    await writeFile(join(source, 'project.json'), `${JSON.stringify(manifestOf('linked'))}\n`);
    await symlink(source, join(workspace, 'libs', 'linked'));

    expect(await failureMessageOf(readProjects(workspace))).toBe(
      'directory is symlinked: libs/linked',
    );
  });

  it('rejects every symlinked directory even when it has no manifest', async () => {
    const workspace = await createWorkspace();
    const source = join(workspace, 'ordinary-source');
    await mkdir(source, { recursive: true });
    await symlink(source, join(workspace, 'apps', 'linked'));

    expect(await failureMessageOf(readProjects(workspace))).toBe(
      'directory is symlinked: apps/linked',
    );
  });

  it('rejects each symlinked top-level project group before traversing it', async () => {
    const messages = await Promise.all(
      ['apps', 'libs', 'tools'].map(async (group) => {
        const workspace = await createWorkspace();
        const source = join(workspace, `borrowed-${group}`);
        await writeManifest(source, 'project', manifestOf(`borrowed-${group}`));
        await rm(join(workspace, group), { recursive: true });
        await symlink(source, join(workspace, group));
        return failureMessageOf(readProjects(workspace));
      }),
    );

    expect(messages).toEqual([
      'directory is symlinked: apps',
      'directory is symlinked: libs',
      'directory is symlinked: tools',
    ]);
  });

  it('rejects an unreadable directory', async () => {
    const workspace = await createWorkspace();
    const blocked = join(workspace, 'tools', 'blocked');
    await mkdir(blocked, { recursive: true });
    await chmod(blocked, 0o000);
    try {
      expect(await failureMessageOf(readProjects(workspace))).toMatch(
        /cannot read directory tools\/blocked/,
      );
    } finally {
      await chmod(blocked, 0o700);
    }
  });

  it('rejects an unreadable manifest', async () => {
    const workspace = await createWorkspace();
    const manifest = await writeManifest(workspace, 'tools/blocked');
    await chmod(manifest, 0o000);
    try {
      expect(await failureMessageOf(readProjects(workspace))).toMatch(
        /cannot read tools\/blocked\/project\.json/,
      );
    } finally {
      await chmod(manifest, 0o600);
    }
  });
});

describe('productConstraints', () => {
  it('generates a sorted same-or-shared rule per product, then one infra rule', () => {
    const project = (name: string, tags: readonly string[]) => ({
      root: `libs/${name}`,
      name,
      tags,
      targets: { lint: {} },
    });

    expect(
      productConstraints([
        project('wbs-core', ['product:wbs']),
        project('probe-core', ['product:probe']),
        project('shared-core', ['product:shared']),
        project('infra', ['scope:infra']),
        project('wbs-adapter', ['product:wbs']),
      ]),
    ).toEqual([
      {
        sourceTag: 'product:probe',
        onlyDependOnLibsWithTags: ['product:probe', 'product:shared'],
      },
      { sourceTag: 'product:shared', onlyDependOnLibsWithTags: ['product:shared'] },
      {
        sourceTag: 'product:wbs',
        onlyDependOnLibsWithTags: ['product:wbs', 'product:shared'],
      },
      // One trailing infra rule, after every per-product rule and never repeated.
      { sourceTag: 'scope:infra', onlyDependOnLibsWithTags: ['scope:infra', 'product:shared'] },
    ]);
  });

  it('is satisfiable by every internal dependency in the actual repository graph', async () => {
    const projects = await readProjects(WORKSPACE);
    const constraints = productConstraints(projects);
    const graph = await nxProjectGraph();
    const violations: string[] = [];
    const providerNames = ['twilight-burokrat', 'twilight-dash', 'twilight-navigator'];
    const puniEdges = graph.dependencies['puni-cli'];
    // Proof: c31-integration-b-graph-missing-dynamic; injected graph-missing-dynamic in apps/puni/cli/src/execute-command.ts failed `productConstraints > is satisfiable by every internal dependency in the actual repository graph`; restoration passed. Actual current source graph with graph/file-map cache explicitly disabled; structural importer/type ownership only, no automatic cache invalidation or mutant application runtime claim.
    // Proof: c31-integration-b-graph-implicit-provider; injected graph-implicit-provider in apps/puni/cli/project.json failed `productConstraints > is satisfiable by every internal dependency in the actual repository graph`; restoration passed. Actual current source graph with graph/file-map cache explicitly disabled; structural importer/type ownership only, no automatic cache invalidation or mutant application runtime claim.
    expect(
      puniEdges
        .filter((edge) => providerNames.includes(edge.target))
        .map((edge) => edge.target + ':' + edge.type)
        .sort(),
    ).toEqual(providerNames.flatMap((name) => [name + ':static', name + ':dynamic']).sort());
    const staticImporters = [
      {
        source: 'puni-cli',
        target: 'tool-test-performance-execution',
        files: ['apps/puni/cli/src/packaging/test-level-installation.test.fixture.ts'],
      },
      {
        source: 'tool-devsync',
        target: 'twilight-dash',
        files: [
          'tools/tool-devsync/src/browser-level.ts',
          'tools/tool-devsync/src/performance-level.ts',
          'tools/tool-devsync/src/performance-processes.ts',
          'tools/tool-devsync/src/source-test-level-context.ts',
        ],
      },
      {
        source: 'tool-devsync',
        target: 'puni-cli',
        files: ['tools/tool-devsync/src/k3s/forge-installation.ts'],
      },
      {
        source: 'tool-remote-scripts',
        target: 'puni-cli',
        files: ['tools/tool-remote-scripts/src/lib/source-puni-installation.ts'],
      },
    ];
    for (const { source, target, files } of staticImporters) {
      const types = graph.dependencies[source]
        .filter((edge) => edge.target === target)
        .map((edge) => edge.type);
      // Proof: this graph test received [] after the installation fixture lost its execution
      // dependency, and ['implicit', 'static'] after a remote-scripts manifest edge was added.
      expect(types, `${source} -> ${target} edge types`).toEqual(['static']);
      const importers = getFileMap()
        .fileMap.projectFileMap[source].filter((file) =>
          file.deps?.some(
            (edge) => fileDataDepTarget(edge) === target && fileDataDepType(edge) === 'static',
          ),
        )
        .map((file) => file.file)
        .sort();
      // Proof: the actual Devsync-to-Dash graph gained sync.ts after a peer re-export and lost
      // source-test-level-context.ts after its type import was removed. Each failed this equality.
      expect(importers, `${source} -> ${target} static importers`).toEqual(files);
    }
    for (const project of projects) {
      // A product-less project is the infra rule's subject: the tools reach infra and the
      // shared product, plus whatever the root config's `allow` list excuses.
      const sourceTag = project.tags.find((tag) => tag.startsWith('product:')) ?? 'scope:infra';
      const constraint = constraints.find((candidate) => candidate.sourceTag === sourceTag);
      if (constraint === undefined) throw new Error(`missing product constraint for ${sourceTag}`);
      const specifiers = sourceTag === 'scope:infra' ? await importSpecifiersOf(project.root) : [];
      for (const dependency of graph.dependencies[project.name] ?? []) {
        if (!Object.hasOwn(graph.nodes, dependency.target)) continue;
        const target = graph.nodes[dependency.target];
        if (
          constraint.onlyDependOnLibsWithTags.some((allowed) => target.data.tags?.includes(allowed))
        ) {
          continue;
        }
        if (
          [
            ...ALLOWED_DASH_EDGES,
            ...ALLOWED_ACTIVATION_EDGES,
            ...ALLOWED_BUROKRAT_EDGES,
            ...ALLOWED_NAVIGATOR_RECORD_EDGES,
          ].some(([source, reached]) => project.name === source && target.name === reached)
        ) {
          continue;
        }
        if (
          project.name === 'puni-cli' &&
          ['twilight-burokrat', 'twilight-dash', 'twilight-navigator'].includes(target.name)
        ) {
          const importers = getFileMap()
            .fileMap.projectFileMap[project.name].filter((file) =>
              file.deps?.some(
                (reached) =>
                  fileDataDepTarget(reached) === target.name &&
                  fileDataDepType(reached) === (dependency.type as DependencyType),
              ),
            )
            .map((file) => file.file)
            .sort();
          const expectedImporters =
            dependency.type === 'dynamic'
              ? target.name === 'twilight-navigator'
                ? ['apps/puni/cli/src/execute-command.ts']
                : [
                    'apps/puni/cli/src/execute-command.ts',
                    'apps/puni/cli/src/packaging/test-levels.ts',
                  ]
              : target.name === 'twilight-burokrat'
                ? [
                    'apps/puni/cli/src/cli-parser.ts',
                    'apps/puni/cli/src/packaging/build.ts',
                    'apps/puni/cli/src/packaging/install.ts',
                    'apps/puni/cli/src/packaging/prepare-source-test-levels.ts',
                    'apps/puni/cli/src/packaging/prepare-test-level-assets-cli.ts',
                    'apps/puni/cli/src/packaging/selection.ts',
                  ]
                : target.name === 'twilight-dash'
                  ? [
                      'apps/puni/cli/src/cli-parser.ts',
                      'apps/puni/cli/src/execute-command.ts',
                      'apps/puni/cli/src/packaging/test-level-installation.test.fixture.ts',
                      'apps/puni/cli/src/packaging/test-levels.ts',
                    ]
                  : ['apps/puni/cli/src/cli-parser.ts'];
          // Proof: c31-integration-b-graph-extra-static; injected graph-extra-static in apps/puni/cli/src/version.ts failed `productConstraints > is satisfiable by every internal dependency in the actual repository graph`; restoration passed. Actual current source graph with graph/file-map cache explicitly disabled; structural importer/type ownership only, no automatic cache invalidation or mutant application runtime claim.
          // Proof: c31-integration-b-graph-extra-dynamic; injected graph-extra-dynamic in apps/puni/cli/src/version.ts failed `productConstraints > is satisfiable by every internal dependency in the actual repository graph`; restoration passed. Actual current source graph with graph/file-map cache explicitly disabled; structural importer/type ownership only, no automatic cache invalidation or mutant application runtime claim.
          // Proof: c31-integration-b-graph-missing-builder; injected graph-missing-builder in apps/puni/cli/src/packaging/build.ts failed `productConstraints > is satisfiable by every internal dependency in the actual repository graph`; restoration passed. Actual current source graph with graph/file-map cache explicitly disabled; structural importer/type ownership only, no automatic cache invalidation or mutant application runtime claim.
          // Proof: removing the Burokrat dynamic import in packaging/test-levels.ts left the
          // execute-command.ts importer intact and failed this graph test on the missing client.
          expect(importers).toEqual(expectedImporters);
          continue;
        }
        if (
          staticImporters.some(
            ({ source, target: reached }) => source === project.name && reached === target.name,
          )
        ) {
          continue;
        }
        if (project.name === 'tool-remote-scripts' && target.name === 'wbs-be-01') {
          // Proof: a real implicit manifest edge with the valid health importer retained failed here with Received implicit.
          expect(dependency.type).toBe('static');
          const importers = getFileMap()
            .fileMap.projectFileMap[project.name].filter((file) =>
              file.deps?.some((reached) => fileDataDepTarget(reached) === target.name),
            )
            .map((file) => file.file)
            .sort();
          // Proof: an actual extra production importer failed this sole-file equality; exact restoration passed.
          expect(importers).toEqual([
            'tools/tool-remote-scripts/src/lib/dependency-participant-health.test.ts',
          ]);
          continue;
        }
        // Proof: POLICY-R5 G01/G05 removed each new target route; this actual-graph
        // oracle reported its forbidden edge. G02/G03/G06/G07 added one actual
        // production/test importer and failed the exact receiver-file assertion.
        const expectedImporter =
          project.name === 'wbs-be-01' && target.name === 'twilight-dash'
            ? 'apps/wbs/be-01/scripts/resource-cleanup-smoke.ts'
            : project.name === 'twilight-dash' &&
                ['wbs-be-01', 'wbs-observability', 'wbs-store-sqlite'].includes(target.name)
              ? 'apps/twilight-structure/twilight-dash/cli/src/runs/testing/recovery-receiver.ts'
              : undefined;
        if (expectedImporter !== undefined) {
          const importers = getFileMap()
            .fileMap.projectFileMap[project.name].filter((file) =>
              file.deps?.some((dependency) => fileDataDepTarget(dependency) === target.name),
            )
            .map((file) => file.file)
            .sort();
          // The smoke and private receiver compose real applications; their exact files alone own these edges.
          // Proof: an extra production importer and an unattributed implicit edge each
          // failed this exact-file assertion (2026-10-25).
          // Proof: graph-runtime and graph-test injected actual additional Dash importers; each failed this exact-source assertion, then passed after exact removal (2026-10-29).
          expect(
            importers,
            `POLICY-R5 graph ${project.name} -> ${target.name} exact importer`,
          ).toEqual([expectedImporter]);
          // Proof: POLICY-R5 G04/G08 added an actual implicit edge beside the unchanged
          // receiver import for each new target; the static-edge assertion failed.
          // Proof: graph-implicit added an actual implicit edge alongside the approved receiver importer; it failed with implicit rather than static, then passed after exact project.json restoration.
          if (project.name === 'twilight-dash')
            expect(dependency.type, `POLICY-R5 graph ${target.name} static edge`).toBe('static');
          continue;
        }
        // Excused only when the edge is reached through an allowed alias and through no
        // subpath of it: another subpath resolves to the same project, so matching on the
        // project alone would widen the exception past what lint permits. The root config's
        // entries are anchored regular expressions and excuse the exact specifier only, and
        // this oracle refuses the subpaths independently of that spelling.
        const excusing = ALLOWED_INFRA_TO_PRODUCT_EDGES.filter(
          ([alias, reached]) => reached === target.name && specifiers.includes(alias),
        );
        const subpathed = excusing.some(([alias]) =>
          specifiers.some((specifier) => specifier.startsWith(`${alias}/`)),
        );
        if (excusing.length > 0 && !subpathed) continue;
        violations.push(`${project.name} -> ${target.name}`);
      }
    }

    // Proof: removing product:wbs from libs/wbs/domain/contracts made this real Nx graph
    // oracle report all ten incoming WBS dependency edges (2026-09-14). Emptying
    // `ALLOWED_INFRA_TO_PRODUCT_EDGES` made the product-less half report
    // `tool-dev-setup -> wbs-domain` and `tool-remote-scripts ->
    // wbs-solver-supervisor-protocol`, the two edges lint's `allow` list excuses. Importing
    // `@wbs/core` from tools/tool-smoke reported `tool-smoke -> wbs-core`, and importing the
    // unlisted `@wbs/domain/workday` from tools/dev reported `tool-dev-setup -> wbs-domain`
    // even with `@wbs/domain` itself allowed (2026-09-15).
    expect(violations).toEqual([]);
  });
});

describe('source-bundled activation graph', () => {
  it('retains real static source dependencies, leaf ownership and product/runtime tags', async () => {
    const graph = await nxProjectGraph();
    const imports = [
      'db',
      'backup',
      'migration-set',
      'cross-work-package-dependency-activation',
      'migrate',
    ];
    const configuration: unknown = JSON.parse(
      await readFile(new URL('tsconfig.base.json', WORKSPACE), 'utf8'),
    );
    if (
      typeof configuration !== 'object' ||
      configuration === null ||
      !('compilerOptions' in configuration)
    )
      throw new Error('TypeScript options unavailable');
    const options = configuration.compilerOptions;
    if (typeof options !== 'object' || options === null || !('paths' in options))
      throw new Error('TypeScript paths unavailable');
    const paths = options.paths;
    if (typeof paths !== 'object' || paths === null) throw new Error('TypeScript paths malformed');
    for (const leaf of imports)
      expect(Reflect.get(paths, `@wbs/store-sqlite/${leaf}`)).toEqual([
        `./libs/wbs/adapters/store-sqlite/src/${leaf}.ts`,
      ]);
    expect(Reflect.get(paths, '@wbs/contracts/dependency-runtime')).toEqual([
      './libs/wbs/domain/contracts/src/dependency-runtime.ts',
    ]);
    expect(graph.nodes['wbs-store-sqlite'].data.root).toBe('libs/wbs/adapters/store-sqlite');
    expect([...(graph.nodes['wbs-store-sqlite'].data.tags ?? [])].sort()).toEqual([
      'product:wbs',
      'ring:adapter',
      'runtime:bun',
      'scope:shared',
    ]);
    expect(graph.nodes['wbs-contracts'].data.root).toBe('libs/wbs/domain/contracts');
    expect([...(graph.nodes['wbs-contracts'].data.tags ?? [])].sort()).toEqual([
      'product:wbs',
      'ring:domain',
      'runtime:isomorphic',
      'scope:shared',
      'type:contracts',
    ]);
    for (const target of ['wbs-store-sqlite', 'wbs-contracts'])
      expect(
        graph.dependencies['tool-remote-scripts'].some(
          (edge) => edge.type === 'static' && edge.target === target,
        ),
      ).toBe(true);
    expect(graph.nodes['tool-remote-scripts'].data.targets?.['build']?.inputs).toContain(
      '^production',
    );
    expect(graph.nodes['tool-remote-scripts'].data.targets?.['test']?.inputs).toContain(
      '^production',
    );
  }, 30000);
});
