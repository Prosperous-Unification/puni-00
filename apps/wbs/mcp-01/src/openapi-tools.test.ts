import { readFileSync } from 'node:fs';

import { documentFromShapes, httpShapes } from '@wbs/contracts';
import { describe, expect, it } from 'bun:test';

import type { DerivedTool, HumanOnlyOperation, OpenApiDocument } from './openapi-tools';
import {
  EXCLUDED_PATHS,
  humanOnlyOperationsOf,
  isExcluded,
  readDocument,
  toolsFromDocument,
} from './openapi-tools';

interface FixtureBodySchema {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
}
interface FixtureOperation {
  operationId?: string;
  summary?: string;
  description?: string;
  parameters?: { name?: string; in?: string; required?: boolean; schema?: unknown }[];
  requestBody?: {
    description?: string;
    content?: Record<string, { schema?: FixtureBodySchema } | undefined>;
  };
}
interface FixtureDocument {
  paths: Record<string, Record<string, FixtureOperation | undefined> | undefined>;
}

/**
 * A fresh miniature of the real document each call, so a test that mutates it
 * cannot reach the next test. It carries one member of each exclusion class,
 * because the exclusion list is checked *against* the document.
 */
const fixture = (): FixtureDocument => ({
  paths: {
    '/health': { get: { operationId: 'getHealth' } },
    '/metrics': { get: { operationId: 'getMetrics' } },
    '/api/smoke/echo': { post: { operationId: 'postApiSmokeEcho' } },
    '/api/organization/memberships': { get: { operationId: 'getApiOrganizationMemberships' } },
    '/api/organization/active': { post: { operationId: 'postApiOrganizationActive' } },
    '/api/organization/grants': { post: { operationId: 'postApiOrganizationGrants' } },
    '/api/organization/grants/{id}': { delete: { operationId: 'deleteApiOrganizationGrantsById' } },
    '/api/auth/login': { post: { operationId: 'postApiAuthLogin' } },
    '/internal/forward': { post: { operationId: 'postInternalForward' } },
    '/api/work-packages/': {
      get: {
        operationId: 'getApiWorkPackages',
        parameters: [{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }],
      },
    },
    '/api/work-packages/{id}': {
      get: {
        operationId: 'getApiWorkPackagesById',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      },
    },
    '/api/work-packages/{id}/bands/{stepId}': {
      put: {
        operationId: 'putBand',
        summary: 'Set a band',
        description: 'Bands are derived downstream.',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'stepId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          description: 'The schema here is documentation, not validation.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['floor'],
                properties: { floor: { type: 'number' }, label: { type: 'string' } },
              },
            },
          },
        },
      },
    },
  },
});

/** The fixture's own `humanOnly` policy: its one administration route. */
const FIXTURE_HUMAN_ONLY: readonly HumanOnlyOperation[] = [
  {
    method: 'get',
    path: '/api/organization/memberships',
    operationId: 'getApiOrganizationMemberships',
  },
];

/** {@link toolsFromDocument} on a fixture, under the fixture's policy. */
const derive = (document: OpenApiDocument): DerivedTool[] =>
  toolsFromDocument(document, FIXTURE_HUMAN_ONLY);

const byName = (tools: DerivedTool[], name: string): DerivedTool => {
  const tool = tools.find((candidate) => candidate.name === name);
  if (tool === undefined) throw new Error(`no tool named ${name} was derived`);
  return tool;
};

