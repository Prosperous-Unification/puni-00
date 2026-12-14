import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { type } from 'arktype';
import { expect, test } from 'bun:test';

import { readTwilightRequirementRoutes } from './twilight-requirement-routes';

const root = resolve(import.meta.dir, '../../..');
test('every Twilight product requirement resolves to named delivery work', () => {
  const routes = readTwilightRequirementRoutes(root);
  expect(routes.size).toBeGreaterThan(0);
  expect(routes.get('TS-37')?.at(0)).toMatch(/^\[Task 13\]\(.*#task-13-/);
  expect(routes.get('TS-32')?.at(-1)).toContain('slices 13.2, 13.3a, 13.3b, 13.3c, 13.3d, 13.4');
});

test.each([
  { label: 'missing', ids: ['TS-01'], location: 1, error: 'Missing delivery route TS-02' },
  {
    label: 'duplicate',
    ids: ['TS-01', 'TS-02', 'TS-01'],
    location: 1,
    error: 'Unexpected or duplicate delivery route TS-01',
  },
  {
    label: 'unknown task',
    ids: ['TS-01', 'TS-02'],
    location: 99,
    error: 'Unknown delivery Task 99',
  },
  {
    label: 'unknown slice',
    ids: ['TS-01', 'TS-02'],
    location: { task: 1, slices: ['1.99'] },
    error: 'Unknown delivery slice 1.99',
  },
  {
    label: 'unknown heading',
    ids: ['TS-01', 'TS-02'],
    location: { label: 'Other', href: '#absent' },
    error: 'Unknown delivery heading #absent',
  },
])('the operator resolver rejects routes with $label references', ({ ids, location, error }) => {
  const checkout = mkdtempSync(resolve(tmpdir(), 'twilight-routes-'));
  try {
    const catalog = resolve(checkout, 'docs/twilight-structure');
    const plan = resolve(checkout, 'openspec/changes/twilight-control-plane');
    mkdirSync(catalog, { recursive: true });
    mkdirSync(plan, { recursive: true });
    writeFileSync(
      resolve(catalog, 'spec.md'),
      '## Requirements stated by the user\n\n[delivery location](../../openspec/changes/twilight-control-plane/tasks.md#user-requirement-to-delivery-location)\n\n### TS-01\n\nOne.\n\n### TS-02\n\nTwo.\n',
    );
    writeFileSync(
      resolve(plan, 'tasks.md'),
      '## Task 1: Implement\n\n- [ ] 1.0 First task.\n\n### User requirement to delivery location\n\n[Requirement routes](requirement-routes.json)\n',
    );
    writeFileSync(
      resolve(plan, 'requirement-routes.json'),
      JSON.stringify({ schemaVersion: 1, routes: [{ requirements: ids, locations: [location] }] }),
    );
    expect(() => readTwilightRequirementRoutes(checkout)).toThrow(error);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

const executionProfile = type({
  stages: type({
    id: 'string',
    after: 'string[]',
    'command?': 'string',
    'scope?': "'run' | 'deliverable' | 'candidate'",
    'artifact?': 'string',
    'artifacts?': 'string[]',
  }).array(),
  activities: type({ id: 'string', stage: 'string' }).array(),
  triggerWorkflows: {
    '[string]': { activities: type({ id: 'string', 'after?': 'string[]' }).array() },
  },
  repositoryFloor: {
    revisions: {
      'personal-delivery': {
        terminalStage: 'string',
        commands: 'string[]',
        activities: 'string[]',
      },
    },
  },
  releaseEnvelope: { decidedBy: 'string', activity: 'string' },
});

function dependencyClosure(
  entries: readonly { id: string; after?: readonly string[] }[],
  graph: string,
): ReadonlyMap<string, ReadonlySet<string>> {
  const nodes = new Map(entries.map((entry) => [entry.id, entry]));
  if (nodes.size !== entries.length) throw new Error(`Duplicate ID in ${graph}`);
  const visiting = new Set<string>();
  const complete = new Map<string, ReadonlySet<string>>();
  function visit(id: string): ReadonlySet<string> {
    const cached = complete.get(id);
    if (cached) return cached;
    const node = nodes.get(id);
    if (!node) throw new Error(`Unknown dependency ${id} in ${graph}`);
    if (visiting.has(id)) throw new Error(`Dependency cycle through ${id} in ${graph}`);
    visiting.add(id);
    const needed = new Set(node.after);
    for (const prior of node.after ?? []) {
      for (const ancestor of visit(prior)) needed.add(ancestor);
    }
    visiting.delete(id);
    complete.set(id, needed);
    return needed;
  }
  for (const id of nodes.keys()) visit(id);
  return complete;
}

const twilightSchema = resolve(root, 'openspec/schemas/twilight-v1');
const readTwilightYaml = (name: string): unknown =>
  Bun.YAML.parse(readFileSync(resolve(twilightSchema, name), 'utf8'));

test('Twilight artifact, delivery and trigger graphs validate every node in their own namespace', () => {
  const schema = type({
    artifacts: type({ id: 'string', requires: 'string[]' }).array(),
  }).assert(readTwilightYaml('schema.yaml'));
  const artifacts = dependencyClosure(
    schema.artifacts.map(({ id, requires }) => ({ id, after: requires })),
    'artifact graph',
  );
  const profile = executionProfile.assert(readTwilightYaml('execution.yaml'));
  const stages = dependencyClosure(profile.stages, 'delivery stage graph');
  for (const stage of profile.stages) {
    const mappings = stage.artifact === undefined ? (stage.artifacts ?? []) : [stage.artifact];
    expect(stage.artifact === undefined || stage.artifacts === undefined).toBe(true);
    for (const id of mappings)
      expect(artifacts.has(id), `${stage.id} maps unknown artifact ${id}`).toBe(true);
  }
  expect(new Set(profile.activities.map(({ id }) => id)).size).toBe(profile.activities.length);
  for (const { id, stage } of profile.activities) {
    expect(stages.has(stage), `${id} maps unknown stage ${stage}`).toBe(true);
  }
  for (const [name, workflow] of Object.entries(profile.triggerWorkflows)) {
    dependencyClosure(workflow.activities, `trigger workflow ${name}`);
  }
});

test('the personal delivery profile requires staging and acceptance before publication and human-commanded release', () => {
  const profile = executionProfile.assert(readTwilightYaml('execution.yaml'));
  const stages = new Map(profile.stages.map((stage) => [stage.id, stage]));
  const prerequisites = dependencyClosure(profile.stages, 'delivery stage graph');

  const floor = profile.repositoryFloor.revisions['personal-delivery'];
  const required = [
    ['staging.deploy', 'staging'],
    ['acceptance.cloud-browser', 'acceptance'],
    ['acceptance.browser-report', 'acceptance-report'],
    ['publication.main', 'publication'],
    ['handoff.dev-main', 'handoff'],
    ['release.production', 'release'],
  ] as const;
  let previous: string | undefined;
  for (const [activity, stage] of required) {
    expect(
      profile.activities.filter((entry) => entry.id === activity).map((entry) => entry.stage),
    ).toEqual([stage]);
    expect(floor.activities).toContain(activity);
    if (previous !== undefined) expect(prerequisites.get(stage)?.has(previous)).toBe(true);
    previous = stage;
  }
  expect(floor.terminalStage).toBe('release');
  expect(floor.commands).toContain('release');
  expect(stages.get('release')?.command).toBe('release');
  // Proof: granting release authority to an agent passed the original docs gate and failed this assertion.
  expect(profile.releaseEnvelope.decidedBy).toBe('human');
  expect(profile.releaseEnvelope.activity).toBe('release.production');
});

const lifecycleTargetKinds: Readonly<Record<string, 'stage' | 'activity' | 'either' | 'wildcard'>> =
  {
    beforeStage: 'stage',
    afterStage: 'stage',
    beforeActivity: 'activity',
    afterActivity: 'activity',
    beforeTool: 'activity',
    afterTool: 'activity',
    onFinding: 'either',
    onApproval: 'either',
    onRework: 'either',
    onFailure: 'either',
    onCancel: 'either',
    onTrigger: 'wildcard',
    onProfileChange: 'wildcard',
    onBudgetThreshold: 'wildcard',
    onReconciling: 'wildcard',
  };

test('Twilight policies and hooks use declared lifecycle points and trigger kinds', () => {
  const profile = type({
    stages: type({ id: 'string' }).array(),
    activities: type({ id: 'string' }).array(),
    policies: { '[string]': 'unknown' },
    hooks: type({ at: 'string[]' }).array(),
  }).assert(
    Bun.YAML.parse(
      readFileSync(resolve(root, 'openspec/schemas/twilight-v1/execution.yaml'), 'utf8'),
    ),
  );
  const stageIds = new Set(profile.stages.map(({ id }) => id));
  const activityIds = new Set(profile.activities.map(({ id }) => id));
  const targets: Readonly<Record<'stage' | 'activity' | 'either', ReadonlySet<string>>> = {
    stage: stageIds,
    activity: activityIds,
    either: new Set([...stageIds, ...activityIds]),
  };
  function checkPoint(point: string) {
    const parts = /^([^.]+)\.(.+)$/.exec(point);
    const event = parts?.[1];
    const target = parts?.[2];
    const kind =
      event !== undefined && Object.hasOwn(lifecycleTargetKinds, event)
        ? lifecycleTargetKinds[event]
        : undefined;
    if (kind === undefined || target === undefined)
      throw new Error(`Unknown lifecycle point ${point}`);
    if (target === '*') return;
    if (kind === 'wildcard') throw new Error(`Lifecycle point ${point} requires a wildcard`);
    if (!targets[kind].has(target)) throw new Error(`Invalid ${kind} target in ${point}`);
  }

  for (const point of [
    ...Object.keys(profile.policies),
    ...profile.hooks.flatMap(({ at }) => at),
  ]) {
    checkPoint(point);
  }
  const triggerPolicy = profile.policies['onTrigger.*'];
  if (triggerPolicy !== undefined) {
    const { triggerKinds } = type({
      triggerKinds: type("'manual' | 'schedule' | 'webhook'").array(),
    }).assert(triggerPolicy);
    expect(triggerKinds.length).toBeGreaterThan(0);
  }
});
