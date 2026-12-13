import { rejects } from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  RUNTIME_CLAIM,
  RUNTIME_SCOPE,
  runtimeAcceptanceFixture,
  runtimeCommandConformance,
  runtimeRecordConformance,
} from '@wbs/conformance/runtime-command-conformance';
import { describe, expect, it } from 'bun:test';

import { rollbackTo } from './migrate-down';
import { openSqliteSource } from './source';
import { migrateEmptyCatalogueFixture } from './testing/catalogue-database';
import { INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY } from './testing/dependency-capability';

it('retains the pinned workflow and accepted evidence after editing the binding and reopening', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'step-workflow-reopen-'));
  const dbPath = join(directory, 'plan.db');
  migrateEmptyCatalogueFixture(
    { path: dbPath, directory, reportedAt: 1 },
    { hasUnknownOwner: false },
  );
  const open = () =>
    openSqliteSource({
      dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
      dbPath,
    });
  const binding = {
    workItemId: RUNTIME_CLAIM.workItemId,
    stepId: RUNTIME_CLAIM.stepId,
    definition: { workflow: 'implement', definitionDigest: 'a'.repeat(64) },
    completion: { repository: 'example/work', checkName: 'unit', appId: 5 },
  };
  const edited = {
    ...binding,
    definition: { ...binding.definition, definitionDigest: 'b'.repeat(64) },
  };
  const evidence = {
    outcome: 'verified' as const,
    pullNumber: 42,
    head: 'c'.repeat(40),
    checkRunId: 17,
    appId: 5,
  };
  const retried = {
    ...RUNTIME_CLAIM,
    claimId: '000-retried-claim',
    execution: { ...RUNTIME_CLAIM.execution, attemptId: 'retry' },
  };
  try {
    const source = open();
    try {
      await source.uow.run(async (scope) => {
        const runtime = scope.stores.runtimeCommands;
        await runtime.writeStepWorkflow(RUNTIME_SCOPE, binding);
        await runtime.insertBinding(RUNTIME_SCOPE, RUNTIME_CLAIM);
        await runtime.pinStepWorkflowAttempt(RUNTIME_SCOPE, RUNTIME_CLAIM.claimId, binding);
        await runtime.writeStepWorkflow(RUNTIME_SCOPE, edited);
        await runtime.acceptStepWorkflowEvidence(RUNTIME_SCOPE, RUNTIME_CLAIM.claimId, evidence);
        await runtime.insertBinding(RUNTIME_SCOPE, retried);
        await runtime.pinStepWorkflowAttempt(RUNTIME_SCOPE, retried.claimId, edited);
        return { commit: true, value: undefined };
      });
    } finally {
      await source.close();
    }
    expect(() =>
      rollbackTo(
        dbPath,
        new URL('../../../../../apps/wbs/be-01/drizzle', import.meta.url).pathname,
        '20261206120000_add_organization_audit_vocabulary',
      ),
    ).toThrow('workflow bindings and attempt history require current schema');
    const reopened = open();
    try {
      const runtime = reopened.stores.runtimeCommands;
      expect(await runtime.readStepWorkflow(RUNTIME_SCOPE, binding)).toEqual(edited);
      expect(await runtime.readStepWorkflowAttempt(RUNTIME_SCOPE, RUNTIME_CLAIM.claimId)).toEqual({
        binding,
        completion: evidence,
      });
      expect(await runtime.readLatestStepWorkflowAttempt(RUNTIME_SCOPE, edited)).toEqual({
        claim: retried,
        binding: edited,
        completion: null,
      });
      expect(
        await runtime.readLatestStepWorkflowAttempt(
          { ...RUNTIME_SCOPE, personId: 'other' },
          edited,
        ),
      ).toBeNull();
      expect(
        await runtime.readStepWorkflowAttempt(
          { ...RUNTIME_SCOPE, personId: 'other' },
          RUNTIME_CLAIM.claimId,
        ),
      ).toBeNull();
      await rejects(
        runtime.acceptStepWorkflowEvidence(RUNTIME_SCOPE, RUNTIME_CLAIM.claimId, evidence),
        /missing or completed/u,
      );
    } finally {
      await reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SQLite runtime command persistence', () => {
  const open = () => {
    const directory = mkdtempSync(join(tmpdir(), 'runtime-command-'));
    const dbPath = join(directory, 'plan.db');
    migrateEmptyCatalogueFixture(
      { path: dbPath, directory, reportedAt: 1 },
      { hasUnknownOwner: false },
    );
    const source = openSqliteSource({
      dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
      dbPath,
    });
    return Promise.resolve({
      source,
      async close() {
        await source.close();
        rmSync(directory, { recursive: true, force: true });
      },
    });
  };
  runtimeCommandConformance(open);
  runtimeRecordConformance(open);
});

