import { partLedgers, wholeClaimLedgers } from './claim-parts.mjs';
import { designLedgers } from './design-ledgers.mjs';
import process from 'node:process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { deltaCapability } from './delta-path.mjs';

const [path, snapshot = 'baseline'] = process.argv.slice(2);
if (!path || snapshot !== 'baseline' || process.argv.length > 4)
  throw Error('Pass a repository-relative path from the Git baseline.');
const files = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const match = files.find((file) => file[2] === path && file[1] === snapshot);
if (!match) throw Error('Unknown path/snapshot pair: ' + path + ' ' + snapshot);
const [id, , , mode, oid] = match;
function reviewRows(ledger) {
  const raw = readFileSync(resolve(import.meta.dir, ledger));
  return (ledger.endsWith('.gz') ? gunzipSync(raw) : raw)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((row) => row.split('\t'));
}
const patchMembers =
  snapshot === 'baseline'
    ? ['plan-frontend-patch-members.tsv.gz', 'plan-remaining-patch-members.tsv.gz']
        .flatMap(reviewRows)
        .filter((row) => row[0] === path)
    : [];
const parts = [];
const supplement = new Map();
const readings = new Map();
function addReading(location, reading, selected = reading) {
  const previous = readings.get(location);
  if (previous) previous.push(reading);
  else readings.set(location, [reading]);
  supplement.set(location, selected);
}
if (snapshot === 'baseline') {
  const ledger = 'pending-sample-readings.tsv.gz';
  for (const [key, classification, status, , , , owner, rationale] of reviewRows(ledger)) {
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger,
        classification,
        status,
        owner,
        rationale,
      });
  }
}
if (snapshot === 'baseline') {
  for (const [ledger, classification] of [
    ['pending-source-runs.tsv.gz', 'R'],
    ['pending-structural-labels.tsv.gz', 'X'],
  ]) {
    for (const [key, status, sourceId, blob] of reviewRows(ledger)) {
      if (key.startsWith(id + ':')) {
        const location = key.slice(id.length + 1).replace('-', ':');
        const reading = {
          ledger,
          classification,
          status,
          owner: classification === 'R' ? files[Number(sourceId) - 1][2] + '@' + blob : path,
        };
        addReading(location, reading, supplement.get(location) ?? reading);
      }
    }
  }
}
if (snapshot === 'baseline') {
  const ledger = 'standing-example-ranges.tsv.gz';
  for (const [key, , classification, disposition, status, owner] of reviewRows(ledger))
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger,
        classification,
        status,
        owner,
        rationale: disposition,
      });
}
if (snapshot === 'baseline') {
  for (const ledger of ['dated-run-claims.tsv.gz', 'journal-output-copy.tsv']) {
    for (const [key, classification, status, ...detail] of reviewRows(ledger))
      if (key.startsWith(id + ':'))
        addReading(key.slice(id.length + 1).replace('-', ':'), {
          ledger,
          classification,
          status,
          rationale: detail.join(' | '),
        });
  }
}
if (snapshot === 'baseline') {
  const ledger = 'spec-heading-ranges.tsv.gz';
  for (const [key, , , role, , , operation, pointer, qualification, , reader] of reviewRows(ledger))
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger,
        classification: role === 'proposed-contract-example' ? 'M' : 'X',
        status: role,
        owner: [reader, pointer].filter(Boolean).join(' '),
        rationale: [operation, qualification].filter(Boolean).join(' '),
      });
}
if (snapshot === 'baseline') {
  const ledger = 'standing-refinements.tsv.gz';
  for (const [key, , , classification, grade, status, owner, rationale] of reviewRows(ledger))
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger,
        classification,
        status: grade + ': ' + status,
        owner,
        rationale,
      });
}
const predicates = new Map();
const assertions = new Map();
if (
  snapshot === 'baseline' &&
  path === 'openspec/changes/cross-project-dependencies/specs/cross-project-dependencies/spec.md'
) {
  for (const [, low, high, line, , status, classification, grade, count] of reviewRows(
    'delta-owner-spans.tsv',
  ))
    assertions.set(low + ':' + high, {
      line: +line,
      status,
      classification,
      grade,
      assertions: +count,
    });
}
if (snapshot === 'baseline') {
  for (const ledger of wholeClaimLedgers) {
    for (const [fileId, low, high, , , status, owner, rationale, classification] of reviewRows(
      ledger,
    ))
      if (fileId === id)
        addReading(low + ':' + high, { ledger, status, owner, rationale, classification });
  }
}
if (snapshot === 'baseline' && path === 'openspec/changes/test-axes/specs/test-axes/spec.md') {
  const ledger = 'test-axes-indexed-ranges.tsv.gz';
  for (const [key, , , , reading, scope, owner, , , , rationale] of reviewRows(ledger)) {
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger,
        classification: reading === 'native heading' ? 'X' : 'M',
        status: scope + ': ' + reading,
        owner,
        rationale,
      });
  }
}
if (
  snapshot === 'baseline' &&
  path === 'openspec/changes/design-system-foundation/specs/ui-catalogue/spec.md'
) {
  const ledger = 'screen-catalogue-ranges.tsv';
  for (const [fileId, low, high, , , grade, owner, rationale] of reviewRows(ledger)) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger,
        classification: 'M',
        status: grade,
        owner,
        rationale,
      });
  }
}
if (snapshot === 'baseline' && deltaCapability(path)) {
  for (const ledger of ['connected-graph-ranges.tsv.gz', 'migration-protocol-claims.tsv.gz'])
    for (const [fileId, low, high, initial, , decision, owners, assessment] of reviewRows(ledger))
      if (fileId === id)
        addReading(low + ':' + high, {
          ledger,
          classification: decision === 'structure' ? 'X' : initial,
          decision,
          owners,
          assessment,
        });
}
if (
  snapshot === 'baseline' &&
  ['docs/findings/checks-that-cannot-fail.md', 'docs/findings/current.md'].includes(path)
) {
  for (const [fileId, , , low, high, , classification, status, owner, grade] of reviewRows(
    'root-migration-ranges.tsv.gz',
  ))
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'root-migration-ranges.tsv.gz',
        classification,
        status,
        owner,
        grade,
      });
  for (const [fileId, low, high, , classification, status] of reviewRows(
    'returned-error-claims.tsv',
  ))
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'returned-error-claims.tsv',
        classification,
        status,
      });
}
if (snapshot === 'baseline' && match[6] === 'text-record') {
  for (const [fileId, , , low, high, classification, status, witness, grade] of reviewRows(
    'record-custody-claims.tsv.gz',
  ))
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'record-custody-claims.tsv.gz',
        classification,
        status,
        witness,
        grade,
      });
}
if (snapshot === 'baseline' && match[6] === 'text-record') {
  for (const [span, owner, assertion, failure, sides, cells] of reviewRows(
    'bun-diff-receipts.tsv.gz',
  )) {
    if (span.startsWith(id + ':')) {
      const range = span.slice(id.length + 1).replace('-', ':');
      const comparison = {
        ledger: 'bun-diff-receipts.tsv.gz',
        classification: 'H',
        owner,
        assertion,
        failure,
        sides,
        cells,
      };
      const previous = supplement.get(range);
      addReading(range, comparison, previous ? { ...previous, comparison } : comparison);
    }
  }
}
if (snapshot === 'baseline' && match[6] === 'archived-change') {
  for (const [
    fileId,
    ,
    ,
    low,
    high,
    classification,
    status,
    owner,
    predecessor,
    grade,
  ] of reviewRows('archive-tail-claims.tsv.gz')) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'archive-tail-claims.tsv.gz',
        classification,
        status,
        owner,
        predecessor,
        grade,
      });
  }
}
if (snapshot === 'baseline' && match[6] === 'evidence-document') {
  for (const [fileId, , , low, high, classification, status, witness] of reviewRows(
    'evidence-breadth-claims.tsv.gz',
  )) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'evidence-breadth-claims.tsv.gz',
        classification,
        status,
        witness,
      });
  }
}
if (snapshot === 'baseline' && path.endsWith('.md')) {
  for (const [fileId, low, high, , classification, status, witness] of reviewRows(
    'markdown-structure.tsv.gz',
  )) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'markdown-structure.tsv.gz',
        classification,
        status,
        witness,
      });
  }
}
if (snapshot === 'baseline' && path.endsWith('.md')) {
  for (const [fileId, low, high, line, classification, header, fault, outcome, tests] of reviewRows(
    'recorded-faults.tsv.gz',
  )) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'recorded-faults.tsv.gz',
        classification,
        line,
        header,
        fault,
        outcome,
        tests,
      });
  }
}
if (snapshot === 'baseline' && path === 'openspec/changes/bound-registry-storage/verify.md') {
  for (const [
    ,
    ,
    ,
    low,
    high,
    classification,
    status,
    section,
    witness,
    grade,
    origin,
  ] of reviewRows('registry-journal-claims.tsv.gz')) {
    addReading(low + ':' + high, {
      ledger: 'registry-journal-claims.tsv.gz',
      classification,
      status,
      section,
      witness,
      grade,
      origin,
    });
  }
}
if (snapshot === 'baseline' && path.endsWith('/spec.md')) {
  for (const [fileId, low, high, line, role, scope, identifier] of reviewRows(
    'scenario-predicate-ranges.tsv.gz',
  )) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'scenario-predicate-ranges.tsv.gz',
        classification: 'M',
        line,
        role,
        scope,
        identifier,
      });
  }
}
if (snapshot === 'baseline' && path.startsWith('docs/twilight-structure/research/')) {
  for (const [
    fileId,
    ,
    ,
    low,
    high,
    classification,
    status,
    section,
    field,
    witness,
    grade,
  ] of reviewRows('research-boundary-claims.tsv.gz')) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'research-boundary-claims.tsv.gz',
        classification,
        status,
        section,
        field,
        witness,
        grade,
      });
  }
}
const focusedReads = {
  'docs/local-dev.md': 'local-setup-claims.tsv',
  'docs/2026-09-02-refactoring-plan.md': 'refactor-guidance.tsv',
  'docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md':
    'plan-project-port-claims.tsv.gz',
  'init-spec-prompt.md': 'init-brief-claims.tsv',
  'docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md': 'plan-patch-claims.tsv.gz',
};
if (snapshot === 'baseline' && Object.hasOwn(focusedReads, path)) {
  const ledger = focusedReads[path];
  for (const row of reviewRows(ledger)) {
    const [, low, high, classification, status] = row;
    const [owner, rationale] = ledger === 'init-brief-claims.tsv' ? row.slice(8) : row.slice(5);
    addReading(low + ':' + high, { ledger, classification, status, owner, rationale });
  }
}
if (snapshot === 'baseline' && deltaCapability(path)) {
  for (const [
    fileId,
    ,
    low,
    high,
    ,
    ,
    ,
    classification,
    status,
    basis,
    ,
    ,
    owners,
    oracle,
    limit,
  ] of reviewRows('delta-predicates-claims.tsv.gz')) {
    if (fileId === id)
      predicates.set(low + ':' + high, { classification, status, basis, owners, oracle, limit });
  }
  for (const [
    fileId,
    low,
    high,
    ,
    ,
    classification,
    status,
    owners,
    rationale,
    grade,
  ] of reviewRows('http-contract-claims.tsv.gz')) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'http-contract-claims.tsv.gz',
        classification,
        status,
        owners,
        rationale,
        grade,
      });
  }
}
if (
  snapshot === 'baseline' &&
  path === 'openspec/changes/observability-environment-parity/verify.md'
) {
  for (const [fileId, low, high, , , classification, status, witness, grade] of reviewRows(
    'parity-report-claims.tsv.gz',
  )) {
    if (fileId === id)
      addReading(low + ':' + high, {
        ledger: 'parity-report-claims.tsv.gz',
        classification,
        status,
        witness,
        grade,
      });
  }
}
if (snapshot === 'baseline' && path.endsWith('.txt')) {
  for (const [key, , , , basis] of reviewRows('dom-receipt-claims.tsv.gz')) {
    if (key.startsWith(id + ':'))
      addReading(key.slice(id.length + 1).replace('-', ':'), {
        ledger: 'dom-receipt-claims.tsv.gz',
        classification: 'X',
        basis,
      });
  }
}
if (snapshot === 'baseline') {
  for (const { name, applies, fields } of partLedgers) {
    if (!applies(path, match[6])) continue;
    for (const row of reviewRows(name)) {
      const part = fields(row);
      if (!part || part[0] !== id) continue;
      const [, low, high, kind, owner, observation] = part;
      parts.push({ ledger: name, start: +low, end: +high, kind, owner, observation });
    }
  }
}
function decisionsForPath() {
  if (snapshot !== 'baseline') return [];
  if (path === 'LLM_README.md') return reviewRows('index-claims.tsv');
  if (path === 'AGENTS.md')
    return reviewRows('root-claims.tsv').map(
      ([lines, claim, disposition, evidence, classification]) => [
        lines,
        classification,
        claim,
        disposition + ': ' + evidence,
      ],
    );
  return reviewRows('skill-decisions.tsv')
    .filter(([owner]) => owner === path)
    .map(([, ...fields]) => fields);
}
const decisions = decisionsForPath();
const historicalListings =
  snapshot === 'baseline' && path.startsWith('docs/superpowers/plans/')
    ? reviewRows('plan-source-listings.tsv').filter(([original]) => original === path)
    : [];

