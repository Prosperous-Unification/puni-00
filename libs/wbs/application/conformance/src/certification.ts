import {
  CASE_MANIFEST,
  type CaseId,
  type CaseRegistration,
  type ExpectedCase,
  expectedCasesFor,
  PORT_NAMES,
  type PortName,
} from './case-manifest';
import type { CaseExecution, ExecutionReport, TerminalCaseStatus } from './case-runner';
import type { Gap, SourceDeclaration } from './source-declaration';

/**
 * The implemented source-family cases, independently enumerated from the manifest.
 * Proof: omitting the two readRetiredCodes IDs failed the existing independent
 * implemented-inventory equality after actual registrations were reached (v326).
 */
export const SOURCE_CONFORMANCE_CASES = [
  'livePlans.read:legacy-and-absence',
  'workPackages.create:steps',
  'workPackages.createWithSteps:catalogue-snapshot',
  'workPackages.update:scope',
  'workPackages.recordOpen:reader-order',
  'spaces.create:scoped-round-trip',
  'workPackageRanks.orderIn:scoped-move',
  'accessDecisions.effectiveRoleAt:grant-reaches-package',
  'organizationLimits.readAgentPersonCap:organization-scope',
  'organizationLimits.readConcurrentClaimCap:bound-triples',
  'organizationLimits.readCapacityCap:per-resource-except-work-package',
  'organizationLimits.readDirectoryCapacityLimit:owned-raw-statements',
  'users.create:unique-name',
  'users.find:identity',
  'users.resolveOidcIdentity:issuer-subject',
  'users.resolveOidcIdentity:verified-conflict',
  'capacity.set:work-package-team-key',
  'capacity.set:clear',
  'capacity.set:missing-reference',
  'resourceCapacity.set:stated-zero-cleared',
  'resourceCapacity.set:missing-reference',
  'priorityBands.listFor:defaults',
  'priorityBands.replace:whole-work-package',
  'priorityBands.replace:missing-work-package',
  'settings.readTarget:actual-chain-and-scope',
  'settings.capture:inherited-and-detached',
  'settings.write:refusal-and-clear',
  'settings.packageIds:descendants-and-touch',
  'calendarMarkers.listFor:total-order',
  'calendarMarkers.write:work-package-scope',
  'workItems.listByIds:labels-scope',
  'workItems.listPlacements:source-order',
  'workItems.insert:respace',
  'workItems.patch:refusal-atomic',
  'workItems.remove:promotion',
  'workItems.setFrozenNumbers:clear',
  'stepCatalogue.defineAndBindStep:project-empty-materialization',
  'stepCatalogue.bindStep:scope-union-and-type-key',
  'stepCatalogue.defineAndBindStep:modeled-refusals-atomic',
  'stepCatalogue.defineAndBindStep:nan-default-atomic',
  'stepCatalogue.defineAndBindStep:range-default-atomic',
  'stepCatalogue.defineAndBindStep:precision-default-atomic',
  'stepCatalogue.write:queued-input-retention',
  'stepCatalogue.read:detached-nested-values',
  'stepCatalogue.lifetime:borrowed-settlement',
  'stepCatalogue.lifetime:source-close',
  'stepCatalogue.unbindStep:estimate-refusal-and-preview',
  'stepCatalogue.unbindStep:safe-preview-apply-retains-values',
  'stepCatalogue.unbindStep:redundant-binding-keeps-protected-node',
  'stepCatalogue.unbindStep:201-pairs-cap-and-order',
  'stepCatalogue.unbindStep:borrowed-preview-keeps-unrelated-commit',
  'stepCatalogue.unbindStep:borrowed-refusal-keeps-unrelated-commit',
  'stepCatalogue.unbindStep:queued-mode-retention',
  'stepCatalogue.unbindStep:borrowed-expiry',
  'stepCatalogue.unbindStep:detached-refusal',
  'stepCatalogue.unbindStep:source-close',
  'stepCatalogue.readRetiredCodes:owned-detached-state',
  'stepCatalogue.readRetiredCodes:writer-snapshot-and-rollback',
  'stepCatalogue.factRead:estimate-borrowed-expiry',
  'stepCatalogue.factRead:estimate-public-source-close',
  'stepCatalogue.factWrite:estimate-after-unbind',
  'stepCatalogue.factWrite:borrowed-estimate-refusal-keeps-commit',
  'stepCatalogue.factWrite:queued-estimate-input-retention',
  'stepCatalogue.pointWrite:actual-unknown',
  'stepCatalogue.pointWrite:actual-untyped',
  'stepCatalogue.pointWrite:actual-conflict',
  'stepCatalogue.pointWrite:actual-parent',
  'stepCatalogue.pointWrite:progress-unknown',
  'stepCatalogue.pointWrite:progress-untyped',
  'stepCatalogue.pointWrite:progress-conflict',
  'stepCatalogue.pointWrite:progress-parent',
  'stepCatalogue.pointWrite:measure-unknown',
  'stepCatalogue.pointWrite:measure-untyped',
  'stepCatalogue.pointWrite:measure-conflict',
  'stepCatalogue.pointWrite:measure-parent',
  'stepCatalogue.factWrite:subtree-actual-refusal',
  'stepCatalogue.factWrite:borrowed-subtree-actual-refusal',
  'stepCatalogue.factWrite:subtree-progress-refusal',
  'stepCatalogue.factWrite:borrowed-subtree-progress-refusal',
  'stepCatalogue.factWrite:subtree-measure-refusal',
  'stepCatalogue.factWrite:borrowed-subtree-measure-refusal',
  'stepCatalogue.factWrite:subtree-estimate-after-unbind',
  'stepCatalogue.factWrite:borrowed-subtree-refusal-keeps-commit',
  'stepCatalogue.factRead:work-package-catalogue-values',
  'stepCatalogue.factRead:estimate-catalogue-order',
  'stepCatalogue.factRead:targeted-estimate-catalogue-order',
  'stepCatalogue.factRead:actual-current-order',
  'stepCatalogue.factRead:actual-targeted-order',
  'stepCatalogue.factRead:actual-malformed-value',
  'stepCatalogue.factRead:actual-unresolved-type',
  'stepCatalogue.factRead:progress-current-order',
  'stepCatalogue.factRead:progress-targeted-order',
  'stepCatalogue.factRead:progress-malformed-time',
  'stepCatalogue.factRead:progress-unresolved-type',
  'stepCatalogue.factRead:actual-borrowed-expiry',
  'stepCatalogue.factRead:actual-public-source-close',
  'stepCatalogue.factRead:progress-borrowed-expiry',
  'stepCatalogue.factRead:progress-public-source-close',
  'stepCatalogue.factRead:measures-current-tuples',
  'stepCatalogue.factRead:measures-targeted-tuples',
  'stepCatalogue.factRead:measure-estimates-current-tuples',
  'stepCatalogue.factRead:attempts-current-tuples',
  'stepCatalogue.factRead:attempts-targeted-tuples',
  'stepCatalogue.factRead:issued-counter-selection',
  'stepCatalogue.factWrite:subtree-queued-payload-retention',
  'stepCatalogue.factWrite:subtree-borrowed-expiry',
  'stepCatalogue.factWrite:subtree-public-source-close',
  'stepCatalogue.unbindStep:parent-allocator-delete-unbind-revival',
  'stepCatalogue.unbindStep:sibling-parent-allocator-not-global-veto',
  'stepCatalogue.unbindStep:foreign-parent-allocator-not-global-veto',
  'stepCatalogue.factRead:issued-parent-allocator-retention',
  'stepCatalogue.factWrite:estimate-target-types',
  'stepCatalogue.factWrite:borrowed-target-types-keep-commit',
  'stepCatalogue.factWrite:target-public-source-close',
  'stepCatalogue.factWrite:target-borrowed-after-commit',
  'stepCatalogue.factWrite:target-plain-repair-expiry',
  'steps.listByWorkPackage:resolved-scope',
  'steps.listByWorkPackage:unknown',
  'steps.listByWorkPackage:detached',
  'estimates.listByWorkItems:scope-order',
  'estimates.listPlacements:source-order',
  'estimates.set',
  'estimates.set:replace',
  'estimates.set:unknown_step',
  'estimates.remove',
  'estimates.moveAll:ownership',
  'actuals.listPlacements:source-order',
  'actuals.listByWorkItems:scope-order',
  'actuals.set:replace',
  'actuals.remove:pair',
  'actuals.moveAll:ownership',
  'actuals.set:unknown_step',
  'measures.listPlacements:source-order',
  'measures.listByWorkItems:scope-order',
  'measures.set:metric-key',
  'measures.remove:metric-key',
  'measures.moveAll:all-metrics',
  'measures.set:unknown_step',
  'measures.set:alias-one-row',
  'measures.set:defined-key',
  'measures.set:legacy-estimate-replaces-trio',
  'measures.set:basis',
  'measureEstimates.set:defined-key',
  'measureEstimates.set:three-point-clears-flag',
  'measureEstimates.moveAll:every-key',
  'measureEstimates.set:basis',
  'budgets.set:defined-key',
  'budgets.set:replace-remove',
  'progress.listPlacements:source-order',
  'progress.listByWorkItems:scope-order',
  'progress.set:replace',
  'progress.remove:absence',
  'progress.moveAll:ownership',
  'progress.set:unknown_step',
  'attempts.start:number-and-running',
  'attempts.start:never-reuses',
  'attempts.moveAll:ownership',
  'attempts.moveAll:issued',
  'blockages.set:read-remove',
  'stepParallels.set:sparse-replace-remove',
  'runtimeCommands.write:permanent-history',
  'claims.add:taken-stated-remove',
  'claims.listStampedByWorkPackage:write-instant',
  'claims.remove:delegated-cascade',
  'claims.moveAll:in-place',
  'claims.lease:write-renew-expire',
  'claims.observeWorkPackage:legacy-observation',
  'claims.lease:revoked-instant-read',
  'claims.lease:run-scoped',
  'claims.occupancy:hold-read-cascade',
  'claims.occupancy:organization-scope',
  'demands.set:replace-clear-scope',
  'demands.set:missing-reference',
  'dependencies.listByWorkItems:incident-scope',
  'dependencies.add:idempotent-pair',
  'dependencies.remove:pair',
  'dependencies.removeAllFor:touching-set',
  'typedDependencies.write:identity-and-bulk',
  'directory.addTag',
  'directory.assign:unknown_person',
  'directory.assign:scope-replace-clear',
  'directory.patchTeam:atomic-refusal',
  'directory.patchPerson:account-binding',
  'directory.patchPerson:owned-binding',
  'directory.removePerson:claims-in-use',
  'directory.removePerson:delegated-claims',
  'directory.addResource:taken',
  'directory.setResourceProvider:unknown-and-clear',
  'directory.setDirectoryCapacity:state-clear-remove',
  'directory.removeResource:in-use-cascade',
  'directory.listMeasures:seeded-per-organization',
  'directory.addMeasure:index-backstop',
  'directory.patchMeasure:scoped-key-frozen',
  'directory.patchMeasure:shape-frozen',
  'directory.removeMeasure:scoped',
  'directory.usageOfMeasure:facts',
  'directory.usageOfMeasure:estimates',
  'directory.usageOfMeasure:budgets',
  'eventLog.recordEvent',
  'eventLog.rangeSince',
  'eventLog.pruneBeyond',
  'eventLog.pruneBeyond:empty-sequence',
  'planEvents.listFor:filters-order',
  'planEvents.listFor:batches-limit',
  'planEvents.pruneOlderThan:strict-cutoff',
  'subtrees.writeMove:parent-position',
  'subtrees.insertSubtree:complete-copy',
  'subtrees.insertSubtree:late-failure',
  'journal.append:history-atomic',
  'journal.append:account-redo-depth',
  'journal.append:acting-person-stacks',
  'journal.flip:preconditions',
  'journal.appendEvent:history-only',
  'savedPlans.write:bytes-and-bodies',
  'savedPlans.write:quota-refusal',
  'savedPlans.write:quota-window',
  'savedPlans.touch:principals-scope',
  'savedPlans.write:late-body-failure',
  'savedPlanCapture.readPlanInput:complete',
  'savedPlanCapture.readPlanInput:coherent-interleave',
  'savedPlanCapture.readPlanInput:missing-work-package',
  'savedPlanCapture.readPlanInput:detached',
  'history.batch:independent-commit',
  'history.batch:independent-rollback',
  'history.batch:busy-does-not-wait',
  'history.batch:interleaved-success-survives',
] as const;

