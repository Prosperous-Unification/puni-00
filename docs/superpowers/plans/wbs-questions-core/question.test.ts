import { describe, expect, it } from 'bun:test';

import {
  DEFAULT_QUESTION_POLICY,
  HARD_GATES,
  parseQuestionPolicy,
  parseWrongFacts,
  QuestionPolicyError,
  type QuestionPolicyRefusal,
} from './question';

const where = 'question_policy project/p1';

describe('question policy parser', () => {
  it('round-trips the deployment default', () => {
    expect(parseQuestionPolicy(DEFAULT_QUESTION_POLICY, where)).toEqual(DEFAULT_QUESTION_POLICY);
  });

  it('hard gates cannot be written', () => {
    for (const gate of HARD_GATES) {
      const profiles = {
        ...DEFAULT_QUESTION_POLICY.profiles,
        planning: { blocks: [{ fact: gate, value: true }], notifies: [] },
      };
      let caught: unknown;
      try {
        parseQuestionPolicy({ ...DEFAULT_QUESTION_POLICY, profiles }, where);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(QuestionPolicyError);
      expect((caught as QuestionPolicyError).reason).toBe('hard_gate_not_writable');
      expect((caught as QuestionPolicyError).message).toContain(where);
    }
  });

  it('refuses a hard gate under notifies too', () => {
    const profiles = {
      ...DEFAULT_QUESTION_POLICY.profiles,
      implementation: { blocks: [], notifies: [{ fact: 'spends', value: true }] },
    };
    expect(() => parseQuestionPolicy({ ...DEFAULT_QUESTION_POLICY, profiles }, where)).toThrow(
      'hard_gate_not_writable',
    );
  });

  it.each([
    [
      'an unknown fact',
      {
        profiles: {
          ...DEFAULT_QUESTION_POLICY.profiles,
          planning: { blocks: [{ fact: 'cheap', value: true }], notifies: [] },
        },
      },
      'unknown_fact',
    ],
    [
      'a missing profile',
      { profiles: { planning: DEFAULT_QUESTION_POLICY.profiles.planning } },
      'missing_profile',
    ],
    [
      'an unknown phase',
      { profiles: { ...DEFAULT_QUESTION_POLICY.profiles, review: { blocks: [], notifies: [] } } },
      'unknown_phase',
    ],
    ['a digest hour of 24', { digestHour: 24 }, 'digest_hour_out_of_range'],
    ['a zero unanswered age', { unansweredMinutes: 0 }, 'age_not_positive'],
    ['a negative unnoticed age', { unnoticedMinutes: -1 }, 'age_not_positive'],
    ['an unknown mode', { mode: 'loose' }, 'malformed'],
    [
      'a duplicate topic',
      {
        topics: [
          { name: 'product', push: { planning: true, implementation: false } },
          { name: 'product', push: { planning: false, implementation: false } },
        ],
      },
      'duplicate_topic',
    ],
    [
      'a topic without a push flag',
      { topics: [{ name: 'product', push: { planning: true } }] },
      'malformed',
    ],
  ] satisfies [string, Record<string, unknown>, QuestionPolicyRefusal][])(
    'refuses %s',
    (_, patch, reason) => {
      let caught: unknown;
      try {
        parseQuestionPolicy({ ...DEFAULT_QUESTION_POLICY, ...patch }, where);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(QuestionPolicyError);
      expect((caught as QuestionPolicyError).reason).toBe(reason);
    },
  );

  it('refuses text that is not a policy, naming the row', () => {
    expect(() => parseQuestionPolicy('not a profile', where)).toThrow(where);
    expect(() => parseQuestionPolicy(null, where)).toThrow(where);
  });
});

describe('wrong facts parser', () => {
  it('reads an empty list and a list of facts', () => {
    expect(parseWrongFacts([], 'question q1')).toEqual([]);
    expect(parseWrongFacts(['outward', 'spends'], 'question q1')).toEqual(['outward', 'spends']);
  });

  it('throws on a fact outside the six, naming the row', () => {
    expect(() => parseWrongFacts(['cheap'], 'question q1')).toThrow('question q1');
    expect(() => parseWrongFacts('outward', 'question q1')).toThrow('question q1');
  });
});
