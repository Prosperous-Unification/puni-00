import { documentFromShapes, httpShapes } from '@wbs/contracts';
import { expect, test } from 'bun:test';

import { humanOnlyOperationsOf, readDocument, toolsFromDocument } from './openapi-tools';

test('prepared default MCP document equals the current shared declarations', () => {
  // Proof: installing the parent's actual generated document failed this equality.
  expect(readDocument()).toEqual(documentFromShapes(httpShapes));
  const tools = toolsFromDocument(readDocument());
  expect(tools.map((tool) => tool.name)).toContain('postApiWorkPackagesByIdCommands');
  expect(tools.map((tool) => tool.name)).toContain('getApiWorkPackagesByIdSaved-plansCompare');
});

test('derives organization occupancy as a read tool with a resource path argument', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'getApiOrganizationResourcesByResourceIdOccupancy',
  );
  expect(tool).toMatchObject({
    method: 'get',
    path: '/api/organization/resources/{resourceId}/occupancy',
    inputSchema: {
      type: 'object',
      properties: { resourceId: { type: 'string' } },
      required: ['resourceId'],
      additionalProperties: false,
    },
    locations: { resourceId: 'path' },
  });
});

test('derives the required dry run and nested type alternatives for a work item preview', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'previewWorkItemTypeChange',
  );
  expect(tool).toMatchObject({
    method: 'post',
    path: '/api/work-packages/{id}/work-items/{workItemId}/type-preview',
    locations: { id: 'path', workItemId: 'path', dryRun: 'body', choice: 'body' },
    inputSchema: {
      required: ['id', 'workItemId', 'choice', 'dryRun'],
      properties: {
        dryRun: { const: true },
        choice: {
          anyOf: [
            { required: ['typeId'], additionalProperties: false },
            { required: ['typeName'], additionalProperties: false },
          ],
        },
      },
    },
  });
});

test('derives the required cascade and literal dry run for a directory type deletion preview', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'previewWorkItemTypeDeletion',
  );
  expect(tool).toMatchObject({
    method: 'post',
    path: '/api/work-item-types/{typeId}/delete-preview',
    locations: { typeId: 'path', cascade: 'body', dryRun: 'body' },
    inputSchema: {
      required: ['typeId', 'cascade', 'dryRun'],
      additionalProperties: false,
      properties: {
        typeId: { type: 'string' },
        cascade: { type: 'boolean' },
        dryRun: { const: true },
      },
    },
  });
});

test('derives both nullable placement arguments and the required dry run for a move preview', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'previewWorkItemMove',
  );
  expect(tool).toMatchObject({
    method: 'post',
    path: '/api/work-packages/{id}/work-items/{workItemId}/move-preview',
    locations: {
      id: 'path',
      workItemId: 'path',
      dryRun: 'body',
      parentId: 'body',
      afterId: 'body',
    },
    inputSchema: {
      required: ['id', 'workItemId', 'afterId', 'dryRun', 'parentId'],
      additionalProperties: false,
      properties: { dryRun: { const: true } },
    },
  });
  for (const field of ['parentId', 'afterId']) {
    const placement = tool?.inputSchema.properties[field] as { anyOf?: unknown[] } | undefined;
    expect(placement?.anyOf).toHaveLength(2);
    expect(placement?.anyOf).toContainEqual({ type: 'string' });
    expect(placement?.anyOf).toContainEqual({ type: 'null' });
  }
});

test('derives the required dry run for deleting a Space', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'previewSpaceDeletion',
  );
  expect(tool).toMatchObject({
    method: 'post',
    path: '/api/spaces/{id}/delete-preview',
    locations: { id: 'path', dryRun: 'body' },
    inputSchema: {
      required: ['id', 'dryRun'],
      additionalProperties: false,
      properties: { dryRun: { const: true } },
    },
  });
});

test('derives the required dry run for removing a Project from a Space', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'previewSpaceProjectRemoval',
  );
  expect(tool).toMatchObject({
    method: 'post',
    path: '/api/spaces/{id}/projects/{projectId}/remove-preview',
    locations: { id: 'path', projectId: 'path', dryRun: 'body' },
    inputSchema: {
      required: ['id', 'projectId', 'dryRun'],
      additionalProperties: false,
      properties: { dryRun: { const: true } },
    },
  });
});