export interface CertificationInput {
  readonly declaration: SourceDeclaration;
  readonly registrations: readonly CaseRegistration[];
  readonly report: ExecutionReport;
}

export interface CertificationReport {
  readonly source: string;
  readonly revision: string;
  readonly certifiedCases: readonly string[];
  readonly exclusions: readonly {
    family: PortName;
    caseId: CaseId;
    reason: string;
    evidence: Gap['evidence'];
  }[];
  readonly absentFamilies: readonly { family: PortName; reason: string }[];
}

function keyOf(entry: ExpectedCase): string {
  return `${entry.family}\u0000${entry.caseId}`;
}

function duplicatesOf(keys: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates];
}

function printableKey(key: string): string {
  return key.replace('\u0000', ': ');
}

function validateGaps(declaration: SourceDeclaration): void {
  const unknown: string[] = [];
  const duplicate: string[] = [];
  for (const family of PORT_NAMES) {
    const capability = declaration.capabilities[family];
    if (capability.kind === 'absent') continue;
    const known = new Set<string>(CASE_MANIFEST[family]);
    const seen = new Set<CaseId>();
    for (const gap of capability.gaps) {
      if (!known.has(gap.caseId)) unknown.push(`${family}: ${gap.caseId}`);
      if (seen.has(gap.caseId)) duplicate.push(`${family}: ${gap.caseId}`);
      seen.add(gap.caseId);
    }
  }
  if (unknown.length > 0) {
    throw new Error(`${declaration.name} certification unknown gaps: ${unknown.join(', ')}`);
  }
  if (duplicate.length > 0) {
    throw new Error(`${declaration.name} certification duplicate gaps: ${duplicate.join(', ')}`);
  }
}

