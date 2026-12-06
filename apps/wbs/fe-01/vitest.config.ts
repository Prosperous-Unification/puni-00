import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import type { ViteUserConfig } from 'vitest/config';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // `vitest` bundles its **own** copy of vite (`vitest/node_modules/vite`), so
  // its `Plugin` and the one `@vitejs/plugin-react` is typed against are two
  // structurally different declarations of the same shape — `apply`'s parameter
  // is where they part. The cast names that boundary and nothing else: the
  // value is one React plugin either way, and `vite.config.ts` beside this file
  // needs no cast because it imports `defineConfig` from `vite` itself.
  plugins: [react()] as ViteUserConfig['plugins'],
  // The same domain leaf imports the app is built with. `@wbs/domain/workday`,
  // `@wbs/domain/deadline-offsets`,
  // `@wbs/domain/assumed-duration`, `@wbs/domain/effective-team`,
  // `@wbs/domain/effective-tag`, `@wbs/domain/effective-service`,
  // `@wbs/domain/label-mismatch` and
  // `@wbs/domain/priority-band` are the pure modules and *not* the lib's index
  // barrel. Shared HTTP contract validation has its own explicit aliases below;
  // these domain imports remain limited to their pure modules.
  //
  // Every one of them has to be listed in **both** configs, and the day one is
  // not the suite fails to collect rather than failing an assertion: adding
  // `priority-band` here after `vite.config.ts` alone gave `Failed to resolve
  // import "@wbs/domain/priority-band"` on eight files at once.
  //
  // It happened again on 2026-08-20 with `effective-tag`, in exactly the shape
  // this comment describes: four tsconfigs and `vite.config.ts` updated, this
  // file forgotten, **7 files failed to collect and 820 tests still passed** —
  // a green-looking number beside a suite that had lost a seventh of itself.
  // The count is the tell, not the colour.
  //
  // **A third time, 2026-08-21**, adding `effective-service` and
  // `label-mismatch`: `tsconfig.base.json` and `vite.config.ts` updated, this
  // file forgotten, and the run read **8 files failed to collect, 835 assertions
  // passed**. Twice is a slip; three times is a checklist living in prose where
  // it should be an assertion, so `vite-config.test.ts` now compares the two
  // alias maps as sets rather than this comment asking a reader to remember.
  resolve: {
    alias: {
      // Proof: without the solver alias, the connected producer suite failed to
      // collect at build-connected-request (2026-10-22).
      // Producer fixtures execute core scheduling only in tests. Specific solver
      // entries precede the public contracts barrel, which is a prefix alias.
      '@wbs/contracts/solver/build-connected-request': resolve(
        __dirname,
        '../../../libs/wbs/domain/contracts/solver/src/build-connected-solver-request.ts',
      ),
      '@wbs/contracts/solver/connected-solver-outcome': resolve(
        __dirname,
        '../../../libs/wbs/domain/contracts/solver/src/connected-solver-outcome.ts',
      ),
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
      // The order every reader draws a work package in (ADR 0023), and the sibling
      // grouping it shares with the numbering. The fake answers the server's
      // own numbers and row order through these rather than a second copy.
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
      // Proof: removing either shared alias from both configs failed its explicit
      // required-alias assertion in vite-config.test.ts, despite map parity.
      '@wbs/contracts': resolve(__dirname, '../../../libs/wbs/domain/contracts/src/index.ts'),
      '@wbs/validation': resolve(__dirname, '../../../libs/wbs/domain/validation/src/index.ts'),
      // Both halves of the validation re-export, for the reason above the
      // `@wbs/validation` entry in `vite.config.ts`.
      '@shared/validation': resolve(
        __dirname,
        '../../../libs/shared/domain/validation/src/index.ts',
      ),
      // `@shared/failures` is the reporting policy the fault boundaries disclose
      // through; it is `runtime:isomorphic` and has no Node import, so the same
      // module serves the browser build and both test tiers.
      '@shared/failures': resolve(__dirname, '../../../libs/shared/domain/failures/src/index.ts'),
      // Proof: removing this alias failed delivery-panel.test.tsx collection and alias parity.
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
      // And a fourth: `dependency-reach.ts` is a two-member enum and its
      // guard, and the rule it holds — how far into a predecessor a
      // dependency reaches — is what be-01 schedules by. A second copy here
      // is a chart drawing an arrow out of a slice the engine never joined
      // the edge to.
      '@wbs/domain/dependency-reach': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/dependency-reach.ts',
      ),
      // And a fifth, for `external-refs`: `external-system.ts` holds the ordered
      // URL→system rules, and the deriving rule and the seeded vocabulary are
      // one fact (`EXTERNAL_SYSTEMS` is asserted against the migration's seed).
      // A second copy here is a paste that types itself as a system be-01 would
      // refuse to store.
      '@wbs/domain/external-system': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/external-system.ts',
      ),
      // And a sixth, for `step-node-readings`: `node-reading.ts` holds the eight
      // reading words the corner glyphs and their tokens are keyed by, and its
      // only import is a type. A second copy here is a glyph table that can
      // miss a word be-01 derives.
      '@wbs/domain/node-reading': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/node-reading.ts',
      ),
      // And a seventh, for Saved plans: `saved-plan-default-name.ts` is the one
      // function be-01 names an unnamed save with, imports nothing, and is how
      // the shelf tells a name somebody typed from a time be-01 wrote (F-067).
      '@wbs/domain/saved-plan-default-name': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/saved-plan-default-name.ts',
      ),
      // And an eighth, for compute providers: `compute-provider.ts` holds the
      // stale-at-three-cadences rule be-01 states a report with, and imports
      // only a type, so the settings section reads a report as be-01 does.
      '@wbs/domain/compute-provider': resolve(
        __dirname,
        '../../../libs/wbs/domain/domain/src/compute-provider.ts',
      ),
      '@wbs/domain': resolve(__dirname, '../../../libs/wbs/domain/domain/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    // Unbounded workers exhausted the shared host: the same 4,270 assertions
    // pass with four workers and their original deadlines (V137 verification).
    maxWorkers: 4,
    globals: true,
    /**
     * The clock every test reads, pinned.
     *
     * `plan-mermaid.test.ts` parses its own emitted gantt with the real Mermaid
     * lexer and asserts the `Date` that comes back, serialised with
     * `.toISOString()`. Mermaid builds that `Date` from a bare `YYYY-MM-DD` at
     * **local** midnight, so on a host at UTC+3 the same correct source parses
     * to `2026-09-03T21:00:00Z` where the test says `2026-09-04T00:00:00Z`, and
     * two cases fail for the tester's region rather than for the code.
     *
     * What is pinned here is the oracle, not a defect: the app emits a date
     * string, which carries no offset, and nothing a reader sees changes with
     * the host clock. CI has always run near UTC, so this makes every machine
     * agree with the gate people already trust instead of the other way round.
     *
     * It is a workaround, not the fix. Those two assertions compare a UTC
     * serialisation of a local-midnight `Date`; they should compare the local
     * calendar day. Until they do, an unpinned run of this suite means
     * something different in Kyiv than in CI.
     */
    // NOT set here: `test.env` writes `process.env` after the worker has
    // started, and the timezone is read once before a test file loads, so
    // `env: { TZ: 'UTC' }` changes nothing (watched: still 2 failed | 47
    // passed). It is on the `test` target's command in `project.json`, which
    // is before the process exists. Run this suite by hand the same way:
    // `TZ=UTC bunx vitest run`.
    setupFiles: ['./vitest.setup.ts'],
    // The second pattern is not decoration: `vite-config.test.ts` lives beside
    // the config it describes, `src/**` never reached it, and so it had never
    // run once — its assertions went on reading `config.server` after the
    // default export became a factory, and nothing said so. It is also why that
    // file is not named `vite.config.test.ts`: vitest's default `exclude` ends
    // in `**/{…,vite,vitest,…}.config.*`, which swallows that name whatever the
    // include says.
    include: ['src/**/*.{test,spec}.{ts,tsx}', '*.{test,spec}.{ts,tsx}'],
    // `*.zoned.test.*` belongs to `vitest.zoned.config.ts`, which the `test`
    // target runs a second time under a different `TZ`. It is excluded here
    // rather than named out of `include` because the two configs have to
    // disagree about exactly one thing, and a reader looking for what this run
    // does not collect should find it beside what it does. The defaults are
    // spread back in: dropping them would re-collect `node_modules` and, per
    // the note on `include` above, `vite-config.test.ts`'s neighbours.
    exclude: [...configDefaults.exclude, 'src/**/*.zoned.test.{ts,tsx}'],
  },
});
