// @vitest-environment node
// The Vite build needs esbuild and TextEncoder in the same realm.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import type * as Vite from 'vite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// `edgeRoutes` reads `.env` off the disk through Vite's `loadEnv`. A test that
// let it do that would assert the developer's own `apps/wbs/fe-01/.env` — present
// here, absent in CI — so the two cases below (env set, env missing) would each
// only ever run on one of the two machines. The stub is the whole point of the
// mock; `defineConfig` stays the real one.
const loadEnv = vi.hoisted(() =>
  vi.fn<(mode: string, envDir: string, prefix: string) => Record<string, string>>(),
);

vi.mock('vite', async (importOriginal) => ({
  ...(await importOriginal<typeof Vite>()),
  loadEnv,
}));

const { default: config } = await import('./vite.config');

const BE_URL = 'http://be-01:3000';
const GW_URL = 'http://gw-01:3001';
const APP_ROOT = dirname(fileURLToPath(import.meta.url));

function serveConfig(env: Record<string, string>, mode = 'development') {
  loadEnv.mockReturnValue(env);
  return config({ command: 'serve', mode });
}

function proxyOf(env: Record<string, string>) {
  const { proxy } = serveConfig(env).server ?? {};
  if (!proxy) throw new Error('the serve config has no proxy to assert on');
  return proxy;
}

function previewProxyOf(env: Record<string, string>) {
  const { proxy } = serveConfig(env).preview ?? {};
  if (!proxy) throw new Error('the preview config has no proxy to assert on');
  return proxy;
}

/**
 * Vite's own rule for whether a proxy key claims a URL, copied from
 * `doesProxyContextMatchUrl` in `vite/src/node/server/middlewares/proxy.ts` so
 * that the prefix-vs-subtree assertions below run against the key we ship
 * rather than against a paraphrase of it. Only the `^` test is spelt
 * differently there (`key[0] === '^'`), for a lint rule.
 */
function claimsUrl(key: string, url: string): boolean {
  return (key.startsWith('^') && new RegExp(key).test(url)) || url.startsWith(key);
}

beforeEach(() => {
  loadEnv.mockReset();
});

// These assert deployment facts, not preferences. The dev server runs inside a
// container behind Caddy, so a localhost bind or a rejected Host header makes
// the dev site fail in a way that looks like a proxy misconfiguration.
describe('vite dev server config', () => {
  it('declares public mode in the source-run container', () => {
    const compose = readFileSync(
      new URL('../../../deploy/dev-src/compose.yml', import.meta.url),
      'utf8',
    );
    expect(compose).toContain("      WBS_PUBLIC_DEV: 'true'");
  });

  it('does not expose HMR on the public dev site', () => {
    process.env['WBS_PUBLIC_DEV'] = 'true';
    try {
      expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.hmr).toBe(false);
    } finally {
      delete process.env['WBS_PUBLIC_DEV'];
    }
  });

  it('keeps HMR for a developer and the isolated browser gate', () => {
    expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.hmr).toBeUndefined();
  });

  it('binds all interfaces so a reverse proxy outside the container can reach it', () => {
    expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.host).toBe('0.0.0.0');
  });

  it('accepts the public dev hostname', () => {
    expect(
      serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.allowedHosts,
    ).toContain('dev.wbs.bulletpoints.club');
  });

  it('keeps port 4200 so the compose mapping and the Caddy upstream stay correct', () => {
    expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.port).toBe(4200);
  });

  it('serves wherever PORT says, so a gate can run beside a dev server', () => {
    // The browser gate's `E2E_PORT_SHIFT` moves all three tiers, and this is
    // fe-01's half of it. Without this the gate cannot start a stack of its own
    // while `bun run dev` holds 4200 — `reuseExistingServer` is true off CI, so
    // it silently measures whatever already answers there, which on 2026-08-09
    // was a different checkout entirely (`LLM_README.md`'s landmine).
    //
    // Proof: `Number(process.env['PORT'] ?? 4200)` put back to a bare `4200`,
    // this failed on `expected 4200 to be 4700`. Watched, 2026-08-29.
    process.env['PORT'] = '4700';
    try {
      expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.port).toBe(4700);
    } finally {
      delete process.env['PORT'];
    }
  });

  it('refuses a port already in use rather than sliding to the next one', () => {
    // Vite's default is to increment: with 4200 held it serves 4201, says so on
    // a line nobody reads, and Playwright — waiting on 4200 — is answered by
    // the other server. A gate that silently measures somebody else's checkout
    // is exactly the fault the shift above exists to end, so a taken port has
    // to be an error.
    //
    // Proof: `strictPort` deleted, this failed on `expected undefined to be
    // true`. Watched, 2026-08-29.
    expect(serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).server?.strictPort).toBe(true);
  });
});