interface ReportedCaseEvidence {
  readonly family: CaseRegistration['family'];
  readonly caseId: CaseId;
  readonly status: TerminalCaseStatus;
  readonly executed: boolean;
  readonly fixtureId?: unknown;
  readonly executionStartedAt?: unknown;
  readonly executionEndedAt?: unknown;
  readonly assertionPhase?: unknown;
  readonly failure?: unknown;
}

function hasLifecycleTiming(execution: ReportedCaseEvidence): boolean {
  const { executionStartedAt, executionEndedAt } = execution;
  return (
    typeof executionStartedAt === 'number' &&
    Number.isFinite(executionStartedAt) &&
    typeof executionEndedAt === 'number' &&
    Number.isFinite(executionEndedAt) &&
    executionEndedAt >= executionStartedAt
  );
}

function hasFixtureIdentity(execution: ReportedCaseEvidence): boolean {
  return typeof execution.fixtureId === 'string';
}

function invalidExecutionEvidence(
  execution: ReportedCaseEvidence,
  registration: CaseRegistration | undefined,
): boolean {
  if (execution.status === 'passed') {
    return (
      !execution.executed ||
      registration?.openAndRun === undefined ||
      !hasFixtureIdentity(execution) ||
      !hasLifecycleTiming(execution) ||
      execution.assertionPhase !== 'cleanup' ||
      'failure' in execution
    );
  }
  if (execution.status === 'failed') {
    return (
      !execution.executed ||
      !hasLifecycleTiming(execution) ||
      typeof execution.failure !== 'string' ||
      (execution.assertionPhase !== 'setup' && !hasFixtureIdentity(execution))
    );
  }
  return (
    execution.executed ||
    'fixtureId' in execution ||
    'executionStartedAt' in execution ||
    'executionEndedAt' in execution ||
    'assertionPhase' in execution ||
    'failure' in execution
  );
}

