import type { NodeReading } from '@wbs/domain';
import { describe, expect, it } from 'bun:test';

import {
  compareQuestionPriority,
  downstreamReach,
  foldQuestionCounts,
  type QuestionCountInput,
  submitterKey,
} from './question-priority';

const graph = (edges: Record<string, readonly string[]>) => (node: string) => edges[node] ?? [];
const readings = (map: Record<string, NodeReading>) => (node: string) => map[node];
const waiting = (...nodes: string[]): Record<string, NodeReading> =>
  Object.fromEntries(nodes.map((node) => [node, 'waiting']));

describe('downstream reach', () => {
  it('a diamond counts each node once', () => {
    const successors = graph({ a: ['b', 'c'], b: ['d'], c: ['d'] });
    expect(downstreamReach('a', successors, readings(waiting('a', 'b', 'c', 'd')))).toBe(3);
  });

  it('done successors do not count', () => {
    const successors = graph({ a: ['b', 'c'] });
    expect(downstreamReach('a', successors, readings({ ...waiting('a', 'b'), c: 'done' }))).toBe(1);
  });

  it('skipped nodes do not count but are traversed', () => {
    const successors = graph({ a: ['b'], b: ['c'] });
    expect(downstreamReach('a', successors, readings({ ...waiting('a', 'c'), b: 'skipped' }))).toBe(
      1,
    );
  });

  it('a cycle back to the start neither loops nor counts the start', () => {
    const successors = graph({ a: ['b'], b: ['a'] });
    expect(downstreamReach('a', successors, readings(waiting('a', 'b')))).toBe(1);
  });

  it('a node with no reading throws rather than counting', () => {
    expect(() => downstreamReach('a', graph({ a: ['b'] }), readings(waiting('a')))).toThrow('b');
  });
});

describe('question priority', () => {
  const at = (leafPriority: number | null, reach: number, submittedAt: number) => ({
    leafPriority,
    reach,
    submittedAt,
  });

  it('the bigger reach sorts first among equals', () => {
    const sorted = [at(1, 0, 10), at(1, 3, 20)].sort(compareQuestionPriority);
    expect(sorted.map((entry) => entry.reach)).toEqual([3, 0]);
  });

  it('a lower leaf priority sorts first and an absent one last', () => {
    const sorted = [at(null, 9, 1), at(2, 0, 1), at(1, 0, 1)].sort(compareQuestionPriority);
    expect(sorted.map((entry) => entry.leafPriority)).toEqual([1, 2, null]);
  });

  it('the earlier submission sorts first when priority and reach tie', () => {
    const sorted = [at(1, 2, 30), at(1, 2, 10)].sort(compareQuestionPriority);
    expect(sorted.map((entry) => entry.submittedAt)).toEqual([10, 30]);
  });
});

describe('question counts', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 100 * DAY;
  const question = (patch: Partial<QuestionCountInput>): QuestionCountInput => ({
    submittedByKind: 'machine',
    submittedById: 'cred-1',
    disposition: 'queued',
    verdict: null,
    submittedAt: now - DAY,
    reviewedAt: null,
    wrongFactCount: 0,
    ...patch,
  });

  it('unnoticed counts age, not verdict, and not blocked', () => {
    const counts = foldQuestionCounts(
      [
        question({ submittedAt: now - 8 * DAY }),
        question({ submittedAt: now - 7 * DAY }),
        question({ submittedAt: now - 2 * DAY }),
        question({ submittedAt: now - 30 * DAY, verdict: 'accepted', reviewedAt: now - DAY }),
        question({ submittedAt: now - 10 * DAY, disposition: 'blocked' }),
      ],
      now,
      7 * 24 * 60,
    );
    expect(counts.overall.unnoticed).toBe(1);
  });

  it('rates are absent before any verdict', () => {
    const counts = foldQuestionCounts([question({}), question({})], now, 7 * 24 * 60);
    expect(counts.overall.overturnRate).toBeNull();
    expect(counts.overall.wrongFactRate).toBeNull();
  });

  it('rates divide verdicts, resolved counting for wrong facts only', () => {
    const counts = foldQuestionCounts(
      [
        question({ verdict: 'accepted', reviewedAt: now, wrongFactCount: 1 }),
        question({ verdict: 'overturned', reviewedAt: now }),
        question({ disposition: 'blocked', verdict: 'resolved', reviewedAt: now }),
      ],
      now,
      7 * 24 * 60,
    );
    expect(counts.overall.overturnRate).toBe(0.5);
    expect(counts.overall.wrongFactRate).toBeCloseTo(1 / 3);
  });

  it('blocked time sums resolve-or-now minus submit, in minutes', () => {
    const counts = foldQuestionCounts(
      [
        question({ disposition: 'blocked', submittedAt: now - 2 * DAY }),
        question({
          disposition: 'blocked',
          submittedAt: now - 4 * DAY,
          verdict: 'resolved',
          reviewedAt: now - 3 * DAY,
        }),
      ],
      now,
      7 * 24 * 60,
    );
    expect(counts.overall.blockedMinutes).toBe(3 * 24 * 60);
  });

  it('folds per submitter under one key', () => {
    const counts = foldQuestionCounts(
      [
        question({ submittedById: 'cred-1', submittedAt: now - 8 * DAY }),
        question({ submittedByKind: 'user', submittedById: 'u1', submittedAt: now - 8 * DAY }),
        question({ submittedById: 'cred-1' }),
      ],
      now,
      7 * 24 * 60,
    );
    expect(counts.overall.unnoticed).toBe(2);
    expect(counts.bySubmitter.get(submitterKey('machine', 'cred-1'))?.unnoticed).toBe(1);
    expect(counts.bySubmitter.get(submitterKey('user', 'u1'))?.unnoticed).toBe(1);
    expect(counts.bySubmitter.size).toBe(2);
  });
});