// Proof: five faults, injected one at a time into `vite.config.ts` and
// reverted — the `server.proxy` line deleted (4 failed), the key back at the
// plain `'/api'` this replaced (2 failed, the routing one on `/apiary`), the
// `/ws` entry deleted (2 failed), the `command === 'serve'` guard dropped (1
// failed, on the env a build must not read), and the `!backend || !gateway`
// guard dropped (2 failed). Lines in
// `openspec/changes/table-geometry-and-tab-order/verify.md`.
describe('vite dev server proxy', () => {
  it('sends the two edge subtrees to the services the env names', () => {
    const proxy = proxyOf({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL });

    expect(proxy).toEqual({
      '^/api/': { target: BE_URL },
      '/ws': { target: GW_URL, ws: true },
    });
    expect(loadEnv).toHaveBeenCalledWith('development', expect.any(String), 'VITE_');
  });

  it('gives the built browser gate the same edge routes and owned port', () => {
    process.env['PORT'] = '4700';
    try {
      const served = serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL });

      // Proof: deleting `preview.proxy` failed on `the preview config has no
      // proxy to assert on`; deleting its port failed on `expected undefined
      // to be 4700`.
      expect(previewProxyOf({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL })).toEqual(
        served.server?.proxy,
      );
      expect(served.preview?.port).toBe(4700);
      expect(served.preview?.strictPort).toBe(true);
    } finally {
      delete process.env['PORT'];
    }
  });

  it('claims the paths Caddy routes and leaves the ones it does not', () => {
    const keys = Object.keys(proxyOf({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }));
    // Which key claims a path is asserted above; here only whether any does,
    // so that a key of a different shape still has to route the same set.
    const routes = (url: string) => keys.some((key) => claimsUrl(key, url));

    // `handle /api/*` and `handle /ws*` in site.caddy.tmpl.
    expect(routes('/api/auth/register')).toBe(true);
    expect(routes('/ws')).toBe(true);
    expect(routes('/ws/socket?workPackageId=1')).toBe(true);
    // Neither matches `/api/*` there, so `handle {}` hands both to the SPA —
    // which is what an unclaimed path means here too.
    expect(routes('/apiary')).toBe(false);
    expect(routes('/api')).toBe(false);
    expect(routes('/work-packages')).toBe(false);
  });

  it('configures no proxy for a build, and does not read an env to decide', () => {
    loadEnv.mockImplementation(() => {
      throw new Error('a build must not read apps/wbs/fe-01/.env');
    });

    expect(config({ command: 'build', mode: 'production' }).server?.proxy).toBeUndefined();
    expect(loadEnv).not.toHaveBeenCalled();
  });

  it('refuses to serve with an env that names no backend, and says how to seed one', () => {
    loadEnv.mockReturnValue({});

    expect(() => config({ command: 'serve', mode: 'development' })).toThrow(
      /apps\/wbs\/fe-01\/\.env must set VITE_BE_URL and VITE_GW_URL; got VITE_BE_URL=\(unset\) VITE_GW_URL=\(unset\)\..*bun run dev:setup/s,
    );
  });

  it('refuses a half-set env too, naming the half that is missing', () => {
    loadEnv.mockReturnValue({ VITE_BE_URL: BE_URL });

    expect(() => config({ command: 'serve', mode: 'development' })).toThrow(
      new RegExp(`VITE_BE_URL=${BE_URL} VITE_GW_URL=\\(unset\\)`),
    );
  });
});

