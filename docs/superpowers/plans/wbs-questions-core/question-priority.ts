import type { NodeReading } from '@wbs/domain';

import type { Disposition, SubmitterKind, Verdict } from './question';

const MINUTE = 60_000;

/**
 * How many distinct nodes `start` reaches over `successorsOf`, transitively,
 * whose reading is neither `done` nor `skipped` (design D5). Diamonds count
 * once; the start never counts itself; done and skipped nodes are traversed
 * but not counted.
 *
 * @throws when a reached node has no reading: a graph and a fold that
 * disagree are malformed trusted state, not a zero.
 */
export function downstreamReach(
  start: string,
  successorsOf: (node: string) => Iterable<string>,
  readingOf: (node: string) => NodeReading | undefined,
): number {
  const seen = new Set<string>([start]);
  const queue = [start];
  let reach = 0;
  for (const node of queue) {
    for (const next of successorsOf(node)) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
      const reading = readingOf(next);
      if (reading === undefined) throw new Error(`step node ${next} has no reading`);
      if (reading !== 'done' && reading !== 'skipped') reach += 1;
    }
  }
  return reach;
}

/** The tuple the review queue sorts by (design D5); nothing of it is stored. */
export interface QuestionPriority {
  /** The leaf's priority; `null` is absent and sorts last. */
  readonly leafPriority: number | null;
  readonly reach: number;
  readonly submittedAt: number;
}

/** Leaf priority ascending with absent last, reach descending, then submitted ascending. */
export function compareQuestionPriority(a: QuestionPriority, b: QuestionPriority): number {
  if (a.leafPriority !== b.leafPriority) {
    if (a.leafPriority === null) return 1;
    if (b.leafPriority === null) return -1;
    return a.leafPriority - b.leafPriority;
  }
  if (a.reach !== b.reach) return b.reach - a.reach;
  return a.submittedAt - b.submittedAt;
}

/** What the counts fold reads of each question. */
export interface QuestionCountInput {
  readonly submittedByKind: SubmitterKind;
  readonly submittedById: string;
  readonly disposition: Disposition;
  readonly verdict: Verdict | null;
  readonly submittedAt: number;
  readonly reviewedAt: number | null;
  readonly wrongFactCount: number;
}

/** The four figures of design D5; a rate is `null` when nothing divides it. */
export interface QuestionCounts {
  readonly unnoticed: number;
  readonly overturnRate: number | null;
  readonly wrongFactRate: number | null;
  readonly blockedMinutes: number;
}

export interface QuestionCountsReading {
  readonly overall: QuestionCounts;
  readonly bySubmitter: ReadonlyMap<string, QuestionCounts>;
}

/** The key `bySubmitter` uses for one credential or account. */
export function submitterKey(kind: SubmitterKind, id: string): string {
  return `${kind}:${id}`;
}

interface Tally {
  unnoticed: number;
  accepted: number;
  overturned: number;
  resolved: number;
  withWrongFacts: number;
  blockedMinutes: number;
}

const tally = (): Tally => ({
  unnoticed: 0,
  accepted: 0,
  overturned: 0,
  resolved: 0,
  withWrongFacts: 0,
  blockedMinutes: 0,
});

function countsOf(t: Tally): QuestionCounts {
  const judged = t.accepted + t.overturned;
  const all = judged + t.resolved;
  return {
    unnoticed: t.unnoticed,
    overturnRate: judged === 0 ? null : t.overturned / judged,
    wrongFactRate: all === 0 ? null : t.withWrongFacts / all,
    blockedMinutes: t.blockedMinutes,
  };
}

/**
 * Folds the readable questions of a project into the counts (design D5):
 * unnoticed is `queued` or `notified`, unreviewed and older than
 * `unnoticedMinutes`; blocked questions are excluded from it and contribute
 * their open time instead.
 */
export function foldQuestionCounts(
  questions: readonly QuestionCountInput[],
  now: number,
  unnoticedMinutes: number,
): QuestionCountsReading {
  const overall = tally();
  const perSubmitter = new Map<string, Tally>();
  for (const question of questions) {
    const key = submitterKey(question.submittedByKind, question.submittedById);
    const own = perSubmitter.get(key) ?? tally();
    perSubmitter.set(key, own);
    for (const t of [overall, own]) {
      if (question.disposition === 'blocked') {
        t.blockedMinutes += ((question.reviewedAt ?? now) - question.submittedAt) / MINUTE;
      } else if (
        question.verdict === null &&
        now - question.submittedAt > unnoticedMinutes * MINUTE
      ) {
        t.unnoticed += 1;
      }
      if (question.verdict !== null) {
        t[question.verdict] += 1;
        if (question.wrongFactCount > 0) t.withWrongFacts += 1;
      }
    }
  }
  return {
    overall: countsOf(overall),
    bySubmitter: new Map([...perSubmitter].map(([key, t]) => [key, countsOf(t)])),
  };
}
