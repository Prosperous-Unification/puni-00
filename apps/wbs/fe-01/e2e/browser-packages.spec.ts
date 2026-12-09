import type { BrowserPackagesProof } from './browser-packages-probe';
import { buildBrowserProbeBundle } from './browser-probe-bundle';
import { openOfflineProbe } from './open-offline-probe';
import { expect, test } from './ordinary-test';

test('the three libraries run in Chromium from this app’s Vite build', async ({ page }) => {
  // One budget for the whole case — the routed page, the Vite build of the probe and
  // its execution — rather than the config's 60 seconds, because a case that bundles
  // the app is not a case that only clicks. All of it took about a second here.
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (thrown) => {
    pageErrors.push(String(thrown));
  });
  const unexpectedRequests = await openOfflineProbe(
    page,
    'https://packages-probe.invalid/',
    'packages probe',
  );

  const bundle = await buildBrowserProbeBundle('e2e/browser-packages-probe.ts');
  await page.addScriptTag({ content: bundle.code, type: 'module' });
  const proof = await page.evaluate(
    async () =>
      await (globalThis as unknown as { browserPackagesProof?: Promise<BrowserPackagesProof> })
        .browserPackagesProof,
  );

  // First, because a bundle that throws while it loads never assigns the global, and
  // the module's own error is the legible half of that failure.
  // Proof: with `import 'di-bag/node';` as the probe's first line this failed on a received
  // `"Error: DI_BAG_INVALID_CONFIGURATION: withConfiguration runtime requires isNativePromise…"`
  // where `[]` was expected. Watched in Chromium, 2026-09-20.
  // Proof: di-bag 0.5.0 has no `di-bag/node`. On 2026-09-26, the probe given a namespace import
  // of `node:util/types` and a microtask calling its `isPromise`, after the global was assigned,
  // failed only here, on a received `"TypeError: he.isPromise is not a function"`; with this
  // assertion weakened to an array check the same probe passed. Watched in Chromium.
  expect(pageErrors).toEqual([]);
  // Proof: removing redaction leaked the marker, and skipping disposal omitted the session.
  // Two missing or empty identifiers passed the former equality check. Read both from the page.
  expect(proof).toEqual({
    acquiredAt: 1_726_800_000_000,
    disposed: ['session'],
    diagnosticId: expect.stringMatching(/\S/),
    publicId: proof?.diagnosticId,
    publicCode: 'PROBE_FAILED',
    disclosesTheSecret: false,
    reportVersion: 'corj/v0.15',
  });

  // The bounded settle before the request assertion, and the reason it is not
  // superstition, are in `portable-composition.spec.ts`: without it the assertion races
  // the route callback and an injected request passes.
  await page.waitForTimeout(50);
  // Proof: with `void fetch('https://unexpected.invalid/fault').catch(() => undefined);` added to
  // the probe this failed on a received `"https://unexpected.invalid/fault"` where `[]` was
  // expected. Watched in Chromium, 2026-09-20.
  expect(unexpectedRequests).toEqual([]);
});
