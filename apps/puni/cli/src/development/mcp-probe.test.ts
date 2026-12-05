import { tmpdir } from 'node:os';

import { afterEach, expect, it, spyOn } from 'bun:test';

import { main } from '../entrypoint';

const rootMetadata = '/.well-known/oauth-protected-resource';
const resourceMetadata = rootMetadata + '/mcp';
const serverMetadata = '/.well-known/oauth-authorization-server/mcp/oauth';
const servers: Bun.Server<undefined>[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(async (server) => {
      await server.stop(true);
    }),
  );
});

function discovery(origin: string) {
  const issuer = origin + '/mcp/oauth';
  return {
    issuer,
    authorization_endpoint: issuer + '/authorize',
    token_endpoint: issuer + '/token',
    registration_endpoint: issuer + '/register',
    jwks_uri: issuer + '/jwks',
    grant_types_supported: [
      'authorization_code',
      'refresh_token',
      'client_credentials',
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    ],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
  };
}

function startMcp(override?: (url: URL) => Response | undefined) {
  const calls: {
    method: string;
    path: string;
    authorization: string | null;
    cookie: string | null;
  }[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      calls.push({
        method: request.method,
        path: url.pathname,
        authorization: request.headers.get('authorization'),
        cookie: request.headers.get('cookie'),
      });
      const replacement = override?.(url);
      if (replacement !== undefined) return replacement;
      switch (url.pathname) {
        case rootMetadata:
        case resourceMetadata:
          return Response.json({
            resource: url.origin + '/mcp',
            authorization_servers: [url.origin + '/mcp/oauth'],
          });
        case serverMetadata:
          return Response.json(discovery(url.origin));
        case '/mcp':
          return new Response(null, {
            status: 401,
            headers: {
              'WWW-Authenticate': `Bearer resource_metadata="${url.origin}${rootMetadata}"`,
            },
          });
        default:
          return new Response(null, { status: 404 });
      }
    },
  });
  servers.push(server);
  return { origin: server.url.origin, calls };
}

async function invoke(words: string[]) {
  const output: string[] = [];
  const diagnostics: string[] = [];
  const completion = await main(words, {
    installation: {
      directory: '/absent PUNI installation',
      entrypoint: '/absent PUNI installation/puni.mjs',
    },
    lookup: { directory: '/absent lookup', path: '/absent tools' },
    callerDirectory: tmpdir(),
    runtime: process.execPath,
    temporaryDirectory: tmpdir(),
    environment: { AUTHORIZATION: 'must-not-be-sent', COOKIE: 'must-not-be-sent' },
    stdout: (chunk) => {
      output.push(Buffer.from(chunk).toString());
    },
    stderr: (chunk) => {
      diagnostics.push(Buffer.from(chunk).toString());
    },
  });
  return { completion, stdout: output.join(''), stderr: diagnostics.join('') };
}

it.each(['dash', 'd'])(
  '%s verifies all mounted discovery and anonymous challenge routes',
  async (namespace) => {
    const mcp = startMcp();
    const called = await invoke([
      namespace,
      'dev-probe',
      'mcp',
      mcp.origin + '/',
      '--exposure',
      '1',
      '--deadline-seconds',
      '0',
    ]);
    expect(called.completion).toEqual({ kind: 'drain', status: 0 });
    expect(called.stdout).toContain('MCP discovery and challenge');
    expect(called.stderr).toBe('');
    expect(mcp.calls).toEqual([
      { method: 'GET', path: rootMetadata, authorization: null, cookie: null },
      { method: 'GET', path: resourceMetadata, authorization: null, cookie: null },
      { method: 'GET', path: serverMetadata, authorization: null, cookie: null },
      { method: 'POST', path: '/mcp', authorization: null, cookie: null },
    ]);
  },
);

it('skips disabled exposure without issuing a request', async () => {
  const mcp = startMcp();
  const called = await invoke(['dash', 'dev-probe', 'mcp', mcp.origin, '--exposure', '0']);
  expect(called.completion).toEqual({ kind: 'drain', status: 0 });
  expect(called.stdout).toContain('MCP exposure not expected');
  expect(mcp.calls).toEqual([]);
});

