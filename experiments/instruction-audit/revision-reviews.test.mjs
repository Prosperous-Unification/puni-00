import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { scratchSync } from '../../tools/test/scratch/index.ts';

import { repositoryGitEnvironment, revisionReviews } from './revision-reviews.mjs';

test('later audit reviews recover exact Git wording and reject a mismatched line', () => {
  const root = scratchSync('audit-revision-review-');
  const env = repositoryGitEnvironment();
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  writeFileSync(join(root, 'design.md'), 'first line\n\uFEFFexact reviewed wording\n');
  git('add', 'design.md');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture',
  );
  const revision = git('rev-parse', 'HEAD');
  const ledger = 'experiments/instruction-audit/fixture-source-receipt-claims.tsv.gz';
  const policy = join(root, 'docs/wiki-policy/policy.json');
  mkdirSync(dirname(policy), { recursive: true });
  mkdirSync(dirname(join(root, ledger)), { recursive: true });
  writeFileSync(
    policy,
    JSON.stringify({
      classificationPolicy: {
        binaryDeclarations: [
          {
            path: ledger,
            consumer: 'experiments/instruction-audit/README.md',
            regenerationAuthority: { kind: 'external' },
          },
        ],
      },
    }),
  );
  const header =
    'original_commit\toriginal_path\tstart_byte\tend_byte\tline\tinitial_class\treview_disposition\tscope';
  const write = (firstLine, columns = header, bounds = [[11, 36]]) => {
    const rows = bounds.map(([start, end]) =>
      [revision, 'design.md', start, end, firstLine, 'M', 'reviewed', 'fixture'].join('\t'),
    );
    writeFileSync(join(root, ledger), gzipSync(columns + '\n' + rows.join('\n') + '\n'));
  };

  write(2);
  expect([...revisionReviews(root)]).toEqual([
    {
      ledger,
      ledgerLine: 2,
      revision,
      path: 'design.md',
      start: 11,
      end: 36,
      firstLine: 2,
      initialClass: 'M',
      disposition: 'reviewed',
      wording: '\uFEFFexact reviewed wording',
      details: { scope: 'fixture' },
    },
  ]);
  write(3);
  expect(() => [...revisionReviews(root)]).toThrow('fixture-source-receipt-claims.tsv.gz:2');
  write(2, header, [
    [11, 22],
    [22, 36],
  ]);
  expect([...revisionReviews(root)]).toHaveLength(2);
  write(2, header, [
    [11, 22],
    [23, 36],
  ]);
  expect(() => [...revisionReviews(root)]).toThrow('unreviewed source between receipt ranges');
  write(2, header, [
    [11, 23],
    [22, 36],
  ]);
  expect(() => [...revisionReviews(root)]).toThrow('overlapping or out-of-order receipt range');
  write(2, header.replace('start_byte', 'first_byte'));
  expect(() => [...revisionReviews(root)]).toThrow('invalid coordinate header');
});

