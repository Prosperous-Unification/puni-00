import { resolve } from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

/**
 * What the edge does with a request, taught to the dev server on its own.
 *
 * `src/lib/api.ts` fetches same-origin paths and says why: one host serves the
 * app and proxies `/api/*` and `/ws`, so a configured base URL would be a
 * second source of truth. Every deployed environment gets that from Caddy
 * (`tools/tool-compose/src/templates/site.caddy.tmpl`), and dev-in-a-container
 * gets it from the same file — so nothing ever asked what a bare `bunx vite`
 * does with `/api/auth/register`. It serves `index.html` and answers 404, which
 * the app reports as "Something went wrong (http_404)".
 *
 * That is exactly the stack the layout gate starts: three servers, no edge.
 * Ten tests timed out in `beforeEach` waiting for a "New project" button behind
 * a signup that had 404'd. So the routing lives here too, over the same two
 * subtrees the template routes: `/api/*` to be-01 with its prefix intact, `/ws*`
 * to gw-01 with the upgrade forwarded. The two matchers do not have the same
 * shape, and the keys below do not either — see there.
 *
 * Proof: with this proxy removed, `bun run e2e` fails all ten tests in
 * `beforeEach` on `waiting for getByRole('button', { name: 'New project' })`,
 * the page snapshot showing `http_404` under the register form — watched on
 * h2puni, 2026-08-08, and in CI run 31215500819 before it existed.
 *
 * @throws When the app has no `.env`, rather than starting a dev server that
 * proxies nowhere. `bun run dev:setup` writes one; `nx run wbs-fe-01:e2e` runs that
 * first for the same reason. `vite preview` is a `serve` command too, and the
 * browser gate supplies these values explicitly; a preview that quietly
 * proxied nowhere would fail later as an application refusal.
 */
function edgeRoutes(mode: string): Record<string, ProxyOptions> {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const backend = env['VITE_BE_URL'];
  const gateway = env['VITE_GW_URL'];
  // `loadEnv` is typed `Record<string, string>` and returns `undefined` for a
  // variable no `.env` set — the index signature is a lie the compiler cannot
  // see through, which is why the falsy check is on the value rather than a
  // `=== undefined` the type would call dead code. Empty and absent are the
  // same fault here anyway: a dev server that would proxy nowhere.
  if (!backend || !gateway) {
    throw new Error(
      `apps/wbs/fe-01/.env must set VITE_BE_URL and VITE_GW_URL; got ` +
        `VITE_BE_URL=${backend || '(unset)'} VITE_GW_URL=${gateway || '(unset)'}. ` +
        `Run \`bun run dev:setup\` to seed it from .env.example.`,
    );
  }
  return {
    // `handle`, not `handle_path`, in the Caddy template: be-01 mounts its
    // controllers under /api already, so the prefix is passed through.
    //
    // The key is a regex because a plain string one is a `startsWith` prefix
    // here (`doesProxyContextMatchUrl`, vite/src/node/server/middlewares/proxy.ts),
    // and `'/api'` would send `/apiary` to be-01 as well. Caddy's `/api/*` does
    // not: "/foo/* will not match /foo or /foobar" (its path matcher docs), so
    // both of those reach the SPA there. A key starting with `^` is compiled to
    // a RegExp instead, which is the same subtree.
    '^/api/': { target: backend },
    // `/ws*` in the template, not `/ws/*` — a prefix that takes the bare path
    // and anything under it. A string key already means exactly that, so this
    // one is faithful as it stands.
    '/ws': { target: gateway, ws: true },
  };
}

