import { describe, expect, it } from 'bun:test';

import {
  type AddressSpace,
  describeAddressSpace,
  formatStepReference,
  parseStepReference,
  readAddressSteps,
  resolveStepReference,
} from './step-reference';

const space: AddressSpace = {
  workItems: [
    { id: 'w-010', number: '010', isLeaf: true },
    { id: 'w-020', number: '020', isLeaf: false },
    { id: 'w-020-2', number: '020.2', isLeaf: true },
  ],
  steps: [
    { id: 's-qa', code: 'qa', position: 20 },
    { id: 's-dev', code: 'dev', position: 10 },
    { id: 's-review', code: 'review', position: 30 },
    { id: 's-old', code: null, position: 40 },
  ],
};

const currentSpace = {
  ...space,
  leafSteps: new Map([
    [
      'w-010',
      [
        { id: 's-qa', code: 'qa' },
        { id: 's-dev', code: 'dev' },
      ],
    ],
    ['w-020-2', []],
  ]),
};

it('current domain references resolve only the addressed leaf inventory', () => {
  expect(resolveStepReference('010.qa', currentSpace)).toEqual({
    ok: true,
    ref: { workItemId: 'w-010', stepId: 's-qa' },
    reference: '010.s1-qa',
  });
  expect(resolveStepReference('020.2.dev', currentSpace)).toEqual({
    ok: false,
    reason: 'unknown_code',
  });
  expect(resolveStepReference('010.s2-qa', currentSpace)).toEqual({
    ok: false,
    reason: 'alias_mismatch',
  });
});

it('current address reader throws for an absent required leaf inventory', () => {
  expect(() => readAddressSteps({ ...currentSpace, leafSteps: new Map() }, 'w-010')).toThrow(
    'address leaf steps are absent',
  );
});

it('current description retains leaf order independently of row or map insertion order', () => {
  const reversed = {
    ...currentSpace,
    workItems: [...currentSpace.workItems].reverse(),
    leafSteps: new Map([...currentSpace.leafSteps].reverse()),
  };
  expect(describeAddressSpace('p', reversed)).toBe(describeAddressSpace('p', currentSpace));
  expect(describeAddressSpace('p', currentSpace)).toBe(
    '["ar2","p",[["w-010","010","leaf"],["w-020","020","parent"],["w-020-2","020.2","leaf"]],[["w-010",[["s-qa","qa"],["s-dev","dev"]]],["w-020-2",[]]]]',
  );
});

it('uniform legacy description keeps its exact ar1 representation', () => {
  expect(describeAddressSpace('p', space)).toBe(
    '["ar1","p",[["w-010","010","leaf"],["w-020","020","parent"],["w-020-2","020.2","leaf"]],[["s-dev","dev",10],["s-qa","qa",20],["s-review","review",30],["s-old",null,40]]]',
  );
});

function resolve(reference: string) {
  return resolveStepReference(reference, space);
}

describe('formatStepReference', () => {
  it('spells the step ordinal before its immutable code', () => {
    expect(formatStepReference('020.2', 'review', 3, 4)).toBe('020.2.s3-review');
  });
});

describe('parseStepReference', () => {
  it('splits at the last dot, because a code holds none', () => {
    expect(parseStepReference('020.2.review')).toEqual({
      number: '020.2',
      ordinal: null,
      code: 'review',
    });
  });

  it('reads the ordinal alias', () => {
    expect(parseStepReference('010.s1-dev')).toEqual({ number: '010', ordinal: 1, code: 'dev' });
  });

  it('refuses what is not a reference', () => {
    for (const bad of [
      '010',
      '.dev',
      '010.',
      '010.Dev',
      '010.2dev',
      '010.s0-dev',
      '010.s1',
      '010.s1-',
      'garbage.dev',
      '010..dev',
      `010.${'a'.repeat(33)}`,
      `010.s${'9'.repeat(20)}-dev`,
    ]) {
      expect(parseStepReference(bad)).toBeNull();
    }
  });
});

