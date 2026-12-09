import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'bun:test';

import { canonicalisePlanInput, serialiseCanonicalPlanInput } from './canonical-plan-input';
import { projectSavedPlanInput } from './comparison-input';
import { diffPlans } from './diff-plans';
import { LEGACY_PLAN_INPUT_SCHEMA_VERSION } from './legacy-input-fields';
import { readLegacySavedPlanInput11 } from './legacy-input11';
import { normalisePlanInputForward as normaliseLegacyBody } from './normalise-plan-input';
import { canonicalisePlanInputV12 } from './versioned-plan-input';
const normalisePlanInputForward = (body: Record<string, unknown>, version: number) => {
  const { workPackage: ignoredCurrentParent, ...fields } = body;
  const project = readLegacySavedPlanInput11(
    JSON.parse(
      readFileSync(new URL('./fixtures/constructed-input11-local.txt', import.meta.url), 'utf8'),
    ),
  ).workPackage;
  const normalized = normaliseLegacyBody({ ...fields, project }, version);
  if (typeof normalized !== 'object' || normalized === null || Array.isArray(normalized))
    throw new Error('legacy normalizer returned no object');
  // Boundary: the actual normalizer returned an object; indexed values remain unknown.
  return normalized as Record<string, unknown>;
};
import { planFixtureRows } from './plan-fixture';

const fact = { workItemId: 'w2', stepId: 's1', blockedAt: -3 };
const input = () => canonicalisePlanInput({ ...planFixtureRows, stepBlockages: [fact] });

describe('saved direct step blockage', () => {
  it('captures sorted direct facts and changes saved bytes', () => {
    const facts = [fact, { ...fact, stepId: 's2', blockedAt: 12 }];
    const capture = canonicalisePlanInput({ ...planFixtureRows, stepBlockages: facts });
    const hash = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex');
    expect(hash(capture)).not.toBe(
      hash(canonicalisePlanInput({ ...planFixtureRows, stepBlockages: [] })),
    );
    expect('schemaVersion' in capture).toBe(false);
    expect(capture.stepBlockages).toEqual(facts);
    expect(
      canonicalisePlanInput({ ...planFixtureRows, stepBlockages: [...facts].reverse() }),
    ).toEqual(capture);
    expect(serialiseCanonicalPlanInput(capture)).not.toBe(
      serialiseCanonicalPlanInput(canonicalisePlanInput({ ...planFixtureRows, stepBlockages: [] })),
    );
  });

  it('retains direct facts on done nodes without deriving proxy facts', () => {
    const captured = canonicalisePlanInput({
      ...planFixtureRows,
      stepBlockages: [fact],
      stepValues: planFixtureRows.stepValues.map((row) => ({ ...row, progress: 'done' as const })),
    });
    expect(captured.stepBlockages).toEqual([fact]);
  });

  it('upgrades schema6 without mutating stored facts or bytes', () => {
    const { stepBlockages: omitted, ...legacy } = input();
    expect(omitted).toEqual([fact]);
    const body = { ...legacy, schemaVersion: 6 };
    const bytes = JSON.stringify(body);
    const upgraded = normalisePlanInputForward(body, 6);
    expect(upgraded['schemaVersion']).toBe(LEGACY_PLAN_INPUT_SCHEMA_VERSION);
    expect(upgraded['stepBlockages']).toEqual([]);
    expect(JSON.stringify(body)).toBe(bytes);
  });

  it('compares additions, removals and time changes by owner and step', () => {
    const side = (stepBlockages: readonly (typeof fact)[]) => ({
      comparison: { kind: 'captured' as const },
      ...projectSavedPlanInput(
        canonicalisePlanInputV12({ ...planFixtureRows, stepBlockages }, { kind: 'local' }),
        12,
      ),
      schedule: { present: false as const, absentReason: 'pending' },
    });
    expect(diffPlans(side([]), side([fact])).input).toEqual([
      { category: 'progress', path: 'stepBlockages[w2:s1]', left: undefined, right: fact },
    ]);
    expect(diffPlans(side([fact]), side([])).input[0]?.path).toBe('stepBlockages[w2:s1]');
    expect(diffPlans(side([fact]), side([{ ...fact, blockedAt: 4 }])).input).toEqual([
      { category: 'progress', path: 'stepBlockages[w2:s1].blockedAt', left: -3, right: 4 },
    ]);
  });

  it('reports each blocked-time change when owner and step IDs contain delimiters', () => {
    const pairs = [
      { workItemId: 'a', stepId: 'b:c', blockedAt: -7 },
      { workItemId: 'a:b', stepId: 'c', blockedAt: 0 },
      { workItemId: 'a', stepId: 'b%3Ac', blockedAt: 9 },
    ];
    const capture = (stepBlockages: typeof pairs) => ({
      comparison: { kind: 'captured' as const },
      ...projectSavedPlanInput(
        canonicalisePlanInputV12(
          {
            ...planFixtureRows,
            workItems: [
              ...planFixtureRows.workItems,
              ...['a', 'a:b'].map((id) => ({
                ...planFixtureRows.workItems[0],
                id,
                parentId: null,
              })),
            ],
            steps: [
              ...planFixtureRows.steps,
              ...['b:c', 'c', 'b%3Ac'].map((id) => ({ ...planFixtureRows.steps[0], id })),
            ],
            stepBlockages,
          },
          { kind: 'local' },
        ),
        12,
      ),
      schedule: { present: false as const, absentReason: 'pending' },
    });
    const original = capture(pairs);
    const paths = ['a:b%3Ac', 'a%3Ab:c', 'a:b%253Ac'];
    for (const [index, pair] of pairs.entries()) {
      const changed = capture(pairs.map((row) => (row === pair ? { ...row, blockedAt: 42 } : row)));
      expect(diffPlans(original, changed).input).toEqual([
        {
          category: 'progress',
          path: `stepBlockages[${paths[index]}].blockedAt`,
          left: pair.blockedAt,
          right: 42,
        },
      ]);
    }
  });

  for (const [name, facts] of [
    ['missing', undefined],
    ['malformed', {}],
    ['null fact', [null]],
    ['duplicate', [fact, fact]],
    ['unknown owner', [{ ...fact, workItemId: 'absent' }]],
    ['parent owner', [{ ...fact, workItemId: 'w1' }]],
    ['unknown step', [{ ...fact, stepId: 'absent' }]],
    ['fractional time', [{ ...fact, blockedAt: 1.5 }]],
    ['unsafe time', [{ ...fact, blockedAt: Number.MAX_SAFE_INTEGER + 1 }]],
    ['missing time', [{ workItemId: 'w2', stepId: 's1' }]],
  ] as const) {
    it(`refuses ${name} current facts on capture`, () => {
      const body = { ...planFixtureRows, stepBlockages: facts };
      expect(() => canonicalisePlanInput(body as never)).toThrow('step blockage');
    });
    it(`refuses ${name} current facts on stored read`, () => {
      const body = { ...planFixtureRows, stepBlockages: facts, schemaVersion: 7 };
      expect(() => normalisePlanInputForward(body, 7)).toThrow('step blockage');
    });
  }
});

for (const [name, change] of [
  ['owner list', { workItems: null }],
  ['step list', { steps: null }],
  ['owner row', { workItems: [null] }],
  ['step row', { steps: [null] }],
] as const) {
  it(`refuses malformed ${name} while checking stored direct facts`, () => {
    expect(() =>
      normalisePlanInputForward(
        { ...planFixtureRows, schemaVersion: 7, stepBlockages: [fact], ...change },
        7,
      ),
    ).toThrow('step blockage');
  });
}
