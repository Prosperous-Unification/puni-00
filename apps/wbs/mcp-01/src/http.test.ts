import {
  JSONRPCResultResponseSchema,
  ListToolsResultSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'bun:test';

import type { McpConfig } from './config';
import { healthResponse, mcpFetchHandler, mcpHttpResponse, oauthMetadataResponse } from './http';
import { readDocument, toolsFromDocument } from './openapi-tools';
import { createServer } from './server';

describe('healthResponse', () => {
  // Proof: deleting any probe branch made its expected response undefined.
  it('exposes liveness, readiness, and ALB readiness separately', async () => {
    for (const path of ['/health/liveness', '/health/readiness', '/health/alb-readiness']) {
      const response = healthResponse(new URL(`https://mcp.example${path}`));
      expect(response?.status).toBe(200);
      expect(await response?.json()).toEqual({ status: 'ok' });
    }
    expect(healthResponse(new URL('https://mcp.example/mcp'))).toBeUndefined();
  });
});

const CONFIG: McpConfig = {
  MCP_AUTH_MODE: 'standalone',
  WBS_API_URL: 'https://dev.wbs.bulletpoints.club',
  MCP_PUBLIC_URL: 'https://dev.wbs.bulletpoints.club/mcp',
  MCP_TRUSTED_PROXY_HOPS: 1,
};

const unusedUnexpectedToolFailureReporter = () => ({
  sentence: 'unused test disclosure',
  occurrenceId: 'UNUSED_TEST',
});

describe('oauthMetadataResponse', () => {
  // Proof: removing either metadata route makes the corresponding response
  // undefined, so an MCP client cannot discover the authorization flow.
  it('publishes RFC 9728 protected-resource metadata at the MCP discovery path', async () => {
    const response = oauthMetadataResponse(
      new URL('https://dev.wbs.bulletpoints.club/.well-known/oauth-protected-resource'),
      CONFIG,
    );

    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({
      resource: 'https://dev.wbs.bulletpoints.club/mcp',
      authorization_servers: ['https://dev.wbs.bulletpoints.club/mcp/oauth'],
      bearer_methods_supported: ['header'],
      scopes_supported: ['wbs:read', 'wbs:write', 'wbs:editor'],
    });
  });

  it('publishes RFC 8414 metadata for a PKCE authorization-code server', async () => {
    const response = oauthMetadataResponse(
      new URL('https://dev.wbs.bulletpoints.club/.well-known/oauth-authorization-server/mcp/oauth'),
      CONFIG,
    );

    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({
      issuer: 'https://dev.wbs.bulletpoints.club/mcp/oauth',
      authorization_endpoint: 'https://dev.wbs.bulletpoints.club/mcp/oauth/authorize',
      token_endpoint: 'https://dev.wbs.bulletpoints.club/mcp/oauth/token',
      revocation_endpoint: 'https://dev.wbs.bulletpoints.club/mcp/oauth/revoke',
      registration_endpoint: 'https://dev.wbs.bulletpoints.club/mcp/oauth/register',
      jwks_uri: 'https://dev.wbs.bulletpoints.club/mcp/oauth/jwks',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['wbs:read', 'wbs:write', 'wbs:editor'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('serves every public discovery URL through the mounted handler with consistent URLs', async () => {
    const production: McpConfig = {
      ...CONFIG,
      MCP_PUBLIC_URL: 'https://wbs.bulletpoints.club/mcp',
    };
    const transport = { handleRequest: () => Promise.reject(new Error('discovery is anonymous')) };
    const verifier = { verify: () => Promise.reject(new Error('discovery is anonymous')) };
    const documents: Record<string, unknown>[] = [];
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server/mcp/oauth',
    ]) {
      const response = await mcpHttpResponse(
        new Request(`https://wbs.bulletpoints.club${path}`),
        production,
        verifier,
        transport,
        {},
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/^application\/json/);
      documents.push((await response.json()) as Record<string, unknown>);
    }
    const [origin, resource, server] = [documents.at(0), documents.at(1), documents.at(2)];
    expect(origin).toEqual(resource);
    expect(resource?.['resource']).toBe('https://wbs.bulletpoints.club/mcp');
    expect(resource?.['authorization_servers']).toEqual([server?.['issuer']]);
    expect(server?.['token_endpoint']).toBe('https://wbs.bulletpoints.club/mcp/oauth/token');
  });

  it('does not answer metadata on a lookalike path', () => {
    expect(
      oauthMetadataResponse(
        new URL('https://dev.wbs.bulletpoints.club/.well-known/oauth-protected-resource.evil'),
        CONFIG,
      ),
    ).toBeUndefined();
  });
});

describe('mcpHttpResponse', () => {
  // Proof: returning the old bare 401 from the production handler removes this
  // header and prevents an MCP client from locating resource metadata.
  it('challenges an unauthenticated MCP caller with the RFC 9728 metadata URL', async () => {
    const response = await mcpHttpResponse(
      new Request('https://dev.wbs.bulletpoints.club/mcp'),
      CONFIG,
      { verify: () => Promise.reject(new Error('must not verify a missing credential')) },
      { handleRequest: () => Promise.reject(new Error('must not reach the transport')) },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer resource_metadata="https://dev.wbs.bulletpoints.club/.well-known/oauth-protected-resource"',
    );
    expect(await response.json()).toEqual({ error: 'unauthorized' });
  });

  // Proof: omitting the presented-token branch returns an unlabeled challenge,
  // so clients cannot distinguish an ended session from first authorization.
  it('labels a presented invalid MCP token in the challenge', async () => {
    const response = await mcpHttpResponse(
      new Request('https://dev.wbs.bulletpoints.club/mcp', {
        headers: { authorization: 'Bearer ended-session-token' },
      }),
      CONFIG,
      { verify: () => Promise.reject(new Error('ended session')) },
      { handleRequest: () => Promise.reject(new Error('must not reach the transport')) },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
    expect(await response.json()).toEqual({ error: 'invalid_token' });
  });

  // Proof: omitting OAuth endpoint dispatch leaves DCR at the old 404 boundary.
  it('dispatches fronting authorization-server requests before MCP auth', async () => {
    const response = await mcpHttpResponse(
      new Request('https://dev.wbs.bulletpoints.club/mcp/oauth/register', { method: 'POST' }),
      CONFIG,
      { verify: () => Promise.reject(new Error('must not verify a DCR request')) },
      { handleRequest: () => Promise.reject(new Error('must not reach the transport')) },
      process.env,
      {
        response: () =>
          Promise.resolve(Response.json({ client_id: 'dynamic-client' }, { status: 201 })),
      },
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ client_id: 'dynamic-client' });
  });
});

describe('mcpFetchHandler', () => {
  // Proof: passing null for the peer in `mcpFetchHandler` made this see [null]; watched
  // 2026-10-27.
  it("hands the OAuth routes the socket's address, which MCP_TRUSTED_PROXY_HOPS=0 reads", async () => {
    const peers: (string | null)[] = [];
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: mcpFetchHandler(
        () => {
          throw new Error('no MCP request is sent');
        },
        CONFIG,
        { verify: () => Promise.reject(new Error('no token is verified')) },
        {},
        {
          response: (_request, peer) => {
            peers.push(peer);
            return Promise.resolve(new Response('seen'));
          },
        },
      ),
    });
    try {
      expect(await (await fetch(`http://127.0.0.1:${String(server.port)}/oauth`)).text()).toBe(
        'seen',
      );
      expect(peers).toEqual(['127.0.0.1']);
    } finally {
      await server.stop(true);
    }
  });

  const claims = {
    iss: 'https://idp.example',
    sub: 'caller',
    wbs_groups: ['dev:wbs:read', 'dev:wbs:write', 'dev:wbs:editor'],
  };
  const rpc = (body: Record<string, unknown>) =>
    new Request('https://dev.wbs.bulletpoints.club/mcp', {
      method: 'POST',
      headers: {
        authorization: 'Bearer any',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...body }),
    });

  // Proof: with one transport connected once and shared by every request, the
  // second call here threw the SDK's "Stateless transport cannot be reused
  // across requests" — which is what mcp-01 did in production for every
  // request after `initialize`, while 99 tests passed.
  it('answers a second request after initialize on a stateless endpoint', async () => {
    const tools = toolsFromDocument(readDocument());
    const handle = mcpFetchHandler(
      () =>
        createServer({
          tools,
          config: CONFIG,
          reportUnexpectedToolFailure: unusedUnexpectedToolFailureReporter,
        }),
      CONFIG,
      { verify: () => Promise.resolve(claims) },
      {},
    );

    const initialize = await handle(
      rpc({
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test', version: '0' },
        },
      }),
    );
    expect(initialize.status).toBe(200);

    const list = await handle(rpc({ id: 2, method: 'tools/list', params: {} }));
    expect(list.status).toBe(200);
    // Proof: a same-length rename of getApiMeasures passed the previous count check. This rejects
    // that advertised name and separately rejects the claims tool dropping its required id.
    const reply = JSONRPCResultResponseSchema.parse(await list.json());
    const listed = ListToolsResultSchema.parse(reply.result).tools;
    expect(listed.map((tool) => tool.name).sort()).toEqual(tools.map((tool) => tool.name).sort());
    const advertised = new Map<string, unknown>(
      listed.map((tool) => [tool.name, tool.inputSchema]),
    );
    for (const tool of tools)
      expect(advertised.get(tool.name), tool.name).toEqual(tool.inputSchema);
  });

  // Proof: passing `maxRequestBodySize: 8 * 1024 * 1024` to the transport in
  // `mcpFetchHandler` let the oversized body through: 200, not 413.
  it('refuses a tool call one byte over the 4 MiB request-body cap with 413', async () => {
    const handle = mcpFetchHandler(
      () =>
        createServer({
          tools: toolsFromDocument(readDocument()),
          config: CONFIG,
          reportUnexpectedToolFailure: unusedUnexpectedToolFailureReporter,
        }),
      CONFIG,
      { verify: () => Promise.resolve(claims) },
      {},
    );
    // An unknown tool name keeps the at-cap request off the network.
    const call = (pad: string) => ({
      id: 3,
      method: 'tools/call',
      params: { name: 'noSuchTool', arguments: { pad } },
    });
    const overhead = JSON.stringify({ jsonrpc: '2.0', ...call('') }).length;
    const sized = (bytes: number) => rpc(call('a'.repeat(bytes - overhead)));

    expect((await handle(sized(4 * 1024 * 1024))).status).not.toBe(413);
    expect((await handle(sized(4 * 1024 * 1024 + 1))).status).toBe(413);
  });

  // Proof: skipping endSession leaves the verifier live and makes the second
  // request return another MCP 200 instead of an invalid_token challenge.
  it('ends a local session after be-01 rejects its upstream token', async () => {
    let sessionIsLive = true;
    const verifier = {
      verify: () =>
        sessionIsLive ? Promise.resolve(claims) : Promise.reject(new Error('session ended')),
      upstreamTokenFor: () => Promise.resolve('upstream-token'),
      callerSessionFor: () =>
        sessionIsLive
          ? Promise.resolve({ upstreamToken: 'upstream-token', mcpSessionId: 'session-1' })
          : Promise.reject(new Error('session ended')),
    };
    const handle = mcpFetchHandler(
      () =>
        createServer({
          tools: [
            {
              name: 'readWorkPackage',
              description: 'Read a work package',
              inputSchema: { type: 'object', properties: {}, additionalProperties: false },
              method: 'get',
              path: '/api/work-packages/{id}',
              locations: { id: 'path' },
            },
          ],
          config: CONFIG,
          fetchImpl: () =>
            Promise.resolve(Response.json({ error: 'unauthorized' }, { status: 401 })),
          reportUnexpectedToolFailure: unusedUnexpectedToolFailureReporter,
          endSession: (sessionId) => {
            if (sessionId !== 'session-1') throw new Error('wrong session ended');
            sessionIsLive = false;
          },
        }),
      CONFIG,
      verifier,
      {},
    );

    const rejected = await handle(
      rpc({
        id: 1,
        method: 'tools/call',
        params: { name: 'readWorkPackage', arguments: { id: 'p1' } },
      }),
    );
    expect(rejected.status).toBe(200);
    expect(JSON.stringify(await rejected.json())).toMatch(/session ended/i);

    const next = await handle(rpc({ id: 2, method: 'tools/list', params: {} }));
    expect(next.status).toBe(401);
    expect(next.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  // Proof: a Basic challenge comes from the deployment edge even when its
  // credential is missing. Ending the MCP session here creates a reauth loop
  // that cannot repair deployment configuration.
  it('keeps the local session after the deployment Basic gate rejects a call', async () => {
    const verifier = {
      verify: () => Promise.resolve(claims),
      upstreamTokenFor: () => Promise.resolve('upstream-token'),
      callerSessionFor: () =>
        Promise.resolve({ upstreamToken: 'upstream-token', mcpSessionId: 'session-1' }),
    };
    const handle = mcpFetchHandler(
      () =>
        createServer({
          tools: [
            {
              name: 'readWorkPackage',
              description: 'Read a work package',
              inputSchema: { type: 'object', properties: {}, additionalProperties: false },
              method: 'get',
              path: '/api/work-packages/{id}',
              locations: { id: 'path' },
            },
          ],
          config: CONFIG,
          fetchImpl: () =>
            Promise.resolve(
              new Response('<html>401 Unauthorized</html>', {
                status: 401,
                headers: { 'www-authenticate': 'Basic realm="wbs-dev"' },
              }),
            ),
          reportUnexpectedToolFailure: unusedUnexpectedToolFailureReporter,
          endSession: () => {
            throw new Error('must not end a session for an edge-gate rejection');
          },
        }),
      CONFIG,
      verifier,
      {},
    );

    const rejected = await handle(
      rpc({
        id: 1,
        method: 'tools/call',
        params: { name: 'readWorkPackage', arguments: { id: 'p1' } },
      }),
    );
    expect(rejected.status).toBe(200);
    expect(JSON.stringify(await rejected.json())).toMatch(/WBS_BASIC_AUTH/);

    const next = await handle(rpc({ id: 2, method: 'tools/list', params: {} }));
    expect(next.status).toBe(200);
  });
});