it('retains an exact claim acceptance and its attempt binding after closing and reopening SQLite', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'runtime-claim-reopen-'));
  const dbPath = join(directory, 'plan.db');
  migrateEmptyCatalogueFixture(
    { path: dbPath, directory, reportedAt: 1 },
    { hasUnknownOwner: false },
  );
  const source = openSqliteSource({
    dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
    dbPath,
  });
  const ledger = await source.stores.runtimeCommands.inspectLedger();
  const stored = runtimeAcceptanceFixture(ledger.ledgerId, 'claim');
  const acceptance = {
    ...stored,
    receipt: {
      ...stored.receipt,
      acceptance: {
        kind: 'claim' as const,
        authority: { ownerId: 'owner', generation: 1 },
        claim: RUNTIME_CLAIM,
        basisAfter: `rb1:${'a'.repeat(64)}`,
      },
    },
  };
  try {
    await source.uow.run(async (scope) => {
      await scope.stores.runtimeCommands.insertBinding(RUNTIME_SCOPE, RUNTIME_CLAIM);
      await scope.stores.runtimeCommands.insertAcceptance(acceptance);
      return { commit: true, value: undefined };
    });
  } finally {
    await source.close();
  }
  const reopened = openSqliteSource({
    dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
    dbPath,
  });
  try {
    expect(await reopened.stores.runtimeCommands.readAcceptance(RUNTIME_SCOPE, 'claim')).toEqual(
      acceptance,
    );
    expect(
      await reopened.stores.runtimeCommands.readAttemptBinding(RUNTIME_SCOPE, 'store', 'attempt'),
    ).toEqual(RUNTIME_CLAIM);
    expect(await reopened.stores.runtimeCommands.inspectLedger()).toEqual({
      ...ledger,
      bindingCount: 1,
      receiptCount: 1,
    });
  } finally {
    await reopened.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('retains ordered write acceptance and exact bindings after reopening without changing ledger counts on reads', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'runtime-write-reopen-'));
  const dbPath = join(directory, 'plan.db');
  migrateEmptyCatalogueFixture(
    { path: dbPath, directory, reportedAt: 1 },
    { hasUnknownOwner: false },
  );
  const source = openSqliteSource({
    dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
    dbPath,
  });
  const ledger = await source.stores.runtimeCommands.inspectLedger();
  const stored = runtimeAcceptanceFixture(ledger.ledgerId, 'write');
  const acceptance = {
    ...stored,
    receipt: {
      ...stored.receipt,
      acceptance: {
        kind: 'write' as const,
        authority: { ownerId: 'owner', generation: 1 },
        claim: RUNTIME_CLAIM,
        basisAfter: 'rb1:' + 'a'.repeat(64),
        applied: [
          { index: 0, kind: 'setMeasure' as const },
          { index: 1, kind: 'releaseWorkItem' as const },
        ],
      },
    },
  };
  try {
    await source.uow.run(async (scope) => {
      await scope.stores.runtimeCommands.insertBinding(RUNTIME_SCOPE, RUNTIME_CLAIM);
      await scope.stores.runtimeCommands.insertAcceptance(acceptance);
      return { commit: true, value: undefined };
    });
  } finally {
    await source.close();
  }
  const reopened = openSqliteSource({
    dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
    dbPath,
  });
  try {
    expect(await reopened.stores.runtimeCommands.readAcceptance(RUNTIME_SCOPE, 'write')).toEqual(
      acceptance,
    );
    expect(
      await reopened.stores.runtimeCommands.readBinding(RUNTIME_SCOPE, RUNTIME_CLAIM.claimId),
    ).toEqual(RUNTIME_CLAIM);
    expect(await reopened.stores.runtimeCommands.inspectLedger()).toEqual({
      ...ledger,
      bindingCount: 1,
      receiptCount: 1,
    });
  } finally {
    await reopened.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