const architectureReviews = new Map(
  (snapshot === 'baseline'
    ? (designLedgers.get(path) ?? []).flatMap(reviewRows).filter(([fileId]) => fileId === id)
    : []
  ).map(([, low, high, , , classification, status, owners, rationale]) => [
    low + ':' + high,
    { classification, status, owners: owners.split(';'), rationale },
  ]),
);
const artifactReviews = new Map();
const ledgerForArtifact = /^openspec\/specs\/[^/]+\/spec\.md$/.test(path)
  ? 'live-contract-additional.tsv.gz'
  : deltaCapability(path)
    ? 'delta-additional.tsv.gz'
    : /^openspec\/changes\/(?!archive\/)[^/]+\/[^/]*(?:proposal|intent)[^/]*\.md$/i.test(path)
      ? 'proposal-claims.tsv.gz'
      : /^openspec\/changes\/[^/]+\/design\.md$/.test(path)
        ? 'change-design-claims.tsv.gz'
        : undefined;
if (snapshot === 'baseline' && ledgerForArtifact) {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, ledgerForArtifact)));
  for (const line of records.toString().split('\n')) {
    if (!line.startsWith(id + '\t')) continue;
    const [, low, high, , , classification, status, owners, rationale, coverage] = line.split('\t');
    artifactReviews.set(low + ':' + high, {
      ledger: ledgerForArtifact,
      classification,
      status,
      owners: owners.split(';'),
      rationale,
      coverage,
    });
  }
}
const operationalLedger = /^openspec\/changes\/[^/]+\/tasks\.md$/.test(path)
  ? 'task-review-claims.tsv.gz'
  : /^docs\/runbook-[^/]+\.md$/.test(path)
    ? 'runbook-audit-claims.tsv.gz'
    : undefined;