describe('toolsFromDocument, on a fixture document', () => {
  it('names each tool after its operationId and keeps its method and path', () => {
    const band = byName(derive(fixture()), 'putBand');
    expect(band.method).toBe('put');
    expect(band.path).toBe('/api/work-packages/{id}/bands/{stepId}');
    expect(band.description).toContain('Set a band');
    expect(band.description).toContain('Bands are derived downstream.');
  });

  // Watched red for task 2.1. Synthesise a name from the path instead of
  // throwing — `${method}${path.replaceAll('/', '')}` or anything like it — and
  // this test must fail. Two paths that collapse to one synthesised name leave
  // one tool silently shadowing the other.
  it('throws on an operation with no operationId rather than synthesising one', () => {
    const document = fixture();
    delete document.paths['/api/work-packages/{id}']?.['get']?.operationId;
    expect(() => derive(document)).toThrow(/GET \/api\/work-packages\/\{id\} has no operationId/);
  });

  it('emits no tool for any of D1’s three exclusion classes', () => {
    const names = derive(fixture()).map((tool) => tool.name);
    expect(names).not.toContain('getHealth');
    expect(names).not.toContain('getMetrics');
    expect(names).not.toContain('postApiSmokeEcho');
    expect(names).not.toContain('postApiAuthLogin');
    expect(names).not.toContain('postInternalForward');
    expect(names).not.toContain('getApiOrganizationMemberships');
    expect(names).not.toContain('postApiOrganizationActive');
    expect(names).not.toContain('postApiOrganizationGrants');
    expect(names).not.toContain('deleteApiOrganizationGrantsById');
    expect([...names].sort()).toEqual(['getApiWorkPackages', 'getApiWorkPackagesById', 'putBand']);
  });

  // Watched red for task 2.3. Drop the stale check and this passes with an
  // exclusion list that has quietly stopped excluding anything — which is how a
  // renamed `/internal/*` route reappears as a callable tool.
  it('throws when an exclusion entry matches nothing in the document', () => {
    const document = fixture();
    delete document.paths['/internal/forward'];
    expect(() => derive(document)).toThrow('exclusion list names');
  });

  it('excludes a whole prefix, not just the path that was named', () => {
    const document = fixture();
    document.paths['/internal/resume'] = { post: { operationId: 'postInternalResume' } };
    expect(derive(document).map((tool) => tool.name)).not.toContain('postInternalResume');
  });

  // Task 2.4's other half: a route the document gained must appear, not be
  // filtered by anything this module keeps to itself.
  it('emits a route the document gained rather than filtering it silently', () => {
    const document = fixture();
    document.paths['/api/invented'] = { get: { operationId: 'getApiInvented' } };
    expect(derive(document).map((tool) => tool.name)).toContain('getApiInvented');
  });

  it('merges body properties with path parameters and keeps both sides required', () => {
    const band = byName(derive(fixture()), 'putBand');
    expect(Object.keys(band.inputSchema.properties).sort()).toEqual([
      'floor',
      'id',
      'label',
      'stepId',
    ]);
    expect([...(band.inputSchema.required ?? [])].sort()).toEqual(['floor', 'id', 'stepId']);
    expect(band.locations).toEqual({ id: 'path', stepId: 'path', floor: 'body', label: 'body' });
    expect(band.inputSchema.properties['floor']).toEqual({ type: 'number' });
    expect(band.inputSchema.additionalProperties).toBe(false);
  });

  it('leaves an optional query parameter optional', () => {
    const list = byName(derive(fixture()), 'getApiWorkPackages');
    expect(list.locations).toEqual({ q: 'query' });
    expect(list.inputSchema.required).toBeUndefined();
  });

  it('refuses a parameter it cannot send instead of dropping it', () => {
    const document = fixture();
    document.paths['/api/work-packages/{id}']?.['get']?.parameters?.push({
      name: 'x-tenant',
      in: 'header',
      schema: { type: 'string' },
    });
    expect(() => derive(document)).toThrow(/"x-tenant" in "header"/);
  });

  it('refuses a name claimed by both a parameter and a body property', () => {
    const document = fixture();
    const body = document.paths['/api/work-packages/{id}/bands/{stepId}']?.['put']?.requestBody;
    const properties = body?.content?.['application/json']?.schema?.properties;
    if (properties === undefined) throw new Error('the fixture lost its body schema');
    properties['id'] = { type: 'string' };
    expect(() => derive(document)).toThrow(
      /"id" is declared as both a path input and a body input/,
    );
  });

  it('passes a request body’s own description through unedited (D8)', () => {
    expect(byName(derive(fixture()), 'putBand').description).toContain(
      'The schema here is documentation, not validation.',
    );
  });

  it('says so when the document carries no prose, rather than inventing any', () => {
    expect(byName(derive(fixture()), 'getApiWorkPackagesById').description).toBe(
      'GET /api/work-packages/{id} — the OpenAPI document carries no prose for this operation.',
    );
  });

  it('refuses a document with no paths', () => {
    expect(() => derive({})).toThrow(/no paths/);
  });

  // M8: an untagged administration route is a tool like any other, which is what the tag is for.
  it('offers an untagged route as a tool', () => {
    expect(toolsFromDocument(fixture(), []).map((tool) => tool.name)).toContain(
      'getApiOrganizationMemberships',
    );
  });

  it('refuses to start when a humanOnly shape matches no operation', () => {
    const document = fixture();
    delete document.paths['/api/organization/memberships'];
    expect(() => derive(document)).toThrow(
      'the humanOnly shapes GET /api/organization/memberships (getApiOrganizationMemberships) match no operation',
    );
  });

  // A tag names a method too: the same path under another method is not the tagged route.
  it('refuses a humanOnly shape whose method the document serves under no such path', () => {
    const document = fixture();
    document.paths['/api/organization/memberships'] = {
      post: { operationId: 'getApiOrganizationMemberships' },
    };
    expect(() => derive(document)).toThrow('match no operation');
  });
});

