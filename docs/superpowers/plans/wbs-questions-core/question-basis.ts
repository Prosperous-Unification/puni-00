import {
  type Disposition,
  type FactCondition,
  HARD_GATES,
  isRiskFact,
  isStepPhase,
  type PhaseProfile,
  POLICY_MODES,
  type PolicyMode,
  type QuestionPolicy,
  RISK_FACTS,
  type RiskFact,
  type RiskFacts,
  type StepPhase,
} from './question';

/** Where an effective policy came from (design D3). */
export type PolicySource = 'project' | 'organization' | 'default';

/** The row an effective policy was read from, or the default. */
export type PolicySourceRef =
  | { readonly source: 'default' }
  | {
      readonly source: 'project' | 'organization';
      readonly scopeId: string;
      readonly version: number;
    };

type CapturedPolicySource =
  | { readonly source: 'default'; readonly scopeId: null; readonly policyVersion: null }
  | {
      readonly source: 'project' | 'organization';
      readonly scopeId: string;
      readonly policyVersion: number;
    };

/** The inputs required to replay a disposition after the policy changes. */
export type Basis = CapturedPolicySource & {
  readonly hardGates: readonly RiskFact[];
  readonly phase: StepPhase;
  readonly mode: PolicyMode;
  readonly profile: PhaseProfile;
  readonly pushedTopics: readonly string[];
};

/** The basis of a question submitted on `phase` under `policy` read from `source`. */
export function basisOf(
  policy: QuestionPolicy,
  source: PolicySourceRef,
  phase: StepPhase,
  hardGates: readonly RiskFact[] = HARD_GATES,
): Basis {
  const profile = policy.profiles[phase];
  const origin: CapturedPolicySource =
    source.source === 'default'
      ? { source: 'default', scopeId: null, policyVersion: null }
      : { source: source.source, scopeId: source.scopeId, policyVersion: source.version };
  return {
    ...origin,
    hardGates: [...hardGates],
    phase,
    mode: policy.mode,
    profile: {
      blocks: profile.blocks.map(({ fact, value }) => ({ fact, value })),
      notifies: profile.notifies.map(({ fact, value }) => ({ fact, value })),
    },
    pushedTopics: policy.topics.filter((topic) => topic.push[phase]).map((topic) => topic.name),
  };
}

/**
 * The disposition of a question with `facts` naming `topics`, judged by its
 * basis alone: a hard gate blocks; else `offline` queues; else the profile's
 * `blocks`, then its `notifies`, then a pushed topic; else queued (D2, D14).
 */
export function disposeQuestion(
  basis: Basis,
  facts: RiskFacts,
  topics: readonly string[],
): Disposition {
  const matches = (condition: FactCondition): boolean => facts[condition.fact] === condition.value;
  if (basis.hardGates.some((gate) => facts[gate])) return 'blocked';
  if (basis.mode === 'offline') return 'queued';
  if (basis.profile.blocks.some(matches)) return 'blocked';
  if (basis.profile.notifies.some(matches)) return 'notified';
  if (topics.some((topic) => basis.pushedTopics.includes(topic))) return 'notified';
  return 'queued';
}

function asRecord(value: unknown, where: string, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${where}: ${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function parseConditions(value: unknown, where: string, list: string): readonly FactCondition[] {
  if (!Array.isArray(value)) throw new Error(`${where}: basis.profile.${list} is not a list`);
  return value.map((entry) => {
    const { fact, value: match } = asRecord(entry, where, `a ${list} condition`);
    if (!isRiskFact(fact) || typeof match !== 'boolean') {
      throw new Error(`${where}: basis.profile.${list} holds a malformed condition`);
    }
    return { fact, value: match };
  });
}

function readPolicySource(row: Record<string, unknown>, where: string): CapturedPolicySource {
  const { source, scopeId, policyVersion } = row;
  if (source === 'default' && scopeId === null && policyVersion === null) {
    return { source, scopeId, policyVersion };
  }
  if (
    (source === 'project' || source === 'organization') &&
    typeof scopeId === 'string' &&
    typeof policyVersion === 'number' &&
    Number.isSafeInteger(policyVersion)
  ) {
    return { source, scopeId, policyVersion };
  }
  throw new Error(`${where}: inconsistent basis.source, scopeId or policyVersion`);
}

/**
 * Reads the `basis` column (design D11).
 *
 * @throws naming `where` on any shape `basisOf` could not have written.
 */
export function parseBasis(raw: unknown, where: string): Basis {
  const basis = asRecord(raw, where, 'basis');
  const origin = readPolicySource(basis, where);
  const { hardGates, phase, mode, pushedTopics } = basis;
  if (!Array.isArray(hardGates) || !hardGates.every(isRiskFact)) {
    throw new Error(`${where}: basis.hardGates is not a list of risk facts`);
  }
  if (!isStepPhase(phase)) throw new Error(`${where}: basis.phase ${String(phase)}`);
  if (typeof mode !== 'string' || !(POLICY_MODES as readonly string[]).includes(mode)) {
    throw new Error(`${where}: basis.mode ${String(mode)}`);
  }
  const profile = asRecord(basis['profile'], where, 'basis.profile');
  if (!Array.isArray(pushedTopics) || !pushedTopics.every((topic) => typeof topic === 'string')) {
    throw new Error(`${where}: basis.pushedTopics is not a list of names`);
  }
  return {
    ...origin,
    hardGates: [...hardGates],
    phase,
    mode: mode as PolicyMode,
    profile: {
      blocks: parseConditions(profile['blocks'], where, 'blocks'),
      notifies: parseConditions(profile['notifies'], where, 'notifies'),
    },
    pushedTopics: [...pushedTopics],
  };
}

/** The spec fixture's rule: unnamed facts are false, except `reversible`, which is true. */
export function factsNamed(named: Partial<RiskFacts>): RiskFacts {
  const facts = {} as Record<RiskFact, boolean>;
  for (const fact of RISK_FACTS) facts[fact] = named[fact] ?? fact === 'reversible';
  return facts;
}