test('generated work package command tool exposes addTypedDependency with endpoints', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'postApiWorkPackagesByIdCommands',
  );
  if (tool === undefined) throw new Error('Work package command tool missing');
  const commands = tool.inputSchema.properties['commands'] as {
    items: {
      anyOf: {
        properties: { kind: { const: string }; predecessor?: unknown; successor?: unknown };
        required: string[];
      }[];
    };
  };
  const add = commands.items.anyOf.find(
    (arm) => arm.properties.kind.const === 'addTypedDependency',
  );
  for (const field of ['kind', 'predecessor', 'successor', 'type'])
    expect(add?.required).toContain(field);
  expect(add?.properties.predecessor).toBeDefined();
  expect(add?.properties.successor).toBeDefined();
  for (const kind of ['addTypedDependency', 'updateTypedDependency']) {
    const typed = commands.items.anyOf.find((arm) => arm.properties.kind.const === kind);
    expect((typed?.properties as { type?: { enum?: string[] } }).type?.enum).toEqual([
      'FF',
      'FS',
      'SS',
    ]);
    for (const field of ['predecessor', 'successor']) {
      const endpoint = (typed?.properties as Record<string, unknown> | undefined)?.[field] as
        { properties?: { workPackageId?: unknown } } | undefined;
      // Proof: removing workPackageId from the shared endpoint declaration made
      // this generated MCP contract assertion receive undefined for both scopes.
      expect(endpoint?.properties?.workPackageId).toEqual({ type: 'string' });
    }
  }
});

test('generated dependency tools publish local aliases, scoped identity rules and stable removal', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'postApiWorkPackagesByIdCommands',
  );
  if (tool === undefined) throw new Error('Work package command tool missing');
  const commands = tool.inputSchema.properties['commands'] as {
    items: {
      anyOf: {
        description: string;
        properties: Record<
          string,
          | {
              const?: string;
              type?: string;
              enum?: string[];
              properties?: Record<string, unknown>;
              required?: string[];
            }
          | undefined
        >;
        required: string[];
      }[];
    };
  };
  for (const kind of ['addTypedDependency', 'updateTypedDependency']) {
    const arm = commands.items.anyOf.find(
      (candidate) => candidate.properties['kind']?.const === kind,
    );
    if (arm === undefined) throw new Error(`Missing ${kind}`);
    expect(arm.description).toContain('workPackageId');
    expect(arm.description).toContain('workItemRef');
    for (const side of ['predecessor', 'successor']) {
      const endpoint = arm.properties[side];
      expect(endpoint?.properties?.['scope']).toEqual({
        enum: ['descendant-step', 'node', 'whole'],
      });
      expect(endpoint?.properties?.['workItemRef']).toEqual({ type: 'string' });
      expect(endpoint?.required).toEqual(['scope']);
    }
  }
  const remove = commands.items.anyOf.find(
    (candidate) => candidate.properties['kind']?.const === 'removeTypedDependency',
  );
  expect(remove?.required).toEqual(['dependencyId', 'kind']);
  expect(remove?.properties['dependencyId']).toEqual({ type: 'string' });
  for (const kind of ['addDependency', 'removeDependency']) {
    const legacy = commands.items.anyOf.find(
      (candidate) => candidate.properties['kind']?.const === kind,
    );
    expect(legacy?.properties['predecessorRef']).toEqual({ type: 'string' });
  }
});

test('required exclusion drift remains a failure when operational routes are absent', () => {
  const document = documentFromShapes(httpShapes);
  for (const path of Object.keys(document.paths))
    if (path.startsWith('/internal/')) Reflect.deleteProperty(document.paths, path);
  expect(() => toolsFromDocument(document)).toThrow('exclusion list');
});

test('keeps browser organization selection out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  expect(names).not.toContain('getApiOrganizationMemberships');
  expect(names).not.toContain('postApiOrganizationActive');
  expect(names).not.toContain('getApiOrganizationActive');
});

test('keeps grant administration out of the generated MCP tools', () => {
  // Proof: with `/api/organization/grants` and its `/*` dropped from
  // `EXCLUDED_PATHS`, this failed with getApiOrganizationGrants offered as a
  // tool; watched 2026-11-30.
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationGrants',
    'postApiOrganizationGrants',
    'deleteApiOrganizationGrantsById',
  ])
    expect(names).not.toContain(operation);
});