it.each(Object.keys(discovery('http://127.0.0.1')))(
  'refuses incorrect authorization metadata %s',
  async (field) => {
    const mcp = startMcp((url) =>
      url.pathname === serverMetadata
        ? Response.json({ ...discovery(url.origin), [field]: 'unexpected' })
        : undefined,
    );
    const called = await invoke([
      'dash',
      'dev-probe',
      'mcp',
      mcp.origin,
      '--exposure',
      '1',
      '--deadline-seconds',
      '0',
    ]);
    expect(called.completion).toEqual({ kind: 'drain', status: 1 });
    expect(called.stderr).toContain(field);
    expect(mcp.calls.map(({ path }) => path)).toEqual([
      rootMetadata,
      resourceMetadata,
      serverMetadata,
    ]);
  },
);

it('does not follow a discovery redirect', async () => {
  const mcp = startMcp((url) =>
    url.pathname === rootMetadata ? Response.redirect(url.origin + resourceMetadata) : undefined,
  );
  const called = await invoke([
    'd',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '0',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('302');
  expect(mcp.calls.map(({ path }) => path)).toEqual([rootMetadata]);
});

for (const [path, field] of [
  [rootMetadata, 'resource'],
  [rootMetadata, 'authorization_servers'],
  [resourceMetadata, 'resource'],
  [resourceMetadata, 'authorization_servers'],
] as const) {
  it('refuses incorrect ' + field + ' at ' + path, async () => {
    const mcp = startMcp((url) =>
      url.pathname === path
        ? Response.json({
            resource: url.origin + '/mcp',
            authorization_servers: [url.origin + '/mcp/oauth'],
            [field]: 'wrong',
          })
        : undefined,
    );
    const called = await invoke([
      'dash',
      'dev-probe',
      'mcp',
      mcp.origin,
      '--exposure',
      '1',
      '--deadline-seconds',
      '0',
    ]);
    expect(called.completion).toEqual({ kind: 'drain', status: 1 });
    expect(called.stderr).toContain(field);
    expect(mcp.calls.at(-1)?.path).toBe(path);
  });
}

it.each([200, 403, 500])('refuses an anonymous challenge with HTTP %s', async (status) => {
  const mcp = startMcp((url) =>
    url.pathname === '/mcp'
      ? new Response(null, {
          status,
          headers: {
            'WWW-Authenticate': `Bearer resource_metadata="${url.origin}${rootMetadata}"`,
          },
        })
      : undefined,
  );
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '0',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('expected HTTP 401');
});

it('refuses incorrect challenge metadata even with HTTP 401', async () => {
  const mcp = startMcp((url) =>
    url.pathname === '/mcp'
      ? new Response(null, {
          status: 401,
          headers: {
            'WWW-Authenticate': `Bearer resource_metadata="${url.origin}${resourceMetadata}"`,
          },
        })
      : undefined,
  );
  const called = await invoke([
    'd',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '0',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('unexpected WWW-Authenticate');
});

it('refuses a non-object discovery document', async () => {
  const mcp = startMcp((url) => (url.pathname === rootMetadata ? Response.json([]) : undefined));
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '0',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('did not return a discovery document');
  expect(mcp.calls).toHaveLength(1);
});

for (const [suffix, ...options] of [
  ['', '--exposure', '2'],
  ['', '--exposure', '1', '--deadline-seconds', '-1'],
  ['', '--deadline-seconds', '0'],
  ['/mcp', '--exposure', '1'],
  ['?unknown', '--exposure', '1'],
] as const) {
  it(
    'refuses invalid probe input before network IO ' + JSON.stringify([suffix, ...options]),
    async () => {
      const mcp = startMcp();
      const called = await invoke(['dash', 'dev-probe', 'mcp', mcp.origin + suffix, ...options]);
      expect(called.completion).toEqual({ kind: 'drain', status: 1 });
      expect(mcp.calls).toEqual([]);
    },
  );
}

it('retries a temporary discovery refusal in the same deadline', async () => {
  let refused = false;
  const mcp = startMcp((url) => {
    if (url.pathname !== rootMetadata || refused) return undefined;
    refused = true;
    return new Response(null, { status: 503 });
  });
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '5',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 0 });
  expect(mcp.calls.map(({ path }) => path)).toEqual([
    rootMetadata,
    rootMetadata,
    resourceMetadata,
    serverMetadata,
    '/mcp',
  ]);
});

it('times out stalled metadata body consumption before a subsequent request', async () => {
  let finish: ReturnType<typeof setTimeout> | undefined;
  const mcp = startMcp((url) => {
    if (url.pathname !== rootMetadata) return undefined;
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        resource: url.origin + '/mcp',
        authorization_servers: [url.origin + '/mcp/oauth'],
      }),
    );
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          finish = setTimeout(() => {
            controller.close();
          }, 1_800);
        },
        cancel() {
          clearTimeout(finish);
        },
      }),
    );
  });
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '1',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('did not return readable JSON');
  expect(mcp.calls).toHaveLength(1);
});