/** Validates exact registration and terminal execution, never declaration counts. */
export function certifyExecution(input: CertificationInput): void {
  const { declaration, registrations, report } = input;
  if (report.kind === 'partial') {
    throw new Error(`${declaration.name} certification cannot use a partial execution report`);
  }
  validateGaps(declaration);
  const expected = expectedCasesFor(declaration.historyAdmission);
  const expectedKeys = expected.map(keyOf);
  const registrationKeys = registrations.map(keyOf);
  const duplicateRegistrations = duplicatesOf(registrationKeys);
  if (duplicateRegistrations.length > 0) {
    throw new Error(
      `${declaration.name} certification duplicate registered cases: ${duplicateRegistrations.map(printableKey).join(', ')}`,
    );
  }
  const expectedSet = new Set(expectedKeys);
  const registrationSet = new Set(registrationKeys);
  const missingRegistrations = expectedKeys.filter((key) => !registrationSet.has(key));
  const unknownRegistrations = registrationKeys.filter((key) => !expectedSet.has(key));
  if (missingRegistrations.length > 0) {
    throw new Error(
      `${declaration.name} certification missing registered cases: ${missingRegistrations.map(printableKey).join(', ')}`,
    );
  }
  if (unknownRegistrations.length > 0) {
    throw new Error(
      `${declaration.name} certification unknown registered cases: ${unknownRegistrations.map(printableKey).join(', ')}`,
    );
  }

  const reportKeys = report.cases.map(keyOf);
  const duplicateReports = duplicatesOf(reportKeys);
  if (duplicateReports.length > 0) {
    throw new Error(
      `${declaration.name} certification duplicate case reports: ${duplicateReports.map(printableKey).join(', ')}`,
    );
  }
  const reportSet = new Set(reportKeys);
  const missingReports = expectedKeys.filter((key) => !reportSet.has(key));
  if (missingReports.length > 0) {
    throw new Error(
      `${declaration.name} certification missing case reports: ${missingReports.map(printableKey).join(', ')}`,
    );
  }
  const unknownReports = reportKeys.filter((key) => !expectedSet.has(key));
  if (unknownReports.length > 0) {
    throw new Error(
      `${declaration.name} certification unknown case reports: ${unknownReports.map(printableKey).join(', ')}`,
    );
  }

  const wrongStatuses = report.cases.filter(({ family, caseId, status }) => {
    if (family === 'history') return status !== 'passed';
    const capability = declaration.capabilities[family];
    const isNotOffered =
      capability.kind === 'absent' || capability.gaps.some((gap) => gap.caseId === caseId);
    return isNotOffered ? status !== 'not-offered' : status === 'not-offered';
  });
  if (wrongStatuses.length > 0) {
    throw new Error(
      `${declaration.name} certification capability status mismatch: ${wrongStatuses.map(({ family, caseId, status }) => `${family}: ${caseId} (${status})`).join(', ')}`,
    );
  }

  const registrationsByKey = new Map(
    registrations.map((registration) => [keyOf(registration), registration]),
  );
  const invalidEvidence = report.cases.filter((execution) =>
    invalidExecutionEvidence(execution, registrationsByKey.get(keyOf(execution))),
  );
  if (invalidEvidence.length > 0) {
    // Proof: removing this block left each contradictory passed record certified;
    // the execution, lifecycle and cleanup negatives received no throw.
    throw new Error(
      `${declaration.name} certification invalid execution evidence: ${invalidEvidence.map(({ family, caseId, status }) => `${family}: ${caseId} (${status})`).join(', ')}`,
    );
  }

  const incomplete = report.cases.filter(({ status }) => status === 'incomplete');
  if (incomplete.length > 0) {
    throw new Error(
      `${declaration.name} certification incomplete cases: ${incomplete.map(({ family, caseId }) => `${family}: ${caseId}`).join(', ')}`,
    );
  }
  const failed = report.cases.filter(
    (execution): execution is Extract<CaseExecution, { status: 'failed' }> =>
      execution.status === 'failed',
  );
  if (failed.length > 0) {
    throw new Error(
      `${declaration.name} certification failed cases: ${failed.map(({ family, caseId, assertionPhase, failure }) => `${family}: ${caseId} (${assertionPhase}: ${failure})`).join(', ')}`,
    );
  }
}

