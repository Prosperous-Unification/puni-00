const root = 'docs/superpowers/specs/';
export const designLedgers = new Map(
  [
    ['2026-04-26-sdd-profile-family-design.md', ['sdd-design-claims.tsv']],
    ['2026-08-02-compose-blue-green-deploy-design.md', ['compose-design-claims.tsv']],
    ['2026-09-05-be01-route-auth-metadata-design.md', ['route-design-claims.tsv']],
    ['2026-09-17-twilight-burokrat-and-fleet-design.md', ['twilight-design-claims.tsv']],
    [
      '2026-09-19-code-organization-design.md',
      ['architecture-design-claims.tsv', 'architecture-design-additional.tsv'],
    ],
    ['2026-09-19-twilight-burokrat-rules-design.md', ['twilight-design-claims.tsv']],
  ].map(([name, ledgers]) => [root + name, ledgers]),
);
designLedgers.set('docs/wbs/measures-and-budgets.md', ['budget-guide-claims.tsv']);
designLedgers.set('docs/wbs/testing/README.md', ['public-artifact-claims.tsv']);
designLedgers.set('docs/2026-09-06-openspec-upgrade.md', ['workflow-maintenance-claims.tsv.gz']);
designLedgers.set('docs/runbook-screen-design.md', ['screen-design-claims.tsv.gz']);
designLedgers.set('docs/platform-map.md', ['platform-workflow-claims.tsv']);
designLedgers.set('docs/findings/2026-10-14-wbs-persistence-batch-integration.md', [
  'integration-history-claims.tsv.gz',
]);
export const allDesignLedgers = [...new Set([...designLedgers.values()].flat())];

/** Frozen byte bounds of the change and screen-design paragraphs in the dated platform map. */
export function includesDesignClaim(path, start, end) {
  if (path === 'docs/platform-map.md')
    return (start >= 33591 && end <= 34138) || (start >= 34165 && end <= 34446);
  return designLedgers.has(path) || (path.startsWith(root) && path.endsWith('.md'));
}