describe('the app and the run resolve the same modules', () => {
  it('maps every alias to the namespaced source file in both configs', async () => {
    const { default: suiteConfig } = await import('./vitest.config');
    // Both URLs set, because `edgeRoutes` refuses a config without them before
    // it ever builds a `resolve` block — an empty env here fails this case on
    // the proxy's rule rather than on the aliases it is about.
    const appAliases =
      serveConfig({ VITE_BE_URL: BE_URL, VITE_GW_URL: GW_URL }).resolve?.alias ?? {};
    const suiteAliases = suiteConfig.resolve?.alias ?? {};
    const producerAliases = {
      '@wbs/domain': resolve(APP_ROOT, '../../../libs/wbs/domain/domain/src/index.ts'),
      '@wbs/contracts/solver/build-connected-request': resolve(
        APP_ROOT,
        '../../../libs/wbs/domain/contracts/solver/src/build-connected-solver-request.ts',
      ),
      '@wbs/contracts/solver/connected-solver-outcome': resolve(
        APP_ROOT,
        '../../../libs/wbs/domain/contracts/solver/src/connected-solver-outcome.ts',
      ),
    };
    expect(Object.keys(suiteAliases).sort()).toEqual(
      [...Object.keys(appAliases), ...Object.keys(producerAliases)].sort(),
    );
    expect(Object.keys(appAliases)).toContain('@wbs/contracts');
    expect(Object.keys(appAliases)).toContain('@wbs/validation');
    // `@wbs/validation`'s index is a bare `export * from '@shared/validation'`,
    // so the shared key is not optional here: without it Vite resolves
    // `@wbs/validation` to a file whose only statement it cannot resolve, and
    // every file reaching it fails to collect rather than failing an assertion.
    expect(Object.keys(appAliases)).toContain('@shared/validation');
    // The fault boundaries import `@shared/failures` for the public report they
    // disclose; without the key in both maps `app-fault.test.tsx` fails to
    // collect rather than failing an assertion.
    // Proof: deleting only this alias from `vitest.config.ts` broke map parity;
    // this case failed with `expected [ '@', '@shared/validation', …(19) ] to
    // deeply equal [ '@', '@shared/failures', …(20) ]` (2026-09-21).
    expect(Object.keys(appAliases)).toContain('@shared/failures');

    const domain = '../../../libs/wbs/domain/domain/src';
    const expected = {
      '@': resolve(APP_ROOT, 'src'),
      '@wbs/domain/access-role': resolve(APP_ROOT, domain, 'access-role.ts'),
      '@wbs/domain/settings/catalogue': resolve(APP_ROOT, domain, 'settings/catalogue.ts'),
      '@wbs/domain/typed-dependency': resolve(APP_ROOT, domain, 'typed-dependency.ts'),
      '@wbs/domain/work-package-address': resolve(APP_ROOT, domain, 'work-package-address.ts'),
      '@wbs/domain/resolve-steps': resolve(APP_ROOT, domain, 'step-catalogue/resolve-steps.ts'),
      '@wbs/domain/step-node': resolve(APP_ROOT, domain, 'step-node.ts'),
      '@wbs/domain/step-reference': resolve(APP_ROOT, domain, 'step-reference.ts'),
      '@wbs/domain/step-fact': resolve(APP_ROOT, domain, 'step-fact.ts'),
      '@wbs/domain/workday': resolve(APP_ROOT, domain, 'workday.ts'),
      '@wbs/domain/estimate': resolve(APP_ROOT, domain, 'estimate.ts'),
      '@wbs/domain/progress': resolve(APP_ROOT, domain, 'progress.ts'),
      '@wbs/domain/deadline-offsets': resolve(APP_ROOT, domain, 'deadline-offsets.ts'),
      '@wbs/domain/assumed-duration': resolve(APP_ROOT, domain, 'assumed-duration.ts'),
      '@wbs/domain/effective-team': resolve(APP_ROOT, domain, 'effective-team.ts'),
      '@wbs/domain/effective-tag': resolve(APP_ROOT, domain, 'effective-tag.ts'),
      '@wbs/domain/effective-service': resolve(APP_ROOT, domain, 'effective-service.ts'),
      '@wbs/domain/label-mismatch': resolve(APP_ROOT, domain, 'label-mismatch.ts'),
      '@wbs/domain/marker-color': resolve(APP_ROOT, domain, 'marker-color.ts'),
      '@wbs/domain/is-within': resolve(APP_ROOT, domain, 'is-within.ts'),
      '@wbs/domain/derive-numbers': resolve(APP_ROOT, domain, 'derive-numbers.ts'),
      '@wbs/domain/tree-order': resolve(APP_ROOT, domain, 'tree-order.ts'),
      '@wbs/domain/arrange-siblings': resolve(APP_ROOT, domain, 'arrange-siblings.ts'),
      '@wbs/contracts/ws-frames': resolve(
        APP_ROOT,
        '../../../libs/wbs/domain/contracts/src/ws-frames.ts',
      ),
      '@wbs/contracts': resolve(APP_ROOT, '../../../libs/wbs/domain/contracts/src/index.ts'),
      '@wbs/validation': resolve(APP_ROOT, '../../../libs/wbs/domain/validation/src/index.ts'),
      '@shared/validation': resolve(
        APP_ROOT,
        '../../../libs/shared/domain/validation/src/index.ts',
      ),
      '@shared/failures': resolve(APP_ROOT, '../../../libs/shared/domain/failures/src/index.ts'),
      '@shared/delivery': resolve(APP_ROOT, '../../../libs/shared/domain/delivery/src/index.ts'),
      '@ui/core-01/testing': resolve(
        APP_ROOT,
        '../../../libs/shared/adapters/ui-core-01/src/testing.ts',
      ),
      '@ui/core-01': resolve(APP_ROOT, '../../../libs/shared/adapters/ui-core-01/src/index.ts'),
      '@ui/saas-01': resolve(APP_ROOT, '../../../libs/shared/adapters/ui-saas-01/src/index.ts'),
      '@wbs/domain/priority-band': resolve(APP_ROOT, domain, 'priority-band.ts'),
      '@wbs/domain/dependency-reach': resolve(APP_ROOT, domain, 'dependency-reach.ts'),
      '@wbs/domain/external-system': resolve(APP_ROOT, domain, 'external-system.ts'),
      '@wbs/domain/node-reading': resolve(APP_ROOT, domain, 'node-reading.ts'),
      '@wbs/domain/saved-plan-default-name': resolve(
        APP_ROOT,
        domain,
        'saved-plan-default-name.ts',
      ),
      '@wbs/domain/compute-provider': resolve(APP_ROOT, domain, 'compute-provider.ts'),
    };
    // Proof: with both maps resolving their legacy `../../libs/*` targets,
    // this failed with every shared alias under `apps/libs/*` instead of
    // `libs/wbs/*`. Restoring only Vite's old workday target also made the
    // actual `wbs-fe-01:build` fail on `UNLOADABLE_DEPENDENCY` from
    // completion-prompt.tsx (2026-09-14).
    expect(appAliases).toEqual(expected);
    expect(suiteAliases).toEqual({ ...expected, ...producerAliases });
    // Proof: mapping effective-tag to workday in tsconfig.e2e.json passed both Vite checks
    // and failed the TypeScript resolution assertion below.
    const frontendOnly = new Set([
      '@',
      '@wbs/domain/typed-dependency',
      '@wbs/domain/work-package-address',
      '@wbs/domain/estimate',
      '@wbs/domain/derive-numbers',
    ]);
    for (const configName of [
      '../../../tsconfig.base.json',
      'tsconfig.json',
      'tsconfig.app.json',
      'tsconfig.e2e.json',
      'tsconfig.spec.json',
    ]) {
      const parsed = ts.getParsedCommandLineOfConfigFile(
        resolve(APP_ROOT, configName),
        {},
        {
          ...ts.sys,
          onUnRecoverableConfigFileDiagnostic(diagnostic) {
            throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
          },
        },
      );
      if (!parsed) throw new Error(`Could not read ${configName}`);
      expect(parsed.errors, configName).toEqual([]);
      const workspace = configName === '../../../tsconfig.base.json';
      const aliases =
        workspace || configName === 'tsconfig.spec.json'
          ? { ...expected, ...producerAliases }
          : expected;
      for (const [name, target] of Object.entries(aliases)) {
        if (workspace && frontendOnly.has(name)) continue;
        const specifier = name === '@' ? '@/lib/wbs-api' : name;
        const source = ts.resolveModuleName(
          specifier,
          resolve(APP_ROOT, 'src/lib/api.ts'),
          parsed.options,
          ts.sys,
        );
        expect(source.resolvedModule?.resolvedFileName, `${configName} ${specifier}`).toBe(
          name === '@' ? resolve(target, 'lib/wbs-api.ts') : target,
        );
      }
    }
  });

  it('writes the build to the namespaced application artifact root', () => {
    const build = config({ command: 'build', mode: 'production' });
    // Proof: restoring `../../dist/apps/fe-01` failed here with that exact
    // received path instead of `../../../dist/apps/wbs/fe-01` (2026-09-14).
    expect(build.build?.outDir).toBe('../../../dist/apps/wbs/fe-01');
  });
});