it('rejects the expected challenge header when its body transfer stalls', async () => {
  let finish: ReturnType<typeof setTimeout> | undefined;
  const mcp = startMcp((url) => {
    if (url.pathname !== '/mcp') return undefined;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1]));
          finish = setTimeout(() => {
            controller.close();
          }, 1_800);
        },
        cancel() {
          clearTimeout(finish);
        },
      }),
      {
        status: 401,
        headers: { 'WWW-Authenticate': `Bearer resource_metadata="${url.origin}${rootMetadata}"` },
      },
    );
  });
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '1',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('could not finish the anonymous challenge');
  expect(mcp.calls.at(-1)?.path).toBe('/mcp');
});

it('refuses a valid protected resource document with HTTP 201', async () => {
  const mcp = startMcp((url) =>
    url.pathname === rootMetadata
      ? Response.json(
          {
            resource: url.origin + '/mcp',
            authorization_servers: [url.origin + '/mcp/oauth'],
          },
          { status: 201 },
        )
      : undefined,
  );
  const called = await invoke([
    'dash',
    'dev-probe',
    'mcp',
    mcp.origin,
    '--exposure',
    '1',
    '--deadline-seconds',
    '0',
  ]);
  expect(called.completion).toEqual({ kind: 'drain', status: 1 });
  expect(called.stderr).toContain('expected HTTP 200 and received HTTP 201');
  expect(mcp.calls.map(({ path }) => path)).toEqual([rootMetadata]);
});

it('refuses a complete response observed after the retry budget', async () => {
  let completed = false;
  const mcp = startMcp((url) => {
    if (url.pathname === '/mcp') completed = true;
    return undefined;
  });
  const clock = spyOn(performance, 'now').mockImplementation(() => (completed ? 2_000 : 0));
  try {
    const called = await invoke([
      'dash',
      'dev-probe',
      'mcp',
      mcp.origin,
      '--exposure',
      '1',
      '--deadline-seconds',
      '1',
    ]);
    expect(called.completion).toEqual({ kind: 'drain', status: 1 });
    expect(called.stderr).toContain('discovery deadline expired');
    expect(mcp.calls.at(-1)?.path).toBe('/mcp');
  } finally {
    clock.mockRestore();
  }
});

it('retries an observed HTTP refusal even when its response body already failed', async () => {
  const mcp = startMcp();
  const next = globalThis.fetch;
  let injected = false;
  const intercepted = Object.assign(
    async (...args: Parameters<typeof fetch>) => {
      if (injected) return await next(...args);
      injected = true;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('metadata transfer broke'));
          },
        }),
        { status: 503 },
      );
    },
    { preconnect: next.preconnect },
  );
  const transport = spyOn(globalThis, 'fetch').mockImplementation(intercepted);
  try {
    const called = await invoke([
      'dash',
      'dev-probe',
      'mcp',
      mcp.origin,
      '--exposure',
      '1',
      '--deadline-seconds',
      '5',
    ]);
    expect(called.completion).toEqual({ kind: 'drain', status: 0 });
    expect(mcp.calls.map(({ path }) => path)).toEqual([
      rootMetadata,
      resourceMetadata,
      serverMetadata,
      '/mcp',
    ]);
  } finally {
    transport.mockRestore();
  }
});