const operationalLedgers = operationalLedger ? [operationalLedger] : [];
if (path === 'openspec/changes/cross-project-dependencies/tasks.md')
  operationalLedgers.push('cross-project-task-claims.tsv.gz');
for (const ledger of snapshot === 'baseline' ? operationalLedgers : []) {
  for (const [fileId, , low, high, , , classification, status, owners, rationale] of reviewRows(
    ledger,
  )) {
    if (fileId === id)
      artifactReviews.set(low + ':' + high, {
        ledger,
        classification,
        status,
        owners,
        rationale,
      });
  }
}
const taskComments = reviewRows('open-task-comments.tsv').filter(
  (row) => snapshot === 'baseline' && row[0] === id,
);
const reviewedRanges = [];
if (snapshot === 'baseline') {
  for (const [ledger, decode] of [
    ['store-selection-ranges.tsv', (r) => [r[0] === id, r[2], r[3], r[4], r[5]]],
    ['module-check-repetitions.tsv', (r) => [r[0] === id, r[1], r[2], r[3], r[4]]],
    [
      'retained-plan-labels.tsv',
      (r) => [
        r[0] === path,
        r[1],
        r[2],
        'replaced repeated deferral',
        'current module label check in Packet I',
      ],
    ],
    ['apply-workflow-ranges.tsv', (r) => [r[0] === id, r[1], r[2], r[4], r[5]]],
    ['verify-template-lines.tsv', (r) => [r[0] === path, r[1], r[2], r[5], r[3]]],
  ])
    for (const row of reviewRows(ledger)) {
      const [matches, lo, hi, disposition, evidence] = decode(row);
      if (matches) reviewedRanges.push({ ledger, low: +lo, high: +hi, disposition, evidence });
    }
}
const archivedOrigins = new Map();
if (snapshot === 'baseline' && match[6] === 'archived-change') {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, 'archive-origin-spans.tsv.gz')));
  for (const line of records.toString().split('\n')) {
    if (!line.startsWith(id + ':')) continue;
    const [
      span,
      role,
      reading,
      sourceStart,
      sourceEnd,
      current,
      template,
      from,
      classification,
      owners,
    ] = line.split('\t');
    archivedOrigins.set(span, {
      role,
      reading,
      sourceBytes: sourceStart ? [+sourceStart, +sourceEnd] : undefined,
      current: current || undefined,
      template: template || undefined,
      transferredFrom: from || undefined,
      classification: classification || undefined,
      owners: owners || undefined,
    });
  }
}
const sourceLineContexts = new Map();
if (snapshot === 'baseline') {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, 'source-line-context.tsv.gz')));
  for (const line of records.toString().split('\n')) {
    if (!line.startsWith(id + ':')) continue;
    const [span, context, count] = line.split('\t');
    sourceLineContexts.set(span, { context, matchingSourceFiles: Number(count) });
  }
}
const mcpCatalog = new Map(
  reviewRows('mcp-catalog-claims.tsv')
    .filter(([, owner]) => snapshot === 'baseline' && path === owner)
    .map(([span, , lines, classification, basis]) => [span, { lines, classification, basis }]),
);
const otherReviews = new Map(
  reviewRows('other-text-claims.tsv')
    .filter(([, owner]) => snapshot === 'baseline' && owner === path)
    .map(([span, , , classification, basis]) => [span, { classification, basis }]),
);
const textRecordReviews = new Map();
if (snapshot === 'baseline' && match[6] === 'text-record') {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, 'text-record-claims.tsv.gz')));
  for (const row of records.toString().split('\n')) {
    if (!row.startsWith(id + ':')) continue;
    const [span, reading] = row.split('\t');
    textRecordReviews.set(span, { classification: 'X', reading });
  }
}
const capturedMarkdown = new Map();
if (snapshot === 'baseline' && match[6] === 'text-record') {
  const records = gunzipSync(
    readFileSync(resolve(import.meta.dir, 'captured-markdown-spans.tsv.gz')),
  );
  for (const line of records.toString().split('\n')) {
    if (!line.startsWith(id + ':')) continue;
    const [span, source, start, end, manifests] = line.split('\t');
    capturedMarkdown.set(span, {
      canonicalPath: files[Number(source) - 1][2],
      bytes: [+start, +end],
      manifests,
    });
  }
}
const markdownReceipts = new Map();
if (snapshot === 'baseline' && ['evidence-document', 'archived-change'].includes(match[6])) {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, 'markdown-receipts.tsv.gz')));
  for (const row of records.toString().split('\n')) {
    if (!row.startsWith(id + ':')) continue;
    const [span, reading, witness] = row.split('\t');
    markdownReceipts.set(span, {
      classification: reading.startsWith('reported-') ? 'H' : 'X',
      reading,
      witness,
    });
  }
}
const decisionParagraphs =
  snapshot === 'baseline' && match[6] === 'decision-record'
    ? reviewRows('decision-paragraphs.tsv')
        .filter(([fileId]) => fileId === id)
        .map(([, from, to, low, high, readings]) => ({
          from: Number(from),
          to: Number(to),
          lines: [Number(low), Number(high)],
          readings,
        }))
    : [];