describe('toolsFromDocument, on the generated document', () => {
  const document = readDocument();
  const tools = toolsFromDocument(document);

  it('derives the current scoped move tool independently of the retained creation-document epoch', () => {
    const derived = toolsFromDocument(documentFromShapes(httpShapes));
    const moved = byName(derived, 'postApiWorkPackagesByIdMove');
    expect({ name: moved.name, method: moved.method, path: moved.path }).toEqual({
      name: 'postApiWorkPackagesByIdMove',
      method: 'post',
      path: '/api/work-packages/{id}/move',
    });
    expect(moved.inputSchema.properties).toEqual({
      id: { type: 'string', minLength: 1 },
      projectId: { type: 'string', minLength: 1 },
      dryRun: { type: 'boolean' },
      expectedSourceProjectId: { type: 'string', minLength: 1 },
    });
    expect(moved.inputSchema.required).toEqual(['id', 'projectId']);
    expect(moved.inputSchema.additionalProperties).toBe(false);
  });

  it('offers five engagement-project CRUD tools with optional first-package creation', () => {
    expect(
      tools
        .filter((tool) => tool.path === '/api/projects' || tool.path === '/api/projects/{id}')
        .map(({ name, method, path }) => ({ name, method, path })),
    ).toEqual([
      { name: 'postApiProjects', method: 'post', path: '/api/projects' },
      { name: 'getApiProjects', method: 'get', path: '/api/projects' },
      { name: 'getApiProjectsById', method: 'get', path: '/api/projects/{id}' },
      { name: 'patchApiProjectsById', method: 'patch', path: '/api/projects/{id}' },
      { name: 'deleteApiProjectsById', method: 'delete', path: '/api/projects/{id}' },
    ]);
    const creation = byName(tools, 'postApiProjects');
    expect(creation.inputSchema.properties).toEqual({
      name: { type: 'string', minLength: 1 },
      workPackage: {
        type: 'object',
        properties: { name: { type: 'string', minLength: 1 } },
        required: ['name'],
        additionalProperties: false,
      },
    });
    expect(creation.inputSchema.required).toEqual(['name']);
    expect(creation.inputSchema.additionalProperties).toBe(false);
  });
  it('publishes the separate engagement-project settings read and write tools', () => {
    expect(
      tools
        .filter((tool) => tool.path === '/api/projects/{id}/settings')
        .map(({ name, method, path }) => ({ name, method, path })),
    ).toEqual([
      { name: 'getApiProjectsByIdSettings', method: 'get', path: '/api/projects/{id}/settings' },
      {
        name: 'patchApiProjectsByIdSettings',
        method: 'patch',
        path: '/api/projects/{id}/settings',
      },
    ]);
    for (const name of ['getApiProjectsByIdSettings', 'patchApiProjectsByIdSettings']) {
      expect(byName(tools, name).locations['id']).toBe('path');
      expect(byName(tools, name).inputSchema.required).toContain('id');
    }
  });
  it('documents backend grant issuance while keeping it out of MCP tools', () => {
    expect(document.paths).toHaveProperty(
      ['/internal/mcp/machine-grants', 'post', 'operationId'],
      'postInternalMcpMachineGrants',
    );
    expect(tools.map(({ name }) => name)).not.toContain('postInternalMcpMachineGrants');
  });

  /**
   * The drift test (task 2.4). The expected side is walked here, separately from
   * the derivation, so the two can disagree: a route added to be-01 and
   * regenerated into `openapi.json` lands in this set and must land in the
   * generated one too.
   */
  it('derives exactly one tool per non-excluded operation in the document', () => {
    const expected = Object.entries(document.paths ?? {})
      .flatMap(([path, item]) =>
        Object.values(item ?? {}).map((operation) =>
          isExcluded(path) ||
          humanOnlyOperationsOf(document).some(
            (tagged) => tagged.operationId === operation?.operationId,
          )
            ? undefined
            : operation?.operationId,
        ),
      )
      .filter((id): id is string => id !== undefined);

    expect(tools.map((tool) => tool.name).sort()).toEqual([...expected].sort());
  });

  it('tells a raw HTTP agent to heartbeat with no body and no query string', () => {
    // Proof: dropping the sentence from the renewClaimLeases summary made this
    // production-generated description miss it (watched 2026-10-24).
    expect(byName(tools, 'postApiClaimsRenew').description).toContain(
      'Send no request body (not even {}) and no query string',
    );
  });

  it('requires a Project destination when creating a Work Package', () => {
    // Proof: making projectId optional in the create descriptor removed it from this generated tool's required fields.
    const create = byName(tools, 'postApiWorkPackages');
    expect(create.inputSchema.properties['projectId']).toMatchObject({
      type: 'string',
      minLength: 1,
    });
    expect([...(create.inputSchema.required ?? [])].sort()).toEqual(['name', 'projectId']);
  });

  it('exposes the import document tool', () => {
    // Proof: removing importWorkPackage from httpShapes made this production-generated
    // lookup throw `no tool named postApiWorkPackagesImport was derived`.
    const importDocument = byName(tools, 'postApiWorkPackagesImport');
    expect(importDocument.method).toBe('post');
    expect(importDocument.path).toBe('/api/work-packages/import');
    expect(importDocument.inputSchema).toMatchObject({
      type: 'object',
      properties: { projectId: { type: 'string', minLength: 1 }, document: {} },
      additionalProperties: false,
    });
    expect([...(importDocument.inputSchema.required ?? [])].sort()).toEqual([
      'document',
      'projectId',
    ]);
    expect(JSON.stringify(importDocument.inputSchema)).not.toContain('"$ref"');
    expect(EXCLUDED_PATHS).toHaveLength(6);
  });

  it('never offers the sign-in method list as a tool', () => {
    expect(tools.map((tool) => tool.name)).not.toContain('getApiAuthMethods');
    expect(tools.filter((tool) => tool.path.startsWith('/api/auth/'))).toHaveLength(0);
  });

  it('offers batches, not single writes (plan-commands)', () => {
    // Proof: `/api/work-items/*` dropped from `EXCLUDED_PATHS`, this failed on
    // `expected [] to have a length of 0` with sixteen names in it. Watched,
    // 2026-08-29.
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('postApiWorkPackagesByIdCommands');
    expect(names).toContain('postApiDirectoryCommands');
    expect(names).toContain('previewWorkItemTypeDeletion');
    expect(tools.filter((tool) => tool.path.startsWith('/api/work-items/'))).toHaveLength(0);
    for (const single of [
      'postApiWorkPackagesByIdWork-items',
      'postApiTeams',
      'patchApiTeamsById',
      'deleteApiTeamsById',
      'postApiPeople',
      'postApiTags',
      'postApiServices',
      'putApiWorkPackagesByIdTeamsByTeamIdCapacity',
      'putApiWorkPackagesByIdPriority-bands',
      'postApiWorkPackagesByIdFreeze',
    ]) {
      expect(names).not.toContain(single);
    }
    // The reads that share a path with an excluded write are still here.
    expect(names).toContain('getApiWorkPackagesByIdWork-items');
    expect(names).toContain('getApiTeams');
  });

  it('describes every command kind in the commands tool, so a model needs no other document', () => {
    const commands = byName(tools, 'postApiWorkPackagesByIdCommands');
    const list = commands.inputSchema.properties['commands'] as {
      items: {
        anyOf: {
          description: string;
          properties: { kind: { const: string }; stepNodeId?: { type: string } };
          required?: string[];
        }[];
      };
    };
    const estimate = list.items.anyOf.find(
      ({ properties }) => properties.kind.const === 'setEstimate',
    );
    expect(estimate?.properties.stepNodeId?.type).toBe('string');
    expect(estimate?.required).not.toContain('stepId');
    expect(estimate?.description).toContain('stepNodeId');
    // **33 to 36 with `work-item-types`**: `createWorkItemType`,
    // `patchWorkItemType` and `deleteWorkItemType`, the same trio every other
    // directory vocabulary carries. The count is pinned rather than derived so a
    // command kind cannot arrive in be-01 without a model being told about it —
    // which is precisely what this red is, arriving from a change gated on
    // `-p be-01`.
    //
    // **36 to 37 with `arrange-by-schedule`**: `arrangeBySchedule`, and this
    // pin caught it exactly as its paragraph above promises — the change was
    // run against `domain`, `core`, `contracts`, `store-sqlite`, `store-memory`
    // and `be-01`, and `mcp-01` was the work package that noticed. Its `describe`
    // reads "Put every sibling group in the order its bars start.", which is
    // what the loop below is checking is there to read.
    const expectedKinds = [
      'createWorkItem',
      'patchWorkItem',
      'moveWorkItem',
      'duplicateWorkItem',
      'deleteWorkItem',
      'setEstimate',
      'clearEstimate',
      'setActual',
      'clearActual',
      'setProgress',
      'clearProgress',
      'startAttempt',
      'endAttempt',
      'removeAttempt',
      'setStatus',
      'setStepBlocked',
      'setMeasure',
      'clearMeasure',
      'setMeasureEstimate',
      'clearMeasureEstimate',
      'setBudget',
      'clearBudget',
      'setAssignee',
      // `wbs-resources` R7: one more batch kind; the tool count does not move for it.
      'assignSubtree',
      // `wbs-team-claims`: the batch tool carries both; the tool count does not move.
      'claimWorkItem',
      'releaseWorkItem',
      'addDependency',
      'removeDependency',
      'addTypedDependency',
      'updateTypedDependency',
      'removeTypedDependency',
      'arrangeBySchedule',
      'freezeWorkPackage',
      'unfreezeWorkPackage',
      'unfreezeWorkItem',
      'setCapacity',
      // `wbs-resources`: the batch tool carries the five resource kinds; the
      // work package resource read is the one tool the change adds.
      'setResourceCapacity',
      'setDemand',
      'setStepAllowance',
      'setPriorityBands',
      'createTeam',
      'patchTeam',
      'deleteTeam',
      'createPerson',
      'patchPerson',
      'deletePerson',
      'createTag',
      'patchTag',
      'deleteTag',
      'createService',
      'patchService',
      'deleteService',
      'createWorkItemType',
      'patchWorkItemType',
      'deleteWorkItemType',
      'createResource',
      'patchResource',
      'deleteResource',
      // `wbs-shared-occupancy`: the organization's units of a shared resource.
      'setDirectoryCapacity',
      'createMeasure',
      'patchMeasure',
      'deleteMeasure',
    ];
    const emittedKinds = list.items.anyOf.map((variant) => variant.properties.kind.const);
    const emittedCounts = Object.fromEntries(
      expectedKinds.map((kind) => [
        kind,
        emittedKinds.filter((emitted) => emitted === kind).length,
      ]),
    );
    const expectedCounts = Object.fromEntries(expectedKinds.map((kind) => [kind, 1]));
    // Proof: substituting createTeam for the production clearMeasure discriminator kept 37 arms but failed with clearMeasure 0 and createTeam 2.
    expect(emittedCounts).toEqual(expectedCounts);
    // Proof: removing the production clearMeasure definition failed this generated-input assertion with clearMeasure omitted.
    expect(new Set(emittedKinds)).toEqual(new Set(expectedKinds));
    expect(emittedKinds).toHaveLength(expectedKinds.length);
    const createWorkItem = list.items.anyOf.find(
      (variant) => variant.properties.kind.const === 'createWorkItem',
    );
    if (createWorkItem === undefined) throw new Error('createWorkItem tool input missing');
    // Proof: emptying createWorkItem's production description failed here with received length 0.
    expect(createWorkItem.description.length).toBeGreaterThan(10);
    for (const variant of list.items.anyOf) {
      expect(variant.description.length).toBeGreaterThan(10);
      expect(typeof variant.properties.kind.const).toBe('string');
    }
  });

  it('tells a model a work item takes one type, and declares the refusal it gets otherwise', () => {
    // WBS 010.4.10: the list shapes stay, so the schema alone would still
    // invite several types; the description and the declared 400 are what say
    // otherwise to a model calling this tool.
    const commands = byName(tools, 'postApiWorkPackagesByIdCommands');
    const list = commands.inputSchema.properties['commands'] as {
      items: { anyOf: { description: string; properties: { kind: { const: string } } }[] };
    };
    const patch = list.items.anyOf.find(
      (variant) => variant.properties.kind.const === 'patchWorkItem',
    );
    if (patch === undefined) throw new Error('patchWorkItem tool input missing');
    // Proof: the production patchWorkItem description put back to its one-line
    // form failed here without `work_item_takes_one_type`. Watched 2026-09-27.
    expect(patch.description).toContain('at most one type');
    expect(patch.description).toContain('work_item_takes_one_type');
    // The derived operation type omits responses; the generated document has them.
    const pathItem = document.paths?.['/api/work-packages/{id}/commands'] as
      { post?: { responses?: Record<string, unknown> } } | undefined;
    const responses = pathItem?.post?.responses;
    // Proof: with only the runtime 400 arm removed this still passed, the parser
    // arm declaring the same code; with both arms removed from work-item-shapes.ts
    // it failed here on the missing code. Watched 2026-09-27.
    expect(JSON.stringify(responses?.['400'])).toContain('work_item_takes_one_type');
  });

  it("tells a model a claim or release naming no person is the agent's own, and declares person_required", () => {
    const commands = byName(tools, 'postApiWorkPackagesByIdCommands');
    const list = commands.inputSchema.properties['commands'] as {
      items: { anyOf: { description: string; properties: { kind: { const: string } } }[] };
    };
    for (const kind of ['claimWorkItem', 'releaseWorkItem']) {
      const variant = list.items.anyOf.find(({ properties }) => properties.kind.const === kind);
      if (variant === undefined) throw new Error(`${kind} tool input missing`);
      // Proof: with definitions.ts put back to its earlier claim and release
      // descriptions, this failed on claimWorkItem's missing `own person`;
      // watched 2026-10-26.
      expect(variant.description).toContain('calling agent’s own person');
      expect(variant.description).toContain('machine credential');
      expect(variant.description).toContain('MCP agent consent');
      expect(variant.description).toContain(
        'a caller acting as its account (browser or MCP session without an agent, upstream token) must name one, else person_required',
      );
    }
    const pathItem = document.paths?.['/api/work-packages/{id}/commands'] as
      { post?: { responses?: Record<string, unknown> } } | undefined;
    // Proof: with `person_required` removed from the batch 400 arm in
    // work-item-shapes.ts this failed on the missing code; watched 2026-10-26.
    expect(JSON.stringify(pathItem?.post?.responses?.['400'])).toContain('person_required');
  });

  it('derives the timezone list read and the attempt commands by step node ID', () => {
    // `step-node-attempts` D3: Settings and a model read the zones the server accepts.
    const timezones = byName(tools, 'getApiTimezones');
    expect([timezones.method, timezones.path]).toEqual(['get', '/api/timezones']);
    const commands = byName(tools, 'postApiWorkPackagesByIdCommands');
    const list = commands.inputSchema.properties['commands'] as {
      items: {
        anyOf: { properties: { kind: { const: string }; stepNodeId?: { type: string } } }[];
      };
    };
    for (const kind of ['startAttempt', 'endAttempt', 'removeAttempt']) {
      const arm = list.items.anyOf.find((variant) => variant.properties.kind.const === kind);
      expect([kind, arm?.properties.stepNodeId?.type]).toEqual([kind, 'string']);
    }
  });

  it('derives a path-parameter-only read the way the document declares it', () => {
    const workItem = byName(tools, 'getApiWorkPackagesByIdWork-itemsByWorkItemId');
    expect(workItem.method).toBe('get');
    expect(workItem.path).toBe('/api/work-packages/{id}/work-items/{workItemId}');
    expect(workItem.inputSchema).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, workItemId: { type: 'string' } },
      required: ['id', 'workItemId'],
      additionalProperties: false,
    });
  });

  it('keeps the whole-tree read callable with its id alone, full=true optional', () => {
    const workItems = byName(tools, 'getApiWorkPackagesByIdWork-items');
    expect(workItems.path).toBe('/api/work-packages/{id}/work-items');
    expect(workItems.inputSchema).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, full: { const: 'true' } },
      required: ['id'],
      additionalProperties: false,
    });
  });

  it('carries node resource constraints through generated read descriptors for MCP', () => {
    for (const path of [
      '/api/work-packages/{id}/work-items',
      '/api/work-packages/{id}/work-items/{workItemId}',
      '/api/work-packages/{id}/work-item-rows',
    ]) {
      const operation = document.paths?.[path]?.['get'] as { responses?: unknown } | undefined;
      const serialized = JSON.stringify(operation?.responses);
      expect(serialized).toContain('nodeResources');
      expect(serialized).toContain('fromStepId');
      expect(serialized).toContain('fromWorkItemId');
    }
    const rows = byName(tools, 'getApiWorkPackagesByIdWork-item-rows');
    expect(rows.inputSchema.properties).toHaveProperty('fields');
  });

  it('derives the work-item page with every filter optional', () => {
    const rows = byName(tools, 'getApiWorkPackagesByIdWork-item-rows');
    expect(rows.path).toBe('/api/work-packages/{id}/work-item-rows');
    expect(rows.inputSchema.required).toEqual(['id']);
    expect(Object.keys(rows.inputSchema.properties).sort()).toEqual([
      'cursor',
      'depth',
      'fields',
      'id',
      'limit',
      'parentId',
      'q',
      'status',
      'updatedSince',
    ]);
  });

  it('exposes revision-bound step resolution as a read tool', () => {
    const resolve = byName(tools, 'getApiWorkPackagesByIdStep-references');
    expect(resolve.method).toBe('get');
    expect(resolve.path).toBe('/api/work-packages/{id}/step-references');
    expect(resolve.inputSchema.required).toEqual(['id', 'reference', 'revision']);
  });

  it('derives a write with path parameters and a body from both sides', () => {
    const values = byName(tools, 'patchWorkPackageStepValues');
    expect(values.method).toBe('patch');
    expect(Object.keys(values.inputSchema.properties).sort()).toEqual([
      'allowanceBps',
      'estimateUnit',
      'id',
      'stepId',
    ]);
    expect([...(values.inputSchema.required ?? [])].sort()).toEqual(['id', 'stepId']);
    expect(values.locations).toEqual({
      id: 'path',
      stepId: 'path',
      estimateUnit: 'body',
      allowanceBps: 'body',
    });
    expect(values.inputSchema.properties['estimateUnit']).toEqual({
      enum: ['minutes', 'workdays'],
    });
    expect(byName(tools, 'postApiWorkPackagesByIdCommands').description).toContain('all or none');
  });

  it('derives bodyless person and service-team membership tools with required path identities', () => {
    for (const method of ['post', 'delete'] as const)
      for (const [kind, parameter, suffix] of [
        ['people', 'personId', 'PeopleByPersonId'],
        ['teams', 'teamId', 'TeamsByTeamId'],
      ] as const) {
        const membership = byName(tools, method + 'ApiSpacesById' + suffix);
        expect(membership.method).toBe(method);
        expect(membership.path).toBe('/api/spaces/{id}/' + kind + '/{' + parameter + '}');
        expect(membership.locations).toEqual({ id: 'path', [parameter]: 'path' });
        expect(Object.keys(membership.inputSchema.properties).sort()).toEqual(
          ['id', parameter].sort(),
        );
        expect([...(membership.inputSchema.required ?? [])].sort()).toEqual(
          ['id', parameter].sort(),
        );
        expect(membership.inputSchema.additionalProperties).toBe(false);
      }
  });

  it('keeps the history filters optional and in the query string', () => {
    const history = byName(tools, 'getApiWorkPackagesByIdHistory');
    expect(history.locations).toEqual({ id: 'path', workItemId: 'query', kind: 'query' });
    expect(history.inputSchema.required).toEqual(['id']);
  });

  it('gives every tool a name the MCP protocol accepts and a description', () => {
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,128}$/);
      expect(tool.description.length).toBeGreaterThan(0);
    }
  });
});

