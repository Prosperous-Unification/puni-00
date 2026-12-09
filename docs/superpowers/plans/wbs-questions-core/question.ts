import type { Basis } from './question-basis';

/** The six declared risk facts of a question, in the order the glossary lists them. */
export const RISK_FACTS = [
  'reversible',
  'outward',
  'spends',
  'touchesProduction',
  'destructive',
  'changesAccess',
] as const;
export type RiskFact = (typeof RISK_FACTS)[number];
/** Every fact declared, none defaulted (design D2: `risk_fact_missing`). */
export type RiskFacts = Readonly<Record<RiskFact, boolean>>;

/**
 * The facts that block in every mode and profile and that no policy may name
 * (design D1, D3). Frozen: a deployment changes it only by a release, and a
 * stored basis carries the set that was in force (D10).
 */
export const HARD_GATES: readonly RiskFact[] = Object.freeze([
  'spends',
  'touchesProduction',
  'destructive',
  'changesAccess',
]);

export const QUESTION_KINDS = ['decision', 'blocker'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export const BLOCKER_CAUSES = ['authorization', 'external', 'missing_input'] as const;
export type BlockerCause = (typeof BLOCKER_CAUSES)[number];
export const DISPOSITIONS = ['queued', 'notified', 'blocked'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
export const VERDICTS = ['accepted', 'overturned', 'resolved'] as const;
export type Verdict = (typeof VERDICTS)[number];
export const STEP_PHASES = ['planning', 'implementation'] as const;
export type StepPhase = (typeof STEP_PHASES)[number];
export const POLICY_MODES = ['by_step', 'offline'] as const;
export type PolicyMode = (typeof POLICY_MODES)[number];
export const SUBMITTER_KINDS = ['user', 'machine', 'consent'] as const;
export type SubmitterKind = (typeof SUBMITTER_KINDS)[number];

const oneOf =
  <T extends string>(words: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === 'string' && (words as readonly string[]).includes(value);
export const isRiskFact = oneOf(RISK_FACTS);
export const isStepPhase = oneOf(STEP_PHASES);
export const isDisposition = oneOf(DISPOSITIONS);
export const isVerdict = oneOf(VERDICTS);
export const isSubmitterKind = oneOf(SUBMITTER_KINDS);
export const isQuestionKind = oneOf(QUESTION_KINDS);
export const isBlockerCause = oneOf(BLOCKER_CAUSES);
const isPolicyMode = oneOf(POLICY_MODES);

/** One line of a phase profile: the fact and the value that matches. */
export interface FactCondition {
  readonly fact: RiskFact;
  readonly value: boolean;
}

/** What one phase blocks on and what it notifies about (design D3). */
export interface PhaseProfile {
  readonly blocks: readonly FactCondition[];
  readonly notifies: readonly FactCondition[];
}

/** A named topic and the phases in which naming it pushes a notice. */
export interface QuestionTopic {
  readonly name: string;
  readonly push: Readonly<Record<StepPhase, boolean>>;
}

/** A question policy as written by a project or organization, or the deployment default. */
export interface QuestionPolicy {
  readonly mode: PolicyMode;
  readonly profiles: Readonly<Record<StepPhase, PhaseProfile>>;
  readonly topics: readonly QuestionTopic[];
  readonly unansweredMinutes: number;
  readonly unnoticedMinutes: number;
  readonly digestOn: boolean;
  readonly digestHour: number;
}

/** The deployment default (design D3): planning blocks what implementation only notifies. */
export const DEFAULT_QUESTION_POLICY: QuestionPolicy = Object.freeze<QuestionPolicy>({
  mode: 'by_step',
  profiles: {
    planning: {
      blocks: [
        { fact: 'outward', value: true },
        { fact: 'reversible', value: false },
      ],
      notifies: [],
    },
    implementation: {
      blocks: [],
      notifies: [
        { fact: 'outward', value: true },
        { fact: 'reversible', value: false },
      ],
    },
  },
  topics: [],
  unansweredMinutes: 240,
  unnoticedMinutes: 7 * 24 * 60,
  digestOn: true,
  digestHour: 8,
});

export type QuestionPolicyRefusal =
  | 'malformed'
  | 'unknown_fact'
  | 'unknown_phase'
  | 'missing_profile'
  | 'hard_gate_not_writable'
  | 'duplicate_topic'
  | 'digest_hour_out_of_range'
  | 'age_not_positive';

/**
 * Why a value is not a question policy. `reason` is the word a route answers
 * (section 4) and `where` names the row or request so a stored-row failure
 * reads as malformed trusted state (design D11).
 */
export class QuestionPolicyError extends Error {
  constructor(
    readonly reason: QuestionPolicyRefusal,
    readonly where: string,
    detail: string,
  ) {
    super(`${where}: ${reason}: ${detail}`);
    this.name = 'QuestionPolicyError';
  }
}

function asRecord(value: unknown, where: string, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new QuestionPolicyError('malformed', where, `${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function parseCondition(value: unknown, where: string, list: string): FactCondition {
  const condition = asRecord(value, where, `a condition under ${list}`);
  const { fact, value: match } = condition;
  if (!isRiskFact(fact)) {
    throw new QuestionPolicyError('unknown_fact', where, `${String(fact)} under ${list}`);
  }
  if (HARD_GATES.includes(fact)) {
    throw new QuestionPolicyError('hard_gate_not_writable', where, `${fact} under ${list}`);
  }
  if (typeof match !== 'boolean') {
    throw new QuestionPolicyError('malformed', where, `${fact} under ${list} has no boolean value`);
  }
  return { fact, value: match };
}

function parseConditions(value: unknown, where: string, list: string): readonly FactCondition[] {
  if (!Array.isArray(value)) {
    throw new QuestionPolicyError('malformed', where, `${list} is not a list`);
  }
  return value.map((condition) => parseCondition(condition, where, list));
}

function parseProfiles(value: unknown, where: string): Readonly<Record<StepPhase, PhaseProfile>> {
  const profiles = asRecord(value, where, 'profiles');
  for (const phase of Object.keys(profiles)) {
    if (!isStepPhase(phase)) throw new QuestionPolicyError('unknown_phase', where, phase);
  }
  const parsed = {} as Record<StepPhase, PhaseProfile>;
  for (const phase of STEP_PHASES) {
    const profile = profiles[phase];
    if (profile === undefined) throw new QuestionPolicyError('missing_profile', where, phase);
    const { blocks, notifies } = asRecord(profile, where, `the ${phase} profile`);
    parsed[phase] = {
      blocks: parseConditions(blocks, where, `${phase}.blocks`),
      notifies: parseConditions(notifies, where, `${phase}.notifies`),
    };
  }
  return parsed;
}

function parseTopics(value: unknown, where: string): readonly QuestionTopic[] {
  if (!Array.isArray(value))
    throw new QuestionPolicyError('malformed', where, 'topics is not a list');
  const names = new Set<string>();
  return value.map((entry) => {
    const topic = asRecord(entry, where, 'a topic');
    if (typeof topic['name'] !== 'string' || topic['name'].length === 0) {
      throw new QuestionPolicyError('malformed', where, 'a topic has no name');
    }
    const name = topic['name'];
    if (names.has(name)) throw new QuestionPolicyError('duplicate_topic', where, name);
    names.add(name);
    const push = asRecord(topic['push'], where, `the push flags of ${name}`);
    const flags = {} as Record<StepPhase, boolean>;
    for (const phase of STEP_PHASES) {
      const flag = push[phase];
      if (typeof flag !== 'boolean') {
        throw new QuestionPolicyError('malformed', where, `${name} has no ${phase} push flag`);
      }
      flags[phase] = flag;
    }
    return { name, push: flags };
  });
}

function parseAge(value: unknown, where: string, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new QuestionPolicyError('malformed', where, `${what} is not an integer`);
  }
  if (value <= 0) throw new QuestionPolicyError('age_not_positive', where, what);
  return value;
}

/**
 * Reads a policy off a request body or a stored row (design D3, D11).
 *
 * @throws {QuestionPolicyError} naming `where` and the refusal: a hard gate
 * under either list, an unknown fact or phase, a missing profile, a duplicate
 * topic, a digest hour outside 0 to 23, a non-positive age, or any other shape.
 */
export function parseQuestionPolicy(raw: unknown, where: string): QuestionPolicy {
  const policy = asRecord(raw, where, 'the policy');
  const mode = policy['mode'];
  if (!isPolicyMode(mode)) throw new QuestionPolicyError('malformed', where, 'mode');
  const digestOn = policy['digestOn'];
  if (typeof digestOn !== 'boolean') throw new QuestionPolicyError('malformed', where, 'digestOn');
  const digestHour = policy['digestHour'];
  if (typeof digestHour !== 'number' || !Number.isSafeInteger(digestHour)) {
    throw new QuestionPolicyError('malformed', where, 'digestHour');
  }
  if (digestHour < 0 || digestHour > 23) {
    throw new QuestionPolicyError('digest_hour_out_of_range', where, String(digestHour));
  }
  return {
    mode,
    profiles: parseProfiles(policy['profiles'], where),
    topics: parseTopics(policy['topics'], where),
    unansweredMinutes: parseAge(policy['unansweredMinutes'], where, 'unansweredMinutes'),
    unnoticedMinutes: parseAge(policy['unnoticedMinutes'], where, 'unnoticedMinutes'),
    digestOn,
    digestHour,
  };
}

/**
 * Reads the `wrong_facts` column (design D11).
 *
 * @throws naming `where` when the value is not a list of risk facts.
 */
export function parseWrongFacts(raw: unknown, where: string): readonly RiskFact[] {
  if (!Array.isArray(raw) || !raw.every(isRiskFact)) {
    throw new Error(`${where}: wrong_facts is not a list of risk facts`);
  }
  return raw;
}

/** A reviewer's verdict on a question, with what it found wrong (design D1). */
export interface QuestionReview {
  readonly verdict: Verdict;
  readonly answer: string | null;
  readonly reviewedByUserId: string;
  readonly reviewedAt: number;
  readonly wrongFacts: readonly RiskFact[];
  /** A plain id: whether the work item still exists is derived on read. */
  readonly followUpWorkItemId: string | null;
}

/** One stored question: the satellite fact beside a step node and its attempt (ADR 0062). */
export interface Question {
  readonly id: string;
  readonly workItemId: string;
  readonly stepId: string;
  readonly attemptNumber: number;
  readonly projectId: string;
  readonly submittedByKind: SubmitterKind;
  readonly submittedById: string;
  readonly executorPersonId: string;
  readonly kind: QuestionKind;
  readonly cause: BlockerCause | null;
  readonly text: string;
  readonly proposedAnswer: string;
  readonly facts: RiskFacts;
  readonly topics: readonly string[];
  readonly disposition: Disposition;
  /** The snapshot the disposition replays from; typed in `question-basis.ts`. */
  readonly basis: Basis;
  readonly submittedAt: number;
  readonly blockedAt: number | null;
  readonly review: QuestionReview | null;
}