const liveReviews = new Map(
  (snapshot === 'baseline' && /^openspec\/specs\/[^/]+\/spec\.md$/.test(path)
    ? reviewRows('live-contract-claims.tsv').filter(([fileId]) => fileId === id)
    : []
  ).map(([, , , , from, to, , classification, status, owners, , reason]) => [
    from + ':' + to,
    { classification, status, owners: owners.split(' | '), reason },
  ]),
);
const domainReviews = new Map();
if (snapshot === 'baseline' && /(?:^|\/)CONTEXT(?:-MAP)?\.md$/.test(path)) {
  const ledger = gunzipSync(readFileSync(resolve(import.meta.dir, 'domain-claims.tsv.gz')));
  for (const record of ledger.toString().split('\n')) {
    if (!record.startsWith(id + ':')) continue;
    const [span, classification, method, owner] = record.split('\t');
    domainReviews.set(span, {
      classification,
      method,
      owners: owner === '-' ? [] : owner.split(' | '),
    });
  }
}
const productPromptReviews = new Map();
if (snapshot === 'baseline' && match[6] === 'embedded-product-prompt') {
  const ledger = gunzipSync(readFileSync(resolve(import.meta.dir, 'product-prompt-claims.tsv.gz')));
  for (const row of ledger.toString().split('\n')) {
    if (!row.startsWith(id + ':')) continue;
    const [span, branch, classification, role, owner] = row.split('\t');
    productPromptReviews.set(span, { branch, classification, role, owners: owner.split(' | ') });
  }
}
const decisionClaims = new Map(
  (decisionParagraphs.length ? reviewRows('decision-claims.tsv') : [])
    .filter(([fileId]) => fileId === id)
    .map(([, from, to, , , , classification, method, owner]) => [
      from + ':' + to,
      { classification, method, owner: owner === '-' ? undefined : owner },
    ]),
);
const deltaReviews = new Map();
if (snapshot === 'baseline' && deltaCapability(path)) {
  const records = gunzipSync(readFileSync(resolve(import.meta.dir, 'delta-contract-claims.tsv.gz')))
    .toString()
    .split('\n');
  for (const record of records) {
    if (!record.startsWith(id + ':')) continue;
    const [spanId, , requirement, scenario, classification, status, owner, equalLiveSpan, reason] =
      record.split('\t');
    deltaReviews.set(spanId, {
      classification,
      status,
      requirementLine: requirement ? Number(requirement) : undefined,
      scenarioLine: scenario ? Number(scenario) : undefined,
      owner: owner || undefined,
      equalLiveSpan: equalLiveSpan || undefined,
      reason,
    });
  }
}
const skillReviews = new Map();
const additionalSkillReviews = new Map();
if (
  snapshot === 'baseline' &&
  (/^(?:\.agents\/skills|\.claude\/(?:commands|skills)|openspec\/schemas)\//.test(path) ||
    path === 'openspec/config.yaml')
) {
  const { reasons } = JSON.parse(
    readFileSync(resolve(import.meta.dir, 'skill-spans.json'), 'utf8'),
  );
  for (const [index, row] of reviewRows('skill-review-ranges.tsv').entries())
    reasons['range-' + (index + 2)] = row[3];
  const ledger = gunzipSync(
    readFileSync(resolve(import.meta.dir, 'skill-spans.tsv.gz')),
  ).toString();
  for (const row of ledger.split('\n')) {
    if (!row.startsWith(id + ':')) continue;
    const [spanId, , classification, basis, equalOwnerSpan, providerDerivation] = row.split('\t');
    skillReviews.set(spanId, {
      classification,
      basis,
      reason: reasons[basis],
      equalOwnerSpan: equalOwnerSpan || undefined,
      providerDerivation: providerDerivation || undefined,
    });
  }
  const additions = reviewRows('skill-additional-readings.tsv');
  const spans = gunzipSync(
    readFileSync(resolve(import.meta.dir, 'skill-additional-spans.tsv.gz')),
  ).toString();
  for (const row of spans.split('\n')) {
    if (!row.startsWith(id + ':')) continue;
    const [span, , initial, classification, status, readingRow, canonical, immediate, provider] =
      row.split('\t');
    const [, , , reading, sources] = additions[Number(readingRow) - 2];
    additionalSkillReviews.set(span, {
      initial,
      classification,
      status,
      reading,
      sources: sources === '-' ? undefined : sources.split(';'),
      canonical,
      immediate: immediate === '-' ? undefined : immediate,
      provider: provider === '-' ? undefined : provider,
    });
  }
}
const identicalSourcePaths = files
  .filter(
    (file) =>
      snapshot === 'baseline' &&
      file[1] === snapshot &&
      file[4] === oid &&
      file[6] === 'other' &&
      file[2] !== path &&
      Number(file[5]) > 40,
  )
  .map((file) => file[2]);