test('published later-review coordinates resolve in the repository', () => {
  const root = resolve(import.meta.dir, '../..');
  const rows = [...revisionReviews(root)];
  expect(
    rows.some(
      ({ ledger, wording }) =>
        ledger.endsWith('/work-package-rename-sql-claims.tsv.gz') &&
        wording.includes('ALTER TABLE'),
    ),
  ).toBe(true);
  const clientPreflight = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-client-preflight-active-review-claims.tsv.gz'),
  );
  expect(clientPreflight).toHaveLength(99);
  expect(
    clientPreflight.filter(
      ({ disposition }) => disposition === 'historical-mcp-header-scope-removed',
    ),
  ).toHaveLength(1);
  const batchReplay = rows.filter(({ ledger }) =>
    ledger.endsWith('/batch-six-fault-replay-claims.tsv.gz'),
  );
  expect(batchReplay).toHaveLength(100);
  expect(new Set(batchReplay.map(({ path }) => path)).size).toBe(4);
  expect(
    batchReplay.filter(
      ({ disposition }) => disposition === 'executable-shared-vitest-fault-replay',
    ),
  ).toHaveLength(92);
  const activeEligibility = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-eligibility-active-review-claims.tsv.gz'),
  );
  expect(activeEligibility).toHaveLength(62);
  expect(
    activeEligibility.filter(({ disposition }) => disposition === 'superseded-design-gap-removed'),
  ).toHaveLength(2);
  const validationReports = rows.filter(({ ledger }) =>
    ledger.endsWith('/batch-six-openspec-evidence-reports-claims.tsv.gz'),
  );
  expect(validationReports).toHaveLength(30);
  expect(new Set(validationReports.map(({ path }) => path)).size).toBe(13);
  expect(
    validationReports.filter(
      ({ disposition }) => disposition === 'executable-validated-compact-totals',
    ),
  ).toHaveLength(9);
  const dormantCompose = rows.filter(({ ledger }) =>
    ledger.endsWith('/compose-dormant-active-review-claims.tsv.gz'),
  );
  expect(dormantCompose).toHaveLength(41);
  expect(
    dormantCompose.filter(
      ({ disposition }) => disposition === 'historical-dormant-slice-status-removed',
    ),
  ).toHaveLength(1);
  const activeLifecycle = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-lifecycle-active-review-claims.tsv.gz'),
  );
  expect(activeLifecycle).toHaveLength(82);
  expect(
    activeLifecycle
      .filter(({ disposition }) => disposition === 'authorization-conflict-observed')
      .map(({ firstLine }) => firstLine),
  ).toEqual([129, 130, 131]);
  const retainedContent = rows.filter(({ ledger }) =>
    ledger.endsWith('/retained-content-contract-claims.tsv.gz'),
  );
  expect(retainedContent).toHaveLength(217);
  expect(
    retainedContent.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(185);
  const addressObservation = rows.filter(({ ledger }) =>
    ledger.endsWith('/address-observation-active-review-claims.tsv.gz'),
  );
  expect(addressObservation).toHaveLength(76);
  expect(
    addressObservation.filter(
      ({ disposition }) => disposition === 'design-cursor-and-capture-restatement',
    ),
  ).toHaveLength(15);
  const observabilitySources = rows.filter(({ ledger }) =>
    ledger.endsWith('/observability-source-contract-claims.tsv.gz'),
  );
  expect(observabilitySources).toHaveLength(258);
  expect(
    observabilitySources.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(149);
  const dependencyRollback = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-rollback-active-review-claims.tsv.gz'),
  );
  expect(dependencyRollback).toHaveLength(86);
  expect(
    dependencyRollback.filter(
      ({ disposition }) => disposition === 'superseded-local-timing-removed',
    ),
  ).toHaveLength(1);
  const checkLaunch = rows.filter(({ ledger }) =>
    ledger.endsWith('/inert-check-launch-design-review-claims.tsv.gz'),
  );
  expect(checkLaunch).toHaveLength(17);
  expect(
    checkLaunch.filter(
      ({ disposition }) => disposition === 'judgment-installed-isolation-and-launch-fence-retained',
    ),
  ).toHaveLength(2);
  const openspecStores = rows.filter(({ ledger }) =>
    ledger.endsWith('/openspec-store-guidance-claims.tsv.gz'),
  );
  expect(openspecStores).toHaveLength(160);
  expect(new Set(openspecStores.map(({ path }) => path)).size).toBe(40);
  expect(
    openspecStores.filter(
      ({ disposition }) => disposition === 'executable-native-store-follow-ups',
    ),
  ).toHaveLength(40);
  const sourceOwnership = rows.filter(({ ledger }) =>
    ledger.endsWith('/test-axes-diagnostic-ownership-source-receipt-claims.tsv.gz'),
  );
  const planned = sourceOwnership.filter(
    ({ disposition }) => disposition === 'planned-proof-at-pinned-checkpoint',
  );
  expect(planned.length).toBeGreaterThan(0);
  expect(planned.every(({ details }) => details.section.includes('architecture checkpoint'))).toBe(
    true,
  );
  const kubernetesObservation = rows.filter(({ ledger }) =>
    ledger.endsWith('/kubernetes-observation-active-review-claims.tsv.gz'),
  );
  expect(kubernetesObservation).toHaveLength(50);
  expect(
    kubernetesObservation.filter(
      ({ disposition }) => disposition === 'historical-live-evidence-limit-preserved',
    ),
  ).toHaveLength(2);
  const effectReservation = rows.filter(({ ledger }) =>
    ledger.endsWith('/effect-reservation-design-review-claims.tsv.gz'),
  );
  expect(effectReservation).toHaveLength(17);
  expect(
    effectReservation.filter(
      ({ disposition }) => disposition === 'executable-independent-writer-before-provider-calls',
    ),
  ).toHaveLength(2);
  const projectAddresses = rows.filter(({ ledger }) =>
    ledger.endsWith('/project-address-storage-active-review-claims.tsv.gz'),
  );
  expect(projectAddresses).toHaveLength(25);
  expect(
    projectAddresses.filter(
      ({ disposition }) => disposition === 'mechanical-authorization-partial',
    ),
  ).toHaveLength(1);
  expect(
    projectAddresses.filter(({ disposition }) => disposition === 'mechanical-refusal-repaired'),
  ).toHaveLength(1);
  const boundedRecovery = rows.filter(({ ledger }) =>
    ledger.endsWith('/bounded-recovery-design-review-claims.tsv.gz'),
  );
  expect(boundedRecovery).toHaveLength(13);
  expect(
    boundedRecovery.filter(
      ({ disposition }) => disposition === 'executable-observation-classification-and-bounds',
    ),
  ).toHaveLength(1);
  const workerReadiness = rows.filter(({ ledger }) =>
    ledger.endsWith('/worker-capability-design-review-claims.tsv.gz'),
  );
  expect(workerReadiness).toHaveLength(14);
  expect(
    workerReadiness.filter(
      ({ disposition }) => disposition === 'executable-separated-uncached-worker-target',
    ),
  ).toHaveLength(3);
  const evidencePaths = new Set(
    projectAddresses.flatMap(({ details }) =>
      details.owner
        ? details.owner.split(' | ').map((path) => details.owner_commit + ':' + path)
        : [],
    ),
  );
  for (const path of evidencePaths) {
    execFileSync('git', ['--no-replace-objects', 'cat-file', '-e', path], {
      cwd: root,
      env: repositoryGitEnvironment(),
    });
  }
  const signedPredicate = rows.filter(({ ledger }) =>
    ledger.endsWith('/activation-signed-predicate-claims.tsv.gz'),
  );
  expect(signedPredicate).toHaveLength(120);
  expect(
    signedPredicate.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(91);
  const kubeBackup = rows.filter(({ ledger }) =>
    ledger.endsWith('/kubernetes-backup-lifecycle-active-review-claims.tsv.gz'),
  );
  expect(kubeBackup).toHaveLength(84);
  expect(
    kubeBackup.filter(
      ({ disposition }) => disposition === 'historical-lifecycle-slice-status-removed',
    ),
  ).toHaveLength(1);
  const guestEngine = rows.filter(({ ledger }) =>
    ledger.endsWith('/guest-engine-baseline-design-review-claims.tsv.gz'),
  );
  expect(guestEngine).toHaveLength(53);
  expect(
    guestEngine.filter(
      ({ disposition }) => disposition === 'historical-eighteen-root-layout-removed',
    ),
  ).toHaveLength(1);
  const axisEvidence = rows.filter(({ ledger }) =>
    ledger.endsWith('/test-axes-executable-evidence-design-claims.tsv.gz'),
  );
  expect(axisEvidence).toHaveLength(182);
  expect(
    axisEvidence.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(147);
  const picker = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-picker-active-review-claims.tsv.gz'),
  );
  expect(picker).toHaveLength(75);
  expect(
    picker.filter(({ disposition }) => disposition === 'obsolete-design-route-removed'),
  ).toHaveLength(1);
  const pairedReview = rows.filter(({ ledger }) =>
    ledger.endsWith('/activation-paired-review-claims.tsv.gz'),
  );
  expect(pairedReview).toHaveLength(90);
  expect(
    pairedReview.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(68);
  const gatewayDelivery = rows.filter(({ ledger }) =>
    ledger.endsWith('/gateway-delivery-active-review-claims.tsv.gz'),
  );
  expect(gatewayDelivery).toHaveLength(131);
  expect(
    gatewayDelivery.filter(
      ({ disposition }) => disposition === 'obsolete-empty-gateway-claim-removed',
    ),
  ).toHaveLength(2);
  const connectedCapture = rows.filter(({ ledger }) =>
    ledger.endsWith('/connected-capture-optimization-claims.tsv.gz'),
  );
  expect(connectedCapture).toHaveLength(129);
  expect(
    connectedCapture.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(100);
  const capability = rows.filter(({ ledger }) =>
    ledger.endsWith('/dependency-capability-active-review-claims.tsv.gz'),
  );
  expect(capability).toHaveLength(78);
  expect(
    capability.filter(({ disposition }) => disposition === 'obsolete-empty-backend-claim-removed'),
  ).toHaveLength(1);
  const backendFence = rows.filter(({ ledger }) =>
    ledger.endsWith('/compose-backend-exclusion-active-review-claims.tsv.gz'),
  );
  expect(backendFence).toHaveLength(74);
  expect(
    backendFence.filter(
      ({ disposition }) => disposition === 'executable-replaced-source-refuses-before-effects',
    ),
  ).toHaveLength(2);
  const receiptsByLedger = Map.groupBy(
    rows.filter(({ ledger }) => ledger.endsWith('-source-receipt-claims.tsv.gz')),
    ({ ledger }) => ledger.split('/').at(-1),
  );
  for (const [name, count] of [
    ['velero-source-receipt-claims.tsv.gz', 96],
    ['test-axes-performance-collector-source-receipt-claims.tsv.gz', 262],
    ['test-axes-manual-inspector-source-receipt-claims.tsv.gz', 312],
    ['test-axes-level-runner-source-receipt-claims.tsv.gz', 498],
    ['registry-policy-source-receipt-claims.tsv.gz', 17],
    ['test-axes-lineage-performance-source-receipt-claims.tsv.gz', 544],
    ['observability-binding-source-receipt-claims.tsv.gz', 251],
    ['cross-project-coordinator-source-receipt-claims.tsv.gz', 563],
    ['observability-cronjob-source-receipt-claims.tsv.gz', 271],
    ['observability-route-source-receipt-claims.tsv.gz', 289],
    ['registry-journal-source-receipt-claims.tsv.gz', 29],
    ['registry-capacity-native-source-receipt-claims.tsv.gz', 72],
    ['registry-census-native-source-receipt-claims.tsv.gz', 37],
    ['test-axes-diagnostic-ownership-source-receipt-claims.tsv.gz', 425],
    ['registry-deployment-native-source-receipt-claims.tsv.gz', 52],
    ['registry-publication-native-source-receipt-claims.tsv.gz', 87],
    ['registry-storage-native-source-receipt-claims.tsv.gz', 45],
    ['activation-tick-source-receipt-claims.tsv.gz', 193],
    ['retained-declaration-source-receipt-claims.tsv.gz', 162],
    ['registry-volume-pressure-source-receipt-claims.tsv.gz', 593],
  ]) {
    expect(receiptsByLedger.get(name)).toHaveLength(count);
  }
  const kubeStorage = rows.filter(({ ledger }) =>
    ledger.endsWith('/kubernetes-storage-active-review-claims.tsv.gz'),
  );
  expect(kubeStorage).toHaveLength(64);
  expect(
    kubeStorage.filter(
      ({ disposition }) => disposition === 'historical-storage-slice-status-removed',
    ),
  ).toHaveLength(2);
  const verificationTables = rows.filter(({ ledger }) =>
    ledger.endsWith('/historical-verification-table-claims.tsv.gz'),
  );
  expect(verificationTables).toHaveLength(1459);
  expect(new Set(verificationTables.map(({ disposition }) => disposition))).toEqual(
    new Set(['historical-record-retained-by-checked-table-link']),
  );
  const dedicatedOwner = rows.filter(({ ledger }) =>
    ledger.endsWith('/dedicated-owner-exclusion-active-review-claims.tsv.gz'),
  );
  expect(dedicatedOwner).toHaveLength(54);
  expect(
    dedicatedOwner.filter(
      ({ disposition }) => disposition === 'executable-devsync-retains-native-description',
    ),
  ).toHaveLength(4);
  const downstreamAdmission = rows.filter(({ ledger }) =>
    ledger.endsWith('/downstream-admission-design-review-claims.tsv.gz'),
  );
  expect(downstreamAdmission).toHaveLength(21);
  expect(
    downstreamAdmission.filter(
      ({ disposition }) =>
        disposition === 'executable-emission-and-verification-refuse-second-parent',
    ),
  ).toHaveLength(2);
  const activeCron = rows.filter(({ ledger }) =>
    ledger.endsWith('/observability-cronjob-active-review-claims.tsv.gz'),
  );
  expect(activeCron).toHaveLength(65);
  expect(
    activeCron.filter(({ disposition }) => disposition === 'restates-executable-arithmetic'),
  ).toHaveLength(2);
  expect(
    activeCron.some(
      ({ disposition }) => disposition === 'mechanical-provenance-with-external-obligations',
    ),
  ).toBe(true);
  const guestCounterHandoff = rows.filter(({ ledger }) =>
    ledger.endsWith('/guest-counter-handoff-design-review-claims.tsv.gz'),
  );
  expect(guestCounterHandoff).toHaveLength(32);
  expect(
    guestCounterHandoff.filter(
      ({ disposition }) => disposition === 'obsolete-worker-persistence-description-removed',
    ),
  ).toHaveLength(2);
  const connectedGraph = rows.filter(({ ledger }) =>
    ledger.endsWith('/connected-graph-active-review-claims.tsv.gz'),
  );
  expect(connectedGraph).toHaveLength(83);
  expect(
    connectedGraph
      .filter(({ disposition }) => disposition === 'authorization-conflict-observed')
      .map(({ firstLine }) => firstLine),
  ).toEqual([5, 9, 10, 11]);
  const observabilityCutover = rows.filter(({ ledger }) =>
    ledger.endsWith('/observability-cutover-design-claims.tsv.gz'),
  );
  expect(observabilityCutover).toHaveLength(105);
  expect(
    observabilityCutover.filter(({ disposition }) => disposition.startsWith('restates-')),
  ).toHaveLength(80);
  const gatewayFence = rows.filter(({ ledger }) =>
    ledger.endsWith('/compose-gateway-exclusion-active-review-claims.tsv.gz'),
  );
  expect(gatewayFence).toHaveLength(65);
  expect(
    gatewayFence.filter(
      ({ disposition }) => disposition === 'historical-gateway-rollout-status-removed',
    ),
  ).toHaveLength(1);
  const env = repositoryGitEnvironment();
  const workerStage = rows.filter(({ ledger }) =>
    ledger.endsWith('/anchored-worker-staging-design-review-claims.tsv.gz'),
  );
  expect(workerStage).toHaveLength(31);
  expect(
    workerStage.filter(
      ({ disposition }) => disposition === 'restates-one-shot-descriptor-ownership',
    ),
  ).toHaveLength(2);
  const hooks = JSON.parse(readFileSync(join(root, 'tools/tool-git-hooks/project.json'), 'utf8'));
  const smokeInputs = hooks.targets['p10-audit-revision-ledgers'].inputs;
  for (const receipts of receiptsByLedger.values()) {
    const { ledger, revision, path, firstLine } = receipts[0];
    expect(smokeInputs, ledger).toContain('{workspaceRoot}/' + path);
    const lastLine = Math.max(
      ...receipts.map((review) => review.firstLine + review.wording.split('\n').length - 1),
    );
    expect(receipts.every((review) => review.revision === revision && review.path === path)).toBe(
      true,
    );
    const current = readFileSync(join(root, path), 'utf8');
    expect(current).toContain(
      'https://github.com/Prosperous-Unification/puni-00/blob/' +
        revision +
        '/' +
        path +
        '?plain=1#L' +
        firstLine +
        '-L' +
        lastLine,
    );
    const originalLines = execFileSync(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', revision + ':' + path],
      { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    ).split('\n');
    const headingLines = new Set(
      receipts
        .filter(({ disposition }) => disposition === 'structure-preserved')
        .map(({ firstLine }) => firstLine),
    );
    expect(headingLines.size, ledger).toBeGreaterThan(0);
    const currentLines = current.split('\n');
    let after = 0;
    for (const line of headingLines) {
      const heading = originalLines[line - 1];
      expect(heading, ledger + ':' + line).toMatch(/^#{1,6} /);
      const index = currentLines.indexOf(heading, after);
      expect(index, ledger + ': missing or out-of-order heading ' + heading).toBeGreaterThanOrEqual(
        after,
      );
      after = index + 1;
    }
  }
});
