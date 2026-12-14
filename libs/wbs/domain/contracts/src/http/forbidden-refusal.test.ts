import { PERMISSIONS } from '@wbs/domain/access-role';
import { describe, expect, it } from 'bun:test';

import { forbiddenRefusal } from './forbidden-refusal';
import { httpShapes } from './shapes';

/**
 * Operations whose 403 still declares its own `permission` field (several of
 * them optional, so they answer `forbidden` with no permission too). Moving one
 * onto {@link forbiddenRefusal} is a contract change of its own; no operation
 * joins this list.
 */
const OWN_PERMISSION_FIELD = [
  'acquireRuntimeAuthority',
  'applyRuntimeCommands',
  'bindCatalogueStep',
  'deleteApiOrganizationAgent-poolsById',
  'deleteApiOrganizationCompute-providersById',
  'deleteApiOrganizationDomainsById',
  'deleteApiOrganizationInvitationsById',
  'deleteApiOrganizationMembersByUserId',
  'deleteApiOrganizationProvisioningTokensById',
  'deleteApiOrganizationSso-connectionsById',
  'deleteApiOrganizationTrusted-issuersById',
  'deleteApiProjectsById',
  'deleteApiSaved-plansById',
  'deleteApiSpacesById',
  'deleteApiSpacesByIdPeopleByPersonId',
  'deleteApiSpacesByIdProjectsByProjectId',
  'deleteApiSpacesByIdTeamsByTeamId',
  'deleteApiWorkPackagesByIdCalendar-markersByMarkerId',
  'explain_step',
  'getApiOrganizationAgent-pools',
  'getApiOrganizationCompute-providers',
  'getApiOrganizationDomains',
  'getApiOrganizationInvitations',
  'getApiOrganizationJoinRequests',
  'getApiOrganizationLimits',
  'getApiOrganizationProvisioningTokens',
  'getApiOrganizationResourceAuthoritiesByAuthorityId',
  'getApiOrganizationSession-policy',
  'getApiOrganizationSettings',
  'getApiOrganizationSso-connections',
  'getApiOrganizationTrusted-issuers',
  'getApiProjectsById',
  'getApiProjectsByIdSettings',
  'getApiResourceAuthoritiesByAuthorityIdCleanupRequests',
  'getApiSpacesByIdSettings',
  'getApiWorkPackagesByIdCalendar-markers',
  'getApiWorkPackagesByIdResourceUses',
  'getApiWorkPackagesByIdResourceUsesByUseIdHistory',
  'getApiWorkPackagesByIdSettings',
  'listStepCatalogue',
  'lookupRuntimeReceipt',
  'patchApiOrganization',
  'patchApiOrganizationCompute-providersById',
  'patchApiOrganizationSettings',
  'patchApiOrganizationSso-connectionsById',
  'patchApiProjectsById',
  'patchApiProjectsByIdSettings',
  'patchApiSaved-plansById',
  'patchApiSpacesById',
  'patchApiSpacesByIdSettings',
  'patchApiWorkPackagesById',
  'patchApiWorkPackagesByIdCalendar-markersByMarkerId',
  'patchApiWorkPackagesByIdSettings',
  'patchStepDefinition',
  'patchWorkPackageStepValues',
  'postApiDirectoryCommands',
  'postApiOnboardingInvitationsAccept',
  'postApiOrganizationAgent-pools',
  'postApiOrganizationAgent-poolsByIdRekey',
  'postApiOrganizationCompute-providers',
  'postApiOrganizationDomainsByIdRotate',
  'postApiOrganizationDomainsByIdVerify',
  'postApiOrganizationDomainsChallenges',
  'postApiOrganizationInvitations',
  'postApiOrganizationJoinRequestsByIdApprove',
  'postApiOrganizationJoinRequestsByIdDeny',
  'postApiOrganizationProvisioningTokens',
  'postApiOrganizationProvisioningTokensByIdRotate',
  'postApiOrganizationResourcesByResourceIdDirectory-capacityPreview',
  'postApiOrganizationSharedPeopleRestoreApprovals',
  'postApiOrganizationSso-connections',
  'postApiOrganizationTrusted-issuers',
  'postApiOrganizationWorkPackagesByIdRank',
  'postApiProjects',
  'postApiSpaces',
  'postApiSpacesByIdPeopleByPersonId',
  'postApiSpacesByIdProjects',
  'postApiSpacesByIdProjectsByProjectIdMove',
  'postApiSpacesByIdTeamsByTeamId',
  'postApiWorkPackages',
  'postApiWorkPackagesByIdCalendar-markers',
  'postApiWorkPackagesByIdCommands',
  'postApiWorkPackagesByIdMove',
  'postApiWorkPackagesByIdOptimizationRetry',
  'postApiWorkPackagesByIdRedo',
  'postApiWorkPackagesByIdResourceUses',
  'postApiWorkPackagesByIdResourceUsesByUseIdEvents',
  'postApiWorkPackagesByIdSaved-plans',
  'postApiWorkPackagesByIdUndo',
  'postApiWorkPackagesImport',
  'previewWorkItemMove',
  'previewWorkItemTypeChange',
  'previewWorkItemTypeDeletion',
  'putApiOrganizationResourceAuthoritiesByAuthorityId',
  'putApiOrganizationSession-policy',
  'putApiResourceAuthoritiesByAuthorityIdAdmissions',
  'putApiResourceAuthoritiesByAuthorityIdEvents',
  'readNextRuntimeStepWorkflow',
  'readProjectStepManifest',
  'readProjectStepUsage',
  'readProjectSteps',
  'readRuntimeState',
  'readRuntimeStepWorkflow',
  'readRuntimeStepWorkflowEvents',
  'reorderCatalogueBindings',
  'retireStepDefinition',
  'unbindCatalogueStep',
  'writeRuntimeStepWorkflow',
];