describe('resolveStepReference', () => {
  it('resolves a legacy code-only reference to its step node', () => {
    expect(resolve('010.dev')).toEqual({
      ok: true,
      ref: { workItemId: 'w-010', stepId: 's-dev' },
      reference: '010.s1-dev',
    });
  });

  it('resolves a nested number', () => {
    expect(resolve('020.2.review')).toEqual({
      ok: true,
      ref: { workItemId: 'w-020-2', stepId: 's-review' },
      reference: '020.2.s3-review',
    });
  });

  it('accepts an ordinal reference when position and code agree, and answers canonical spelling', () => {
    expect(resolve('010.s2-qa')).toEqual({
      ok: true,
      ref: { workItemId: 'w-010', stepId: 's-qa' },
      reference: '010.s2-qa',
    });
  });

  it('keeps canonical references sortable when step ten widens the ordinal', () => {
    const steps = Array.from({ length: 10 }, (_, index) => ({
      id: `step-${String(index)}`,
      code: `code-${String(index)}`,
      position: index,
    }));
    const project = { workItems: space.workItems, steps };
    const references = steps.map(({ id, code }, index) => {
      const resolved = resolveStepReference('010.' + code, project);
      if (!resolved.ok) throw new Error(resolved.reason);
      expect(resolved.ref).toEqual({ workItemId: 'w-010', stepId: id });
      for (const ordinal of [String(index + 1), String(index + 1).padStart(2, '0')]) {
        expect(resolveStepReference(`010.s${ordinal}-${code}`, project)).toEqual(resolved);
      }
      return resolved.reference;
    });
    expect(references[0]).toBe('010.s01-code-0');
    expect(references[9]).toBe('010.s10-code-9');
    expect(references.toSorted()).toEqual(references);
  });

  it('refuses an alias whose position names another step', () => {
    expect(resolve('010.s2-dev')).toEqual({ ok: false, reason: 'alias_mismatch' });
    expect(resolve('010.s9-dev')).toEqual({ ok: false, reason: 'alias_mismatch' });
  });

  it('refuses an unknown number, an unknown code and a parent', () => {
    expect(resolve('030.dev')).toEqual({ ok: false, reason: 'unknown_work_item' });
    expect(resolve('010.design')).toEqual({ ok: false, reason: 'unknown_code' });
    expect(resolve('020.dev')).toEqual({ ok: false, reason: 'parent' });
  });

  it('refuses a malformed reference', () => {
    expect(resolve('010')).toEqual({ ok: false, reason: 'malformed' });
  });
});

describe('describeAddressSpace', () => {
  it('is the same for the same addresses, whatever order they are listed in', () => {
    const reversed: AddressSpace = {
      workItems: [...space.workItems].reverse(),
      steps: [...space.steps].reverse(),
    };
    expect(describeAddressSpace('p', reversed)).toBe(describeAddressSpace('p', space));
  });

  it('changes when a number, a leafhood, a code or a step position changes', () => {
    const base = describeAddressSpace('p', space);
    const renumbered = {
      ...space,
      workItems: space.workItems.map((each) =>
        each.id === 'w-010' ? { ...each, number: '030' } : each,
      ),
    };
    const handedDown = {
      ...space,
      workItems: space.workItems.map((each) =>
        each.id === 'w-010' ? { ...each, isLeaf: false } : each,
      ),
    };
    const coded = {
      ...space,
      steps: space.steps.map((each) => (each.id === 's-old' ? { ...each, code: 'old' } : each)),
    };
    const reordered = {
      ...space,
      steps: space.steps.map((each) => (each.id === 's-dev' ? { ...each, position: 25 } : each)),
    };
    for (const changed of [renumbered, handedDown, coded, reordered]) {
      expect(describeAddressSpace('p', changed)).not.toBe(base);
    }
  });

  it('describes two work items holding one number without refusing the read', () => {
    const clash = {
      ...space,
      workItems: [...space.workItems, { id: 'w-dup', number: '010', isLeaf: true }],
    };
    expect(describeAddressSpace('p', clash)).not.toBe(describeAddressSpace('p', space));
  });
});

describe('resolveStepReference over a shared number', () => {
  it('refuses a number two work items hold', () => {
    const clash = {
      ...space,
      workItems: [...space.workItems, { id: 'w-dup', number: '010', isLeaf: true }],
    };
    expect(resolveStepReference('010.dev', clash)).toEqual({
      ok: false,
      reason: 'ambiguous_work_item',
    });
  });
});
