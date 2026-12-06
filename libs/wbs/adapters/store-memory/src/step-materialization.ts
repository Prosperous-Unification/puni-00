import {
  type PackageSteps,
  type PackageStepValues,
  projectPackageSteps,
  readPackageStepValues,
  readStepDefinition,
} from '@wbs/core';
import type { WorkPackageChain } from '@wbs/domain';

import type { MemoryStepCatalogueScope, MemoryStepCatalogueTables } from './step-catalogue';
import { captureMemoryCatalogueScope } from './step-catalogue-scope';

/** Resolves a complete package union using only captured scope, identities and explicit values. */
export function readMemoryCataloguePackageIn(
  captured: MemoryStepCatalogueTables,
  context: MemoryStepCatalogueScope,
  chain: WorkPackageChain,
): PackageSteps {
  const { bindings, identities } = captureMemoryCatalogueScope(captured, context).bindingRows(
    captured,
    chain.organizationId,
    chain,
  );
  const values = new Map<string, PackageStepValues>();
  for (const stepId of identities.keys()) {
    const row = captured.packageValues.get(chain.workPackageId)?.get(stepId);
    if (row !== undefined)
      values.set(stepId, readPackageStepValues(row, chain.workPackageId, stepId));
  }
  return projectPackageSteps(chain, bindings, identities, values);
}

/** One package's reached union, independent of leaves; only missing explicit values are inserted. */
export function materializeMemoryPackageValuesIn(
  captured: MemoryStepCatalogueTables,
  context: MemoryStepCatalogueScope,
  chain: WorkPackageChain,
): void {
  const { identities } = captureMemoryCatalogueScope(captured, context).bindingRows(
    captured,
    chain.organizationId,
    chain,
  );
  let values = captured.packageValues.get(chain.workPackageId);
  if (values === undefined) {
    values = new Map();
    captured.packageValues.set(chain.workPackageId, values);
  }
  for (const stepId of identities.keys()) {
    if (values.has(stepId)) continue;
    const definition = captured.definitions.get(stepId);
    if (definition === undefined) throw new Error('catalogue reached definition disappeared');
    const decoded = readStepDefinition(definition);
    values.set(stepId, {
      workPackageId: chain.workPackageId,
      stepId,
      estimateUnit: decoded.defaultEstimateUnit,
      allowanceBps: definition.defaultAllowanceBps,
      allowanceRevision: 0,
    });
  }
  readMemoryCataloguePackageIn(captured, context, chain);
}

/**
 * Prepares missing values for all of an admitted Project's existing packages using its
 * proposed Space. The caller publishes the private package maps with membership and
 * revisions in its serialized turn only after every package has been validated.
 */
export function prepareMemoryProjectSpaceSteps(
  catalogue: MemoryStepCatalogueTables,
  context: MemoryStepCatalogueScope,
  organizationId: string,
  spaceId: string,
  projectId: string,
): () => void {
  const packageValues: MemoryStepCatalogueTables['packageValues'] = new Map();
  const prepared = { ...catalogue, packageValues };
  const { projectPackageChains } = captureMemoryCatalogueScope(catalogue, context);
  for (const chain of projectPackageChains(organizationId, projectId)) {
    // Proof: omission regenerated a missing previously reached value on the real Memory attach writer.
    readMemoryCataloguePackageIn(catalogue, context, chain);
    const { workPackageId } = chain;
    // Proof: using the live map exposed a new first-package value after a later package fault.
    packageValues.set(workPackageId, new Map(catalogue.packageValues.get(workPackageId)));
    materializeMemoryPackageValuesIn(prepared, context, { ...chain, spaceId });
  }
  return () => {
    for (const [workPackageId, values] of packageValues)
      catalogue.packageValues.set(workPackageId, values);
  };
}