const historical = reviewRows('historical-source-copies.tsv').find(
  (row) => snapshot === 'baseline' && row[0] === id,
);
if (historical) {
  const [, capturedPath, , , , sourcePath, revision, blob] = historical;
  const resolved = execFileSync('git', ['rev-parse', revision + ':' + sourcePath], {
    encoding: 'utf8',
  }).trim();
  if (capturedPath !== path || blob !== oid || resolved !== oid)
    throw Error('Historical source identity differs for ' + path);
}
const bytes = execFileSync('git', ['cat-file', 'blob', oid], { maxBuffer: 96 * 1024 * 1024 });
if (
  createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex') !== oid
)
  throw Error('Bytes differ from snapshot');
if (mode === '120000') console.log('Alias to ' + bytes.toString());
for (const row of gunzipSync(readFileSync(resolve(import.meta.dir, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  if (!row.startsWith(id + '\t')) continue;
  const [, first, last, from, to, label, basis, owner] = row.split('\t');
  const [ownerId, ownerLine] = owner.split(':');
  const source = ownerId ? files[Number(ownerId) - 1][2] + ':' + ownerLine : undefined;
  const reviewed = decisions
    .filter(([ranges]) =>
      ranges.split(',').some((range) => {
        const [low, high = low] = range.split('-').map(Number);
        return low <= Number(last) && high >= Number(first);
      }),
    )
    .map(([lines, classification, claim, reason]) => ({ lines, classification, claim, reason }));
  console.log(
    JSON.stringify({
      lines: [Number(first), Number(last)],
      bytes: [Number(from), Number(to)],
      label,
      basis,
      decisionParagraph: decisionParagraphs.find((p) => p.from < Number(to) && p.to > Number(from)),
      decisionClaim: decisionClaims.get(from + ':' + to),
      artifactReview: artifactReviews.get(from + ':' + to),
      supplementalReview: supplement.get(from + ':' + to),
      supplementalReadings: readings.get(from + ':' + to),
      sourceListing: historicalListings
        .find(([, low, high]) => +low <= +first && +last <= +high)
        ?.slice(3, 5),
      assertionReview: assertions.get(from + ':' + to),
      predicateReview: predicates.get(from + ':' + to),
      patchMember: patchMembers.find((r) => +r[3] <= +from && +r[4] >= +to)?.[2],
      rangeDecisions: reviewedRanges.filter((r) => r.low <= +from && r.high >= +to),
      subclaims: parts.filter((r) => r.start < +to && r.end > +from),
      removedAuthoringComment: taskComments
        .find(([, , start, end]) => +start <= +from && +end >= +to)
        ?.slice(4),
      architectureReview: architectureReviews.get(from + ':' + to),
      liveContractReview: liveReviews.get(from + ':' + to),
      mcpCatalog: mcpCatalog.get(id + ':' + from + '-' + to),
      otherTextReview: otherReviews.get(id + ':' + from + '-' + to),
      archivedOrigin: archivedOrigins.get(id + ':' + from + '-' + to),
      capturedMarkdown: capturedMarkdown.get(id + ':' + from + '-' + to),
      textRecordReview: textRecordReviews.get(id + ':' + from + '-' + to),
      markdownReceipt: markdownReceipts.get(id + ':' + from + '-' + to),
      domainReview: domainReviews.get(id + ':' + from + '-' + to),
      productPromptReview: productPromptReviews.get(id + ':' + from + '-' + to),
      deltaContractReview: deltaReviews.get(id + ':' + from + '-' + to),
      skillSpanReview: skillReviews.get(id + ':' + from + '-' + to),
      additionalSkillReview: additionalSkillReviews.get(id + ':' + from + '-' + to),
      source,
      ...(identicalSourcePaths.length ? { identicalSourcePaths } : {}),
      ...(historical ? { historicalSource: historical[6] + ':' + historical[5] } : {}),
      ...(reviewed.length ? { reviewed } : {}),
      sourceLineContext: sourceLineContexts.get(id + ':' + from + '-' + to),
      text: bytes.subarray(Number(from), Number(to)).toString().trim(),
    }),
  );
}