test('keeps provisioning-token administration out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationProvisioningTokens',
    'postApiOrganizationProvisioningTokens',
    'postApiOrganizationProvisioningTokensByIdRotate',
    'deleteApiOrganizationProvisioningTokensById',
  ])
    expect(names).not.toContain(operation);
});

test('keeps machine credential administration out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationMachine-credentials',
    'postApiOrganizationMachine-credentials',
    'postApiOrganizationMachine-credentialsByIdRotate',
    'deleteApiOrganizationMachine-credentialsById',
  ])
    expect(names).not.toContain(operation);
});

test('keeps agent pool administration out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationAgent-pools',
    'postApiOrganizationAgent-pools',
    'postApiOrganizationAgent-poolsByIdRekey',
    'deleteApiOrganizationAgent-poolsById',
  ])
    expect(names).not.toContain(operation);
});

test('keeps trusted issuer administration out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationTrusted-issuers',
    'postApiOrganizationTrusted-issuers',
    'deleteApiOrganizationTrusted-issuersById',
  ])
    expect(names).not.toContain(operation);
});

test('keeps compute provider administration out of the generated MCP tools', () => {
  const names = toolsFromDocument(readDocument()).map((tool) => tool.name);
  for (const operation of [
    'getApiOrganizationCompute-providers',
    'postApiOrganizationCompute-providers',
    'patchApiOrganizationCompute-providersById',
    'deleteApiOrganizationCompute-providersById',
  ])
    expect(names).not.toContain(operation);
});

// M8: a capacity report is accepted from a machine principal alone, which `/mcp` now carries.
test('offers the capacity report as a tool', () => {
  const report = toolsFromDocument(readDocument()).find(
    (tool) =>
      tool.name === 'putApiCompute-providersByProviderIdResourcesByResourceIdCapacity-report',
  );
  expect(report?.method).toBe('put');
  expect(report?.locations).toMatchObject({ providerId: 'path', resourceId: 'path' });
});

/**
 * The covered set of `wbs-mcp-agent-surface` M8, pinned here rather than read off the tags, so
 * an untagged shape reddens this test: machine credentials, trusted issuers, provisioning
 * tokens, memberships and members, invitations, join requests, domains, SSO connections, the
 * session policy, the limits read, the capacity-mode switch, restore approvals, onboarding, and
 * compute provider administration, and agent pools (slice 8).
 */
const HUMAN_ONLY = [
  'deleteApiOrganizationAgent-poolsById',
  'deleteApiOrganizationCompute-providersById',
  'deleteApiOrganizationDomainsById',
  'deleteApiOrganizationInvitationsById',
  'deleteApiOrganizationMachine-credentialsById',
  'deleteApiOrganizationMembersByUserId',
  'deleteApiOrganizationProvisioningTokensById',
  'deleteApiOrganizationSso-connectionsById',
  'deleteApiOrganizationTrusted-issuersById',
  'getApiOnboarding',
  'getApiOrganizationAgent-pools',
  'getApiOrganizationCompute-providers',
  'getApiOrganizationDomains',
  'getApiOrganizationInvitations',
  'getApiOrganizationJoinRequests',
  'getApiOrganizationLimits',
  'getApiOrganizationMachine-credentials',
  'getApiOrganizationMembers',
  'getApiOrganizationMemberships',
  'getApiOrganizationProvisioningTokens',
  'getApiOrganizationSession-policy',
  'getApiOrganizationSso-connections',
  'getApiOrganizationTrusted-issuers',
  'patchApiOrganization',
  'patchApiOrganizationCompute-providersById',
  'patchApiOrganizationSso-connectionsById',
  'postApiOnboardingEmailChallenges',
  'postApiOnboardingEmailChallengesConfirm',
  'postApiOnboardingInvitationsAccept',
  'postApiOnboardingJoinRequests',
  'postApiOnboardingOrganizations',
  'postApiOrganizationAgent-pools',
  'postApiOrganizationAgent-poolsByIdRekey',
  'postApiOrganizationCompute-providers',
  'postApiOrganizationDomainsByIdRotate',
  'postApiOrganizationDomainsByIdVerify',
  'postApiOrganizationDomainsChallenges',
  'postApiOrganizationInvitations',
  'postApiOrganizationJoinRequestsByIdApprove',
  'postApiOrganizationJoinRequestsByIdDeny',
  'postApiOrganizationMachine-credentials',
  'postApiOrganizationMachine-credentialsByIdRotate',
  'postApiOrganizationProvisioningTokens',
  'postApiOrganizationProvisioningTokensByIdRotate',
  'postApiOrganizationSharedPeopleRestoreApprovals',
  'postApiOrganizationSso-connections',
  'postApiOrganizationTrusted-issuers',
  'putApiOrganizationSession-policy',
];

