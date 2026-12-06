import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { documentFromShapes, httpShapes } from '@wbs/contracts';
import { expect, it } from 'bun:test';

import { type OpenApiDocument, toolsFromDocument } from './openapi-tools';

/** Control only one body in an actual emitted registry; retain its real exclusion policy. */
function deriveComposedBody(schema: unknown, parameters: readonly unknown[] = []) {
  const emitted = documentFromShapes(httpShapes),
    paths = { ...emitted.paths };
  delete paths['/api/organization/step-bindings'];
  const path = parameters.length === 0 ? '/api/composed' : '/api/composed/{id}';
  const fixture = {
    ...emitted,
    paths: {
      ...paths,
      [path]: {
        post: {
          operationId: 'composeBody',
          parameters,
          requestBody: { content: { 'application/json': { schema } } },
        },
      },
    },
  };
  // The explicit fixture controls parsed JSON at the public document boundary.
  const tools = toolsFromDocument(fixture as OpenApiDocument);
  const tool = tools.find((tool) => tool.name === 'composeBody');
  if (tool === undefined) throw new Error('controlled composition tool is absent');
  return tool;
}

it('MCP preserves root object composition constraints through the actual SDK validator', () => {
  const schema = {
    type: 'object',
    properties: {
      left: { type: 'string' },
      right: { type: 'string' },
      blocked: { type: 'boolean' },
    },
    oneOf: [{ required: ['left'] }, { required: ['right'] }],
    not: { required: ['blocked'] },
    additionalProperties: false,
  };
  const validator = new CfWorkerJsonSchemaValidator();
  const original = validator.getValidator(schema);
  expect(original({ left: 'one' }).valid).toBe(true);
  expect(original({ left: 'one', right: 'two' }).valid).toBe(false);
  expect(original({ left: 'one', blocked: true }).valid).toBe(false);
  const tool = deriveComposedBody(schema);
  const derived = validator.getValidator(tool.inputSchema as JsonSchemaType);
  expect(derived({ left: 'one' }).valid).toBe(true);
  expect(derived({ left: 'one', right: 'two' }).valid).toBe(false);
  expect(derived({ left: 'one', blocked: true }).valid).toBe(false);
});

it('MCP refuses opaque body constraints combined with flattened URL inputs', () => {
  const schema = {
    type: 'object',
    properties: { payload: { type: 'string' } },
    anyOf: [{ required: ['payload'] }],
    additionalProperties: false,
  };
  expect(() =>
    deriveComposedBody(schema, [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]),
  ).toThrow('cannot preserve body constraints alongside URL inputs');
});

it('MCP refuses a scalar alternative instead of advertising it as an object input', () => {
  expect(() =>
    deriveComposedBody({
      anyOf: [{ type: 'object', properties: { name: { type: 'string' } } }, { type: 'string' }],
    }),
  ).toThrow('no application/json object schema');
});

it('MCP detects a URL and body name collision hidden inside an object alternative', () => {
  const schema = {
    type: 'object',
    anyOf: [{ type: 'object', properties: { id: { type: 'string' } } }],
  };
  expect(() =>
    deriveComposedBody(schema, [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]),
  ).toThrow('"id" is declared as both a path input and a body input');
});

it('MCP refuses empty composition alternatives before exposing tools', () => {
  expect(() => deriveComposedBody({ type: 'object', anyOf: [] })).toThrow('empty anyOf');
});

it('preserves the generated Project settings alternatives when the path ID is flattened', () => {
  const tools = toolsFromDocument(documentFromShapes(httpShapes));
  const tool = tools.find(({ name }) => name === 'patchApiProjectsByIdSettings');
  if (tool === undefined) throw new Error('Project settings tool is absent');
  const validate = new CfWorkerJsonSchemaValidator().getValidator(
    tool.inputSchema as JsonSchemaType,
  );
  const id = 'project';
  expect(validate({ id, budgetFactor: 2 }).valid).toBe(true);
  expect(validate({ id, calendarMarkers: null }).valid).toBe(true);
  expect(validate({ id, budgetFactor: null, calendarMarkers: { remove: ['marker'] } }).valid).toBe(
    true,
  );
  expect(validate({ id }).valid).toBe(false);
  expect(validate({ calendarMarkers: null }).valid).toBe(false);
  expect(validate({ id, calendarMarkers: { remove: [1] } }).valid).toBe(false);
});