/**
 * The README against the tools it documents.
 *
 * `apps/wbs/mcp-01/README.md` is the list a person reads before writing a client,
 * and it is on disk rather than derived, so nothing but this stops it drifting
 * from `openapi.json`. `steps-not-phases` renamed both a tool and a command
 * field, which is exactly the drift this catches.
 */
describe('the README names the tools that exist', () => {
  const tools = toolsFromDocument(readDocument());
  const readme = readFileSync(new URL('../README.md', import.meta.url).pathname, 'utf8');

  it('names no tool the document does not derive', () => {
    const named = [...readme.matchAll(/\b(?:get|post|patch|put|delete)Api[A-Za-z-]+\b/g)].map(
      (found) => found[0],
    );
    // Non-vacuous: the README does name tools, so an empty intersection below
    // would be a regex that stopped matching rather than a document that agrees.
    expect(named.length).toBeGreaterThan(0);

    const derived = new Set(tools.map((tool) => tool.name));
    expect(named.filter((name) => !derived.has(name))).toEqual([]);

    /*
      And the prose beside the names, which no schema checks. The README
      describes the tool set in words — "the work package and step routes" — and a
      sentence is where a rename survives a green gate.

      Proof: that clause spelled back to "the work package and role routes". This
      failed on `expect(received).not.toMatch(expected)` with
      `Received: "…undo, redo, the workPackage and role routes, the export…"`.
      Watched 2026-08-29.
    */
    expect(readme).not.toMatch(/\b(phase|phases|role|roles)\b/i);
  });

  it('counts them the same way the document does', () => {
    /*
      The README said "Twenty tools in all" while this file asserted 22 — a
      figure nobody could see was wrong, in the one document a person reads
      before writing a client. The names were already checked above and the
      count was not, so two tools could be added and the sentence stay put.

      Proof: the README's "22 tools in all" spelled back to "Twenty tools in
      all". This failed on `expect(received).not.toBeNull()` — the digits are
      what makes the claim checkable, so writing the number as a word is itself
      the drift. With "20 tools in all" it failed on
      `expect(received).toBe(expected) · Expected: 22 · Received: 20`.
      Watched 2026-09-02.
    */
    const claimed = /\b(\d+) tools in all\b/.exec(readme);
    expect(claimed).not.toBeNull();
    expect(Number(claimed?.[1])).toBe(tools.length);
  });

  it('spells the example batch in the fields the commands tool declares', () => {
    /*
      Proof: `"stepId"` in the README's `setEstimate` example spelled back to
      `"roleId"` — the drift `steps-not-phases` would have left behind. This
      failed on `expect(received).toEqual(expected) … + [ "setEstimate.roleId" ]`.
      Watched 2026-08-29.
    */
    const fenced = /```json\n([\s\S]*?)```/.exec(readme)?.[1];
    if (fenced === undefined) throw new Error('the README has no json example to check');
    const example = JSON.parse(fenced) as { commands: Record<string, unknown>[] };

    const variants = (
      byName(tools, 'postApiWorkPackagesByIdCommands').inputSchema.properties['commands'] as {
        items: { anyOf: { properties: Record<string, unknown> & { kind: { const: string } } }[] };
      }
    ).items.anyOf;

    const undeclared: string[] = [];
    for (const command of example.commands) {
      const kind = command['kind'];
      const variant = variants.find((each) => each.properties.kind.const === kind);
      if (variant === undefined) {
        undeclared.push(`${String(kind)} is not a command kind`);
        continue;
      }
      for (const field of Object.keys(command)) {
        // `…Ref` names something an earlier command in the same batch created;
        // it stands in for the `…Id` the variant declares, which is why the
        // variant carries both.
        if (!(field in variant.properties)) undeclared.push(`${String(kind)}.${field}`);
      }
    }

    expect(undeclared).toEqual([]);
    // Non-vacuous: the example really was read and really was matched to
    // variants, so an empty list is agreement rather than an empty loop.
    expect(example.commands.length).toBeGreaterThan(2);
    expect(example.commands.some((command) => command['kind'] === 'setEstimate')).toBe(true);
  });
});

describe('readDocument', () => {
  it('names the path it could not read', () => {
    expect(() => readDocument('/nowhere/openapi.json')).toThrow(
      /cannot read the OpenAPI document at \/nowhere\/openapi\.json/,
    );
  });
});