/** Validates and prints the source's exact certification, exclusions and absent families. */
export function printCertification(
  input: CertificationInput,
  write: (line: string) => void = console.log,
): CertificationReport {
  certifyExecution(input);
  const exclusions = PORT_NAMES.flatMap((family) => {
    const capability = input.declaration.capabilities[family];
    return capability.kind === 'offered'
      ? capability.gaps.map((gap) => ({
          family,
          caseId: gap.caseId,
          reason: gap.reason,
          evidence: gap.evidence,
        }))
      : [];
  });
  const absentFamilies = PORT_NAMES.flatMap((family) => {
    const capability = input.declaration.capabilities[family];
    return capability.kind === 'absent' ? [{ family, reason: capability.reason }] : [];
  });
  const report: CertificationReport = {
    source: input.declaration.name,
    revision: input.declaration.revision,
    certifiedCases: input.report.cases
      .filter(({ status }) => status === 'passed')
      .map(({ caseId }) => caseId)
      .toSorted(),
    exclusions: exclusions.toSorted((left, right) => left.caseId.localeCompare(right.caseId)),
    absentFamilies: absentFamilies.toSorted((left, right) =>
      left.family.localeCompare(right.family),
    ),
  };
  // Proof: suppressing this writer made the output-path test receive zero lines,
  // while certification still passed; a green target must expose its exact scope.
  write(`source-conformance certification ${JSON.stringify(report)}`);
  return report;
}
