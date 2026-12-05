const resourcePath = '/mcp';
const resourceMetadata = '/.well-known/oauth-protected-resource';
const serverMetadata = '/.well-known/oauth-authorization-server/mcp/oauth';
const requestLimitMs = 15_000;
const retryDelayMs = 2_000;

/** A failed observation can be retried during deployment convergence. */
class ProbeRefusal extends Error {}

function mcpOrigin(value: string): string {
  // Proof: accepting a path or query sent real network requests in the invalid-origin cases.
  const address = URL.parse(value);
  if (
    address === null ||
    (address.protocol !== 'http:' && address.protocol !== 'https:') ||
    address.href !== address.origin + '/' ||
    value !== value.trim()
  )
    throw new Error('MCP probe: expected an HTTP or HTTPS origin');
  return address.origin;
}

function requestTimeout(deadline: number | null): number {
  if (deadline === null) return requestLimitMs;
  const remaining = Math.ceil(deadline - performance.now());
  if (remaining <= 0) throw new ProbeRefusal('MCP probe: discovery deadline expired');
  return Math.min(requestLimitMs, remaining);
}

async function observe(
  origin: string,
  path: string,
  method: 'GET' | 'POST',
  status: number,
  deadline: number | null,
) {
  const timeout = requestTimeout(deadline);
  let response: Response;
  try {
    response = await fetch(origin + path, {
      method,
      credentials: 'omit',
      // Proof: following the loopback redirect failed the immediate-302 refusal.
      redirect: 'manual',
      // Proof: using the full request bound let the stalled metadata body outlive the budget.
      signal: AbortSignal.timeout(timeout),
    });
  } catch (cause: unknown) {
    throw new ProbeRefusal(`MCP probe: request for ${path} failed`, { cause });
  }
  // Proof: accepting any 2xx let the valid-body HTTP 201 case succeed.
  if (response.status !== status) {
    const message = `MCP probe: ${path} expected HTTP ${String(status)} and received HTTP ${String(response.status)}`;
    try {
      await response.body?.cancel();
    } catch (cause: unknown) {
      // Proof: throwing the cancellation cause directly stopped after the first failed transfer.
      throw new ProbeRefusal(message, { cause });
    }
    throw new ProbeRefusal(message);
  }
  return response;
}

function isDiscoveryDocument(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readMetadata(
  origin: string,
  path: string,
  deadline: number | null,
): Promise<Readonly<Record<string, unknown>>> {
  const response = await observe(origin, path, 'GET', 200, deadline);
  let metadata: unknown;
  try {
    metadata = await response.json();
  } catch (cause: unknown) {
    throw new ProbeRefusal(`MCP probe: ${path} did not return readable JSON`, { cause });
  }
  // Proof: dropping the object check lost the non-object discovery refusal.
  if (!isDiscoveryDocument(metadata))
    throw new ProbeRefusal(`MCP probe: ${path} did not return a discovery document`);
  return metadata;
}

function verifyMetadata(
  metadata: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, string | readonly string[]>>,
) {
  // Proof: dropping value checks admitted eight independently wrong authorization fields.
  for (const [key, value] of Object.entries(expected)) {
    const received = metadata[key];
    if (
      typeof value === 'string'
        ? value !== received
        : !Array.isArray(received) ||
          received.length !== value.length ||
          !value.every((entry, index) => entry === received[index])
    )
      throw new ProbeRefusal(`MCP probe: unexpected ${key}`);
  }
}

async function verifyDiscovery(origin: string, deadline: number | null) {
  const resource = origin + resourcePath;
  const issuer = resource + '/oauth';
  const protectedResource = { resource, authorization_servers: [issuer] };
  for (const path of [resourceMetadata, resourceMetadata + resourcePath]) {
    verifyMetadata(await readMetadata(origin, path, deadline), protectedResource);
  }
  verifyMetadata(await readMetadata(origin, serverMetadata, deadline), {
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
  });
  const challenge = await observe(origin, resourcePath, 'POST', 401, deadline);
  try {
    // Proof: cancelling immediately made the stalled HTTP 401 appear ready.
    await challenge.body?.pipeTo(new WritableStream());
  } catch (cause: unknown) {
    throw new ProbeRefusal('MCP probe: could not finish the anonymous challenge', { cause });
  }
  // Proof: omitting exact challenge verification admitted the wrong resource metadata link.
  if (
    challenge.headers.get('www-authenticate') !==
    `Bearer resource_metadata="${origin}${resourceMetadata}"`
  )
    throw new ProbeRefusal('MCP probe: unexpected WWW-Authenticate challenge');
}

/** Observe anonymous discovery within one retry budget. A disabled exposure makes no HTTP requests. */
export async function probeMcp(
  value: string,
  exposure: '0' | '1',
  deadlineSeconds: number,
): Promise<'skipped' | 'ready'> {
  const origin = mcpOrigin(value);
  // Proof: omitting this check sent HTTP requests for disabled exposure.
  if (exposure === '0') return 'skipped';
  const deadline = deadlineSeconds === 0 ? null : performance.now() + deadlineSeconds * 1_000;
  for (;;) {
    try {
      await verifyDiscovery(origin, deadline);
      // Proof: omitting this fence accepted the complete response observed after the retry budget.
      if (deadline !== null && performance.now() >= deadline)
        throw new ProbeRefusal('MCP probe: discovery deadline expired');
      return 'ready';
    } catch (failure: unknown) {
      if (!(failure instanceof ProbeRefusal) || deadline === null) throw failure;
      const remaining = deadline - performance.now();
      if (remaining <= retryDelayMs) throw failure;
      // Proof: stopping at the first modeled refusal rejected the recovering loopback deployment.
      await Bun.sleep(retryDelayMs);
    }
  }
}