/**
 * The two chunks a deploy wants, and the one thing they must not swallow.
 *
 * There was one 796.82 kB file until 2026-09-02, and `app.tsx` blocks on
 * `fetchMe()` before it draws anything — so every byte of it was a byte in
 * front of the login box, and every deploy invalidated all of it. Splitting
 * React and the router out means a release that touches neither leaves 269 kB
 * in the reader's cache.
 *
 * The rule is asserted rather than the output, because asserting the output
 * means running a 30-second build in a unit suite. What can go wrong here is
 * the **regex**: too greedy and the app's own code lands in `vendor`, which
 * puts the app back in the chunk that was meant never to change; too narrow and
 * React comes back into the app's chunk and nothing is cached.
 *
 * Proof: the pattern widened to `/node_modules\//`, watched failing on
 * `expected "vendor" to be undefined` for `arktype` — a dependency the app's
 * own code drags in, which would then invalidate the vendor chunk on every
 * change to it. And narrowed to `/node_modules\/react\//`, on `expected
 * undefined to be "vendor"` for `react-dom`. Observed 2026-09-02.
 */
describe('the built chunks', () => {
  const chunkOf = (id: string): string | undefined => {
    const build = config({ command: 'build', mode: 'production' });
    const output = build.build?.rolldownOptions?.output;
    if (output === undefined || Array.isArray(output)) {
      throw new Error('the build config has no single rolldown output to assert on');
    }
    const splitting = output.codeSplitting;
    if (typeof splitting !== 'object' || splitting.groups?.length !== 1) {
      throw new Error('one code-splitting group is what this test is about');
    }
    const [vendor] = splitting.groups;
    if (!(vendor.test instanceof RegExp) || typeof vendor.name !== 'string') {
      throw new Error('the group is expected to name a chunk and test module ids with a RegExp');
    }
    // Rolldown applies a RegExp `test` to the module id, which is what the
    // old `manualChunks` function did by hand.
    return vendor.test.test(id) ? vendor.name : undefined;
  };

  it('puts React and the router in vendor', () => {
    expect(chunkOf('/repo/node_modules/react/index.js')).toBe('vendor');
    expect(chunkOf('/repo/node_modules/react-dom/client.js')).toBe('vendor');
    expect(chunkOf('/repo/node_modules/scheduler/index.js')).toBe('vendor');
    expect(chunkOf('/repo/node_modules/@tanstack/react-router/dist/index.js')).toBe('vendor');
  });

  it('leaves the app and everything else where Rollup would put it', () => {
    expect(chunkOf('/repo/apps/wbs/fe-01/src/components/wbs/wbs-table.tsx')).toBeUndefined();
    expect(chunkOf('/repo/libs/wbs/domain/domain/src/workday.ts')).toBeUndefined();
    // A dependency the app's own code drags in: in `vendor` it would invalidate
    // the cached half on every change to the app.
    expect(chunkOf('/repo/node_modules/arktype/out/index.js')).toBeUndefined();
  });
});