export default defineConfig(({ command, mode }) => ({
  // `src/styles.css` says which parts of Tailwind are imported and why the base
  // layer is not one of them. This plugin is what compiles it, in dev and in
  // build alike; `vitest.config.ts` deliberately does not carry it, so a unit
  // test importing a stylesheet gets Vitest's stub rather than compiled CSS —
  // `src/styles.test.ts` runs its own build for that reason.
  //
  // Editing this list changes the bundle, and until 2026-08-09 Nx could not see
  // that: `nx.json`'s `production` named input excluded
  // `{projectRoot}/vite.config.[jt]s`, so `nx run wbs-fe-01:build` answered from
  // cache with a bundle built by a different plugin list. Watched — this file
  // touched, `[local cache] … Nx read the output from the cache`, `dist`
  // untouched. The exclusion is gone; the run is in
  // `docs/plans/2026-08-08-tailwind-spike-verify.md`.
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      ...(process.env['WBS_SCROLL_PROBE'] === '1'
        ? { 'react-dom/client': 'react-dom/profiling' }
        : {}),
      '@': resolve(__dirname, 'src'),
      '@wbs/domain/settings/catalogue': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/settings/catalogue.ts',
      ),
      // Proof: omitting this leaf failed real app/suite alias parity; observed RED/GREEN, 2026-11-09.
      '@wbs/domain/access-role': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/access-role.ts',
      ),
      '@wbs/domain/typed-dependency': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/typed-dependency.ts',
      ),
      '@wbs/domain/work-package-address': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/work-package-address.ts',
      ),
      '@wbs/domain/resolve-steps': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/step-catalogue/resolve-steps.ts',
      ),
      '@wbs/domain/step-node': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/step-node.ts',
      ),
      '@wbs/domain/step-reference': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/step-reference.ts',
      ),
      // Import domain leaves directly so the browser does not load the validation barrel.
      '@wbs/domain/step-fact': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/step-fact.ts',
      ),
      '@wbs/domain/workday': resolve(__dirname, '../../../libs/wbs/domain/domain/src/workday.ts'),
      '@wbs/domain/estimate': resolve(__dirname, '../../../libs/wbs/domain/domain/src/estimate.ts'),
      '@wbs/domain/progress': resolve(__dirname, '../../../libs/wbs/domain/domain/src/progress.ts'),
      '@wbs/domain/deadline-offsets': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/deadline-offsets.ts',
      ),
      '@wbs/domain/assumed-duration': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/assumed-duration.ts',
      ),
      '@wbs/domain/effective-team': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/effective-team.ts',
      ),
      '@wbs/domain/effective-tag': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/effective-tag.ts',
      ),
      '@wbs/domain/effective-service': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/effective-service.ts',
      ),
      '@wbs/domain/label-mismatch': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/label-mismatch.ts',
      ),
      '@wbs/domain/marker-color': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/marker-color.ts',
      ),
      '@wbs/domain/is-within': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/is-within.ts',
      ),
      '@wbs/domain/derive-numbers': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/derive-numbers.ts',
      ),
      '@wbs/domain/tree-order': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/tree-order.ts',
      ),
      '@wbs/domain/arrange-siblings': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/arrange-siblings.ts',
      ),
      '@wbs/contracts/ws-frames': resolve(
        __dirname,
        '../../../libs/wbs/domain/contracts/src/ws-frames.ts',
      ),
      '@wbs/contracts': resolve(__dirname, '../../../libs/wbs/domain/contracts/src/index.ts'),
      '@wbs/validation': resolve(__dirname, '../../../libs/wbs/domain/validation/src/index.ts'),
      '@shared/validation': resolve(
        __dirname,
        '../../../libs/shared/domain/validation/src/index.ts',
      ),
      '@shared/failures': resolve(__dirname, '../../../libs/shared/domain/failures/src/index.ts'),
      '@shared/delivery': resolve(__dirname, '../../../libs/shared/domain/delivery/src/index.ts'),
      '@ui/core-01/testing': resolve(
        __dirname,
        '../../../libs/shared/adapters/ui-core-01/src/testing.ts',
      ),
      '@ui/core-01': resolve(__dirname, '../../../libs/shared/adapters/ui-core-01/src/index.ts'),
      '@ui/saas-01': resolve(__dirname, '../../../libs/shared/adapters/ui-saas-01/src/index.ts'),
      '@wbs/domain/priority-band': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/priority-band.ts',
      ),
      '@wbs/domain/dependency-reach': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/dependency-reach.ts',
      ),
      '@wbs/domain/external-system': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/external-system.ts',
      ),
      '@wbs/domain/node-reading': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/node-reading.ts',
      ),
      '@wbs/domain/saved-plan-default-name': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/saved-plan-default-name.ts',
      ),
      '@wbs/domain/compute-provider': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/compute-provider.ts',
      ),
    },
  },
  server: {
    /**
     * 4200, or whatever `PORT` says — which is how the browser gate runs
     * beside a dev server instead of measuring it.
     *
     * `bun run dev` holds 3100/3200/4200 and the Playwright config reuses
     * whatever answers there (`reuseExistingServer: !isCi`), so a gate run
     * from a second checkout has measured code it never built —
     * `LLM_README.md`'s landmine, and the reason five queued e2e tasks say
     * "written, not run". `E2E_PORT_SHIFT` moves the whole stack instead.
     */
    port: Number(process.env['PORT'] ?? 4200),
    /**
     * Refuse a busy port rather than sliding to the next one.
     *
     * Vite's default is to increment: with 4200 held it serves 4201 and says
     * so on a line nobody reads, while Playwright waits on 4200 — and is
     * answered, by the *other* checkout's server. A gate that silently
     * measures somebody else's code is the fault this whole option exists to
     * stop, so a taken port is an error here.
     */
    strictPort: true,
    // The dev server runs in a container behind the shared Caddy edge. The
    // default localhost bind is unreachable from another container, and Vite
    // rejects Host headers it was not told about -- which surfaces as a 403
    // from the proxy with nothing in Caddy's logs to explain it.
    host: '0.0.0.0',
    allowedHosts: ['dev.wbs.bulletpoints.club'],
    /**
     * The public source server is a deployment surface, not a developer's editor.
     * Browser Use Cloud closes its long-lived `vite-hmr` socket after about ten
     * seconds; Vite's reconnect path then reloads the whole document, letting a QA
     * read land on the empty root between mounts. Source transforms and watcher
     * invalidation remain active, so a fresh request still receives a deployed edit.
     * Local development and isolated browser gates leave the flag unset and keep HMR.
     *
     * Proof: with this line absent, `vite-config.test.ts`'s public-dev case failed
     * `expected undefined to be false` on h2puni at f11a5a04.
     */
    hmr: process.env['WBS_PUBLIC_DEV'] === 'true' ? false : undefined,
    // Serve only. `vite build` has no proxy to configure, and the gate job
    // builds fe-01 on a checkout with no `.env` at all — reading one there
    // would turn this into a build that fails for want of a dev setting.
    proxy: command === 'serve' ? edgeRoutes(mode) : undefined,
  },
  // The browser gate serves the built app, which reduces a source page's more
  // than 100 module requests to the bundle it is meant to deploy. Preview has
  // its own server options; without this block it would ignore the shifted port
  // and the two edge routes the browser exercises.
  preview: {
    port: Number(process.env['PORT'] ?? 4200),
    strictPort: true,
    proxy: command === 'serve' ? edgeRoutes(mode) : undefined,
  },
  build: {
    outDir: '../../../dist/apps/wbs/fe-01',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            /**
             * React and the router in their own chunk.
             *
             * Not for the total — it is the same bytes over the wire on a cold
             * load — but for the **second** load: the vendor chunk's hash
             * changes when a dependency is upgraded, and the app's when the app
             * changes, so a deploy that touches neither the router nor React
             * leaves the larger half of the bundle in the reader's cache.
             * Before this there was one 797 kB file and every deploy
             * invalidated all of it.
             *
             * Listed rather than "everything in node_modules": a catch-all
             * pulls whatever a transitive dependency drags in, and the point is
             * the two that never change with the app.
             *
             * A rolldown `codeSplitting` group rather than rollup's
             * `manualChunks`, which Vite 8 still accepts and marks deprecated;
             * the `test` is the same regex the function used to apply.
             */
            { name: 'vendor', test: /node_modules\/(react|react-dom|scheduler|@tanstack)\// },
          ],
        },
      },
    },
  },
}));
