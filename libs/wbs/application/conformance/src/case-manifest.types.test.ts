import type { HistoryStores, TransactionalStores } from '@wbs/core';

import { CASE_MANIFEST, defineCaseManifest } from './case-manifest';
import type { CertificationInput } from './certification';

defineCaseManifest<TransactionalStores, HistoryStores>(CASE_MANIFEST);

interface ExtendedTransactionalStores extends TransactionalStores {
  conformanceProbe: TransactionalStores['workPackages'];
}

// Proof: removing conformanceProbe from the extension made the expected error unused.
// @ts-expect-error The compile probe adds conformanceProbe without a manifest family.
defineCaseManifest<ExtendedTransactionalStores, HistoryStores>(CASE_MANIFEST);

interface ExtendedHistoryStores extends HistoryStores {
  historyProbe: HistoryStores['savedPlans'];
}

// @ts-expect-error The new history family also needs a manifest entry.
defineCaseManifest<TransactionalStores, ExtendedHistoryStores>(CASE_MANIFEST);

// Proof: exposing an expected override failed conformance:typecheck on TS2578,
// because the forbidden-property error disappeared.
// @ts-expect-error Full certification owns its expected set; callers cannot replace it.
type _ExpectedOverride = CertificationInput['expected'];