test('tags exactly the covered set humanOnly, and offers none of it as a tool', () => {
  // Proof: with `humanOnly: true` removed from `listMembers` (organization-shapes.ts), this
  // failed with getApiOrganizationMembers missing from the tagged set, as did the pinned name
  // list below with it present as a tool; watched 2026-10-28.
  expect(
    humanOnlyOperationsOf(readDocument())
      .map((operation) => operation.operationId)
      .toSorted(),
  ).toEqual(HUMAN_ONLY);
  const names = new Set(toolsFromDocument(readDocument()).map((tool) => tool.name));
  expect(HUMAN_ONLY.filter((name) => names.has(name))).toEqual([]);
});

test('refuses to start when a humanOnly shape matches no operation of the generated document', () => {
  const document = documentFromShapes(httpShapes);
  Reflect.deleteProperty(document.paths, '/api/organization/limits');
  expect(() => toolsFromDocument(document)).toThrow(
    'the humanOnly shapes GET /api/organization/limits (getApiOrganizationLimits) match no operation',
  );
});

test('pins every generated MCP operation name independently of the registry', () => {
  // Proof: removing importWorkPackage from httpShapes failed with
  // `postApiWorkPackagesImport` as the one expected-only operation.
  expect(
    toolsFromDocument(readDocument())
      .map((tool) => tool.name)
      .sort(),
  ).toEqual([
    'acquireRuntimeAuthority',
    'applyRuntimeCommands',
    'bindCatalogueStep',
    'deleteApiProjectsById',
    'deleteApiSaved-plansById',
    'deleteApiSpacesById',
    'deleteApiSpacesByIdPeopleByPersonId',
    'deleteApiSpacesByIdProjectsByProjectId',
    'deleteApiSpacesByIdTeamsByTeamId',
    'deleteApiWorkPackagesByIdCalendar-markersByMarkerId',
    'getApiExternal-systems',
    'getApiMeasures',
    'getApiOrganization',
    'getApiOrganizationResourceAuthoritiesByAuthorityId',
    'getApiOrganizationResourcesByResourceIdOccupancy',
    'getApiOrganizationSettings',
    'getApiOrganizationWorkPackage-rank',
    'getApiPeople',
    'getApiPeopleByPersonIdLoad',
    'getApiPeopleLoad',
    'getApiProjects',
    'getApiProjectsById',
    'getApiProjectsByIdSettings',
    'getApiResourceAuthoritiesByAuthorityIdCleanupRequests',
    'getApiSaved-plansById',
    'getApiServices',
    'getApiSpaces',
    'getApiSpacesById',
    'getApiSpacesByIdIn-progress',
    'getApiSpacesByIdRoll-ups',
    'getApiSpacesByIdSettings',
    'getApiTags',
    'getApiTeams',
    'getApiTimezones',
    'getApiWork-item-types',
    'getApiWorkPackageAddressesWorkPackages',
    'getApiWorkPackages',
    'getApiWorkPackagesById',
    'getApiWorkPackagesByIdAddressCandidates',
    'getApiWorkPackagesByIdAddressReferences',
    'getApiWorkPackagesByIdBudget-headroom',
    'getApiWorkPackagesByIdCalendar-markers',
    'getApiWorkPackagesByIdClaim-history',
    'getApiWorkPackagesByIdClaims',
    'getApiWorkPackagesByIdExport',
    'getApiWorkPackagesByIdHistory',
    'getApiWorkPackagesByIdPeopleByPersonIdWork',
    'getApiWorkPackagesByIdResourceUses',
    'getApiWorkPackagesByIdResourceUsesByUseIdHistory',
    'getApiWorkPackagesByIdResources',
    'getApiWorkPackagesByIdSaved-plans',
    'getApiWorkPackagesByIdSaved-plansCompare',
    'getApiWorkPackagesByIdSettings',
    'getApiWorkPackagesByIdStartable',
    'getApiWorkPackagesByIdStep-references',
    'getApiWorkPackagesByIdWork-item-rows',
    'getApiWorkPackagesByIdWork-items',
    'getApiWorkPackagesByIdWork-itemsByWorkItemId',
    'getApiWorkPackagesByIdWork-itemsByWorkItemIdRefsByRefIdDelivery',
    'getPlansBy-solutionBySlug',
    'listStepCatalogue',
    'lookupRuntimeReceipt',
    'patchApiOrganizationSettings',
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
    'postApiClaimsRenew',
    'postApiDirectoryCommands',
    'postApiOrganizationResourcesByResourceIdDirectory-capacityPreview',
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
    'postApiWorkPackagesByIdOpened',
    'postApiWorkPackagesByIdOptimizationRetry',
    'postApiWorkPackagesByIdRedo',
    'postApiWorkPackagesByIdResourceUses',
    'postApiWorkPackagesByIdResourceUsesByUseIdEvents',
    'postApiWorkPackagesByIdSaved-plans',
    'postApiWorkPackagesByIdUndo',
    'postApiWorkPackagesImport',
    'previewSpaceDeletion',
    'previewSpaceProjectRemoval',
    'previewWorkItemMove',
    'previewWorkItemTypeChange',
    'previewWorkItemTypeDeletion',
    'putApiCompute-providersByProviderIdResourcesByResourceIdCapacity-report',
    'putApiOrganizationResourceAuthoritiesByAuthorityId',
    'putApiResourceAuthoritiesByAuthorityIdAdmissions',
    'putApiResourceAuthoritiesByAuthorityIdEvents',
    'readProjectStepManifest',
    'readProjectStepUsage',
    'readProjectSteps',
    'readRuntimeState',
    'reorderCatalogueBindings',
    'retireStepDefinition',
    'unbindCatalogueStep',
  ]);
});