it('refuses URL flattening when alternatives differ in field validation', () => {
  const branch = (left: string, required: string) => ({
    type: 'object',
    properties: { left: { type: left }, right: { type: 'string' } },
    required: [required],
    additionalProperties: false,
  });
  expect(() =>
    deriveComposedBody({ anyOf: [branch('string', 'left'), branch('number', 'right')] }, [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]),
  ).toThrow('cannot preserve body constraints alongside URL inputs');
});

it('refuses URL flattening when matching fields contain a relative reference', () => {
  const branch = (required: string) => ({
    type: 'object',
    properties: { left: { $ref: '#/anyOf/0/properties/right' }, right: { type: 'string' } },
    required: [required],
    additionalProperties: false,
  });
  expect(() =>
    deriveComposedBody({ anyOf: [branch('left'), branch('right')] }, [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]),
  ).toThrow('cannot preserve body constraints alongside URL inputs');
});

it('refuses to project closed alternatives from a different JSON Schema dialect', () => {
  const branch = (required: string) => ({
    type: 'object',
    properties: { left: { type: 'array', items: [{ type: 'string' }] }, right: { type: 'string' } },
    required: [required],
    additionalProperties: false,
  });
  expect(() =>
    deriveComposedBody(
      {
        $schema: 'http://json-schema.org/draft-07/schema#',
        anyOf: [branch('left'), branch('right')],
      },
      [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    ),
  ).toThrow('cannot preserve body constraints alongside URL inputs');
});

it('preserves the required Work Package ID and settings alternatives', () => {
  const tools = toolsFromDocument(documentFromShapes(httpShapes));
  const tool = tools.find(({ name }) => name === 'patchApiWorkPackagesByIdSettings');
  if (tool === undefined) throw new Error('Work Package settings tool is absent');
  const validate = new CfWorkerJsonSchemaValidator().getValidator(
    tool.inputSchema as JsonSchemaType,
  );
  const id = 'package';
  expect(validate({ id, timezone: null }).valid).toBe(true);
  expect(validate({ id, calendarMarkers: { remove: ['marker'] } }).valid).toBe(true);
  expect(
    validate({ id, timezone: 'Europe/Kyiv', pertWeights: null, calendarMarkers: null }).valid,
  ).toBe(true);
  expect(validate({ id, allowedWorkItemTypes: [] }).valid).toBe(true);
  expect(validate({ id }).valid).toBe(false);
  expect(validate({ calendarMarkers: null }).valid).toBe(false);
  expect(validate({ id, timezone: 4 }).valid).toBe(false);
  expect(validate({ id, calendarMarkers: { add: [{ name: 'No date' }] } }).valid).toBe(false);
});

it('derives active Organization settings writes without a caller-supplied target', () => {
  const tool = toolsFromDocument(documentFromShapes(httpShapes)).find(
    ({ name }) => name === 'patchApiOrganizationSettings',
  );
  if (tool === undefined) throw new Error('Organization settings tool is absent');
  const validate = new CfWorkerJsonSchemaValidator().getValidator(
    tool.inputSchema as JsonSchemaType,
  );
  expect(validate({ timezone: 'Europe/Kyiv' }).valid).toBe(true);
  expect(validate({ calendarMarkers: null }).valid).toBe(true);
  expect(
    validate({
      timezone: null,
      calendarMarkers: { add: [{ date: '2026-12-08', name: 'Holiday' }] },
    }).valid,
  ).toBe(true);
  expect(validate({}).valid).toBe(false);
  expect(validate({ organizationId: 'other', calendarMarkers: null }).valid).toBe(false);
});

it('derives Space settings writes with the addressed Space ID and at least one setting', () => {
  const tool = toolsFromDocument(documentFromShapes(httpShapes)).find(
    ({ name }) => name === 'patchApiSpacesByIdSettings',
  );
  if (tool === undefined) throw new Error('Space settings tool is absent');
  const validate = new CfWorkerJsonSchemaValidator().getValidator(
    tool.inputSchema as JsonSchemaType,
  );
  const id = 'space';
  expect(validate({ id, timezone: 'Europe/Kyiv' }).valid).toBe(true);
  expect(validate({ id, calendarMarkers: null }).valid).toBe(true);
  expect(validate({ id, timezone: null, calendarMarkers: { remove: ['point'] } }).valid).toBe(true);
  expect(validate({ id }).valid).toBe(false);
  expect(validate({ calendarMarkers: null }).valid).toBe(false);
});
