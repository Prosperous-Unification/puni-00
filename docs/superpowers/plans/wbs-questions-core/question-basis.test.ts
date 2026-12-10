import { describe, expect, it } from 'bun:test';

import { DEFAULT_QUESTION_POLICY, HARD_GATES, type QuestionPolicy } from './question';
import { type Basis, basisOf, disposeQuestion, factsNamed, parseBasis } from './question-basis';

const withTopic = (
  policy: QuestionPolicy,
  planning: boolean,
  implementation: boolean,
): QuestionPolicy => ({
  ...policy,
  topics: [{ name: 'product', push: { planning, implementation } }],
});
const offline = (policy: QuestionPolicy): QuestionPolicy => ({ ...policy, mode: 'offline' });
const project = { source: 'project', scopeId: 'p1', version: 3 } as const;

describe('disposition follows hard gates, then offline, then the phase profile, then topics', () => {
  it('a hard gate blocks before offline', () => {
    const basis = basisOf(offline(DEFAULT_QUESTION_POLICY), project, 'implementation');
    expect(disposeQuestion(basis, factsNamed({ destructive: true }), [])).toBe('blocked');
  });

  it('blocks each of the four default hard gates in both modes and phases', () => {
    for (const mode of ['offline', 'by_step'] as const) {
      for (const phase of ['planning', 'implementation'] as const) {
        const basis = basisOf({ ...DEFAULT_QUESTION_POLICY, mode }, project, phase);
        for (const gate of [
          'spends',
          'touchesProduction',
          'destructive',
          'changesAccess',
        ] as const) {
          expect(disposeQuestion(basis, factsNamed({ [gate]: true }), [])).toBe('blocked');
        }
      }
    }
  });

  it('offline queues before the profile', () => {
    const basis = basisOf(
      offline(withTopic(DEFAULT_QUESTION_POLICY, true, true)),
      project,
      'planning',
    );
    expect(disposeQuestion(basis, factsNamed({ outward: true }), ['product'])).toBe('queued');
  });

  it('a blocking condition wins over a pushed topic', () => {
    const basis = basisOf(withTopic(DEFAULT_QUESTION_POLICY, true, false), project, 'planning');
    expect(disposeQuestion(basis, factsNamed({ outward: true }), ['product'])).toBe('blocked');
  });

  it('matches the configured value and gives a block priority over a matching notification', () => {
    const planning = {
      blocks: [{ fact: 'outward' as const, value: false }],
      notifies: [{ fact: 'reversible' as const, value: true }],
    };
    const policy = {
      ...DEFAULT_QUESTION_POLICY,
      profiles: { ...DEFAULT_QUESTION_POLICY.profiles, planning },
    };
    const basis = basisOf(policy, project, 'planning');
    expect(disposeQuestion(basis, factsNamed({}), [])).toBe('blocked');
    expect(disposeQuestion(basis, factsNamed({ outward: true }), [])).toBe('notified');
    expect(disposeQuestion(basis, factsNamed({ outward: true, reversible: false }), [])).toBe(
      'queued',
    );
  });

  it('a notifying condition wins over queued', () => {
    const basis = basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation');
    expect(disposeQuestion(basis, factsNamed({ reversible: false }), [])).toBe('notified');
  });

  it('a pushed topic notifies with no condition matched', () => {
    const basis = basisOf(
      withTopic(DEFAULT_QUESTION_POLICY, false, true),
      project,
      'implementation',
    );
    expect(disposeQuestion(basis, factsNamed({ reversible: true }), ['product'])).toBe('notified');
  });

  it('planning blocks what implementation only notifies', () => {
    const facts = factsNamed({ outward: true });
    expect(disposeQuestion(basisOf(DEFAULT_QUESTION_POLICY, project, 'planning'), facts, [])).toBe(
      'blocked',
    );
    expect(
      disposeQuestion(basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation'), facts, []),
    ).toBe('notified');
  });

  it('a topic the policy does not push changes nothing', () => {
    const basis = basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation');
    expect(disposeQuestion(basis, factsNamed({}), ['product'])).toBe('queued');
  });

  it('a topic never blocks', () => {
    const basis = basisOf(withTopic(DEFAULT_QUESTION_POLICY, true, true), project, 'planning');
    expect(disposeQuestion(basis, factsNamed({}), ['product'])).toBe('notified');
  });
});

describe('the basis replays by itself', () => {
  it('a hard-gate change leaves the basis replayable', () => {
    const stored = basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation');
    const facts = factsNamed({ spends: true });
    expect(disposeQuestion(stored, facts, [])).toBe('blocked');
    const withoutSpends = HARD_GATES.filter((gate) => gate !== 'spends');
    const later = basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation', withoutSpends);
    expect(disposeQuestion(later, facts, [])).toBe('queued');
    expect(disposeQuestion(stored, facts, [])).toBe('blocked');
  });

  it('keeps the submitted profile when the source policy is edited in place', () => {
    const condition = { fact: 'outward' as const, value: true };
    const profile = {
      blocks: [condition],
      notifies: [{ fact: 'reversible' as const, value: false }],
    };
    const policy = {
      ...DEFAULT_QUESTION_POLICY,
      profiles: { planning: profile, implementation: profile },
    };
    const stored = basisOf(policy, project, 'planning');
    condition.value = false;
    profile.notifies.splice(0);
    expect(disposeQuestion(stored, factsNamed({ outward: true }), [])).toBe('blocked');
    expect(disposeQuestion(stored, factsNamed({ reversible: false }), [])).toBe('notified');
  });

  it('keeps the decoded basis after the original row is reused', () => {
    const hardGates = ['spends'];
    const pushedTopics = ['product'];
    const raw = {
      ...basisOf(DEFAULT_QUESTION_POLICY, project, 'implementation'),
      hardGates,
      pushedTopics,
    };
    const stored = parseBasis(raw, 'question q1');
    hardGates.splice(0);
    pushedTopics.splice(0);
    expect(disposeQuestion(stored, factsNamed({ spends: true }), [])).toBe('blocked');
    expect(disposeQuestion(stored, factsNamed({}), ['product'])).toBe('notified');
  });

  it('records the source, version, phase, mode, profile and pushed topics', () => {
    const basis = basisOf(withTopic(DEFAULT_QUESTION_POLICY, true, false), project, 'planning');
    expect(basis).toEqual({
      source: 'project',
      scopeId: 'p1',
      policyVersion: 3,
      hardGates: [...HARD_GATES],
      phase: 'planning',
      mode: 'by_step',
      profile: DEFAULT_QUESTION_POLICY.profiles.planning,
      pushedTopics: ['product'],
    });
    expect(basisOf(DEFAULT_QUESTION_POLICY, { source: 'default' }, 'planning')).toMatchObject({
      source: 'default',
      scopeId: null,
      policyVersion: null,
    });
  });

  it('round-trips through the parser', () => {
    const basis = basisOf(
      withTopic(DEFAULT_QUESTION_POLICY, true, true),
      project,
      'implementation',
    );
    expect(parseBasis(JSON.parse(JSON.stringify(basis)), 'question q1')).toEqual(basis);
  });

  it('requires a complete row identity for stored policies and no row identity for the default', () => {
    const basis = basisOf(DEFAULT_QUESTION_POLICY, project, 'planning');
    for (const source of ['project', 'organization'] as const) {
      expect(parseBasis({ ...basis, source }, 'q1').source).toBe(source);
      for (const missing of [{ scopeId: null }, { policyVersion: null }]) {
        expect(() => parseBasis({ ...basis, source, ...missing }, 'q1')).toThrow('q1');
      }
    }
    // @ts-expect-error A default policy cannot carry a persisted row identity.
    const invalid: Basis = { ...basis, source: 'default', scopeId: 'p1', policyVersion: 3 };
    expect(() => parseBasis(invalid, 'q1')).toThrow('q1');
    const fallback = { ...basis, source: 'default', scopeId: null, policyVersion: null };
    expect(parseBasis(fallback, 'q1').source).toBe('default');
    for (const stray of [{ scopeId: 'p1' }, { policyVersion: 3 }]) {
      expect(() => parseBasis({ ...fallback, ...stray }, 'q1')).toThrow('q1');
    }
  });

  it('throws on a basis whose phase is unknown, naming the row', () => {
    const basis = basisOf(DEFAULT_QUESTION_POLICY, project, 'planning');
    expect(() => parseBasis({ ...basis, phase: 'review' }, 'question q1')).toThrow('question q1');
  });

  it('throws on a basis without a hard-gate list', () => {
    const { hardGates: _, ...rest } = basisOf(DEFAULT_QUESTION_POLICY, project, 'planning');
    expect(() => parseBasis(rest, 'question q1')).toThrow('hardGates');
  });
});