test('refuses a generated operation whose name was lost before MCP derivation', () => {
  const document = documentFromShapes(httpShapes);
  const operation = document.paths['/api/work-packages']?.['post'];
  if (operation === undefined) throw new Error('work package creation fixture missing');
  Reflect.deleteProperty(operation, 'operationId');
  expect(() => toolsFromDocument(document)).toThrow('no operationId');
});

test('keeps runtime dependency capability in the document and out of generated MCP tools', () => {
  const document = documentFromShapes(httpShapes);
  expect(document.paths['/api/runtime/dependency-capability']?.['get']?.operationId).toBe(
    'getDependencyCapability',
  );
  expect(toolsFromDocument(document).map((tool) => tool.name)).not.toContain(
    'getDependencyCapability',
  );
});

test('optional operational deny paths cannot become tools in external documents', () => {
  const document = documentFromShapes(httpShapes);
  document.paths['/health'] = {
    get: { operationId: 'getHealth', summary: 'Health', parameters: [], responses: {} },
  };
  document.paths['/metrics'] = {
    get: { operationId: 'getMetrics', summary: 'Metrics', parameters: [], responses: {} },
  };
  expect(toolsFromDocument(document).map((tool) => tool.name)).not.toContain('getHealth');
  expect(toolsFromDocument(document).map((tool) => tool.name)).not.toContain('getMetrics');
});

test('keeps browser current-context discovery out of generated MCP tools', () => {
  const names = toolsFromDocument(documentFromShapes(httpShapes)).map((tool) => tool.name);
  expect(names).not.toContain('getApiOrganizationActive');
});

test('generated command and startable documents expose execution prerequisites', () => {
  const document = readDocument();
  const paths = document.paths;
  if (paths === undefined) throw new Error('Generated document paths are missing');
  const serialized = JSON.stringify(paths['/api/work-packages/{id}/commands']);
  expect(serialized).toContain('prerequisites_unmet');
  expect(serialized).toContain('relationshipId');
  expect(JSON.stringify(paths['/api/work-packages/{id}/startable'])).toContain('finishBlockers');
});

test('exposes runtime admission without requiring an ordered sequence before authorization', () => {
  const tool = toolsFromDocument(readDocument()).find(
    (candidate) => candidate.name === 'putApiResourceAuthoritiesByAuthorityIdAdmissions',
  );
  expect(tool).toBeDefined();
  for (const field of [
    'authorityId',
    'eventId',
    'epoch',
    'useId',
    'incarnation',
    'observedAt',
    'reason',
    'use',
  ])
    expect(tool?.inputSchema.required).toContain(field);
  expect(tool?.inputSchema.properties).not.toHaveProperty('sequence');
});