/** Every JSON Schema a descriptor declares for a property named `permission`, at any depth. */
function permissionFieldsOf(schema: unknown): unknown[] {
  if (Array.isArray(schema)) return schema.flatMap(permissionFieldsOf);
  if (typeof schema !== 'object' || schema === null) return [];
  const fields: unknown[] = [];
  for (const [keyword, value] of Object.entries(schema)) {
    if (
      keyword === 'properties' &&
      typeof value === 'object' &&
      value !== null &&
      'permission' in value
    )
      fields.push(Reflect.get(value, 'permission'));
    fields.push(...permissionFieldsOf(value));
  }
  return fields;
}

/** The 403 declarations of every HTTP shape, with the operation each belongs to. */
const forbiddenDeclarations = httpShapes.flatMap((shape) =>
  shape.refusals
    .filter((refusal) => refusal.status === 403 && 'schema' in refusal)
    .map((refusal) => ({ operationId: shape.operationId, refusal })),
);

describe('the shared forbidden refusal (wbs-permissions P10)', () => {
  // Proof: with grant-shapes.ts's shared `forbiddenRefusal` replaced by a
  // per-route `{ error: 'forbidden', permission: "'organization.manage_access' |
  // 'project.grant'" }`, both cases below failed, each naming the three grant
  // operations; watched 2026-11-30.
  it('is the 403 of every operation that names a permission, past the pinned own-field list', () => {
    const own = new Set<string>();
    for (const { operationId, refusal } of forbiddenDeclarations)
      if (
        refusal !== forbiddenRefusal &&
        'schema' in refusal &&
        permissionFieldsOf(refusal.schema.jsonSchema).length > 0
      )
        own.add(operationId);
    expect([...own].sort()).toEqual(OWN_PERMISSION_FIELD);
    // Proof: the previous Space preview declarations added both operations to the pinned legacy exception set.
    for (const operationId of [
      'getApiOrganizationGrants',
      'postApiOrganizationGrants',
      'deleteApiOrganizationGrantsById',
      'previewSpaceDeletion',
      'previewSpaceProjectRemoval',
    ])
      expect(
        forbiddenDeclarations.some(
          (declaration) =>
            declaration.operationId === operationId && declaration.refusal === forbiddenRefusal,
        ),
      ).toBe(true);
  });

  it('types every 403 permission by the whole catalogue, never a subset', () => {
    const catalogue = PERMISSIONS.map(({ id }) => id).sort();
    const subsets = forbiddenDeclarations.flatMap(({ operationId, refusal }) =>
      'schema' in refusal
        ? permissionFieldsOf(refusal.schema.jsonSchema)
            .filter(
              (field) =>
                JSON.stringify(
                  typeof field === 'object' && field !== null && 'enum' in field
                    ? [...(field.enum as string[])].sort()
                    : field,
                ) !== JSON.stringify(catalogue),
            )
            .map(() => operationId)
        : [],
    );
    expect(subsets).toEqual([]);
  });

  it('names a known permission and requires one', async () => {
    const admits = async (body: unknown) =>
      (await forbiddenRefusal.schema.validator['~standard'].validate(body)).issues === undefined;
    expect(await admits({ error: 'forbidden', permission: 'organization.manage_access' })).toBe(
      true,
    );
    expect(await admits({ error: 'forbidden', permission: 'organization.unknown' })).toBe(false);
    expect(await admits({ error: 'forbidden' })).toBe(false);
  });
});
