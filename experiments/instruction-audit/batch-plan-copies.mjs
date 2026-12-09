import console from 'node:console';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const batchTwo = '29012e58084a7023ec3e1529d8ff51a9d3876021';
const batchOne = '49c5cfab5492d20759f7fe0adfe9ae41968b6049';
const directory = 'docs/superpowers/plans/2026-09-20-batch-2/';
const batchThree = '6962f0cd2fae031229a107c19543926bb387bb42';
const thirdDirectory = 'docs/superpowers/plans/2026-09-21-batch-3/';
const fourthDirectory = 'docs/superpowers/plans/2026-09-21-batch-4/';
const batchFour = 'c4de60039d6525c9fb33c728bd7027b669455d5f';
const firstDirectory = 'docs/superpowers/plans/2026-09-19-batch-1/';
const firstFrontend = 'apps/wbs/fe-01/src/modules/';

function treeFiles(revision, directories) {
  return execFileSync('git', ['ls-tree', '-r', '--name-only', revision, '--', ...directories], {
    encoding: 'utf8',
  })
    .trimEnd()
    .split('\n');
}

const inputs = [
  ...[
    ['g1-gate-installs-dependencies.md', ['bin/h2puni-gate-steps.sh', 'bin/h2puni-gate.test.sh']],
    [
      'g2-derive-devsync-pins.md',
      [
        'tools/tool-devsync/workspace-inventory.mjs',
        'tools/tool-devsync/src/workspace-inventory.test.ts',
        'tools/tool-devsync/src/repo-namespacing-handoff.test.ts',
      ],
    ],
    [
      '040-5-observability-serializer.md',
      treeFiles(batchThree, ['libs/wbs/adapters/observability/src']),
    ],
    [
      '050-6-command-services.md',
      treeFiles(batchThree, [firstFrontend + 'calendar-markers']).filter((path) =>
        path.endsWith('.ts'),
      ),
    ],
    [
      '050-4-frontend-fault-boundary.md',
      [
        'apps/wbs/fe-01/src/components/chrome/app-fault.tsx',
        'apps/wbs/fe-01/src/components/chrome/app-fault.test.tsx',
        'apps/wbs/fe-01/src/components/chrome/fault-boundary.tsx',
        'apps/wbs/fe-01/src/main.tsx',
        'apps/wbs/fe-01/src/main.test.tsx',
        'apps/wbs/fe-01/e2e/fault-boundary.spec.ts',
        'apps/wbs/fe-01/e2e/fault-boundary-probe.ts',
      ],
    ],
    [
      'u2-staffed-cell-clipping.md',
      [
        'apps/wbs/fe-01/src/components/wbs/plan-columns/estimates.tsx',
        'apps/wbs/fe-01/src/components/wbs/plan-estimates.test.tsx',
        'apps/wbs/fe-01/e2e/layout.spec.ts',
      ],
    ],
  ].map(([path, owners]) => [thirdDirectory + path, batchThree, owners]),
  ...[
    ['040-7-backend-boundary.md', 'apps/wbs/be-01/src/http/elysia/unexpected-failure'],
    ['040-8-mcp-boundary.md', 'apps/wbs/mcp-01/src/unexpected-tool-failure'],
    ['040-9-gateway-boundary.md', 'apps/wbs/gw-01/src/controller/unexpected-backend-failure'],
  ].map(([plan, owner]) => [
    fourthDirectory + plan,
    batchFour,
    [owner + '.ts', owner + '.test.ts'],
  ]),
  [
    fourthDirectory + 'burokrat-ambient-imports.md',
    batchFour,
    cliSources(batchFour, 'relationships', ['typescript.ts', 'relationships.test.ts']),
  ],
  [
    firstDirectory + '010-3-record-the-decision.md',
    batchOne,
    [
      'CONTEXT.md',
      'docs/adr/0029-services-have-a-kind-and-one-direction.md',
      ...treeFiles(batchOne, ['openspec/changes/service-taxonomy', 'openspec/changes/test-axes']),
    ],
  ],
  [
    firstDirectory + '010-5-short-command.md',
    batchOne,
    cliSources(batchOne, 'packaging', ['install.test.ts']),
  ],
  [
    firstDirectory + '020-8-classify-backend-services.md',
    batchOne,
    [
      'docs/code-organization/kinds.json',
      'tools/tool-devsync/src/service-kinds.ts',
      'tools/tool-devsync/src/service-kinds.test.ts',
    ],
  ],
  [
    firstDirectory + '040-3-plan-writer.md',
    batchOne,
    treeFiles(batchOne, [firstFrontend + 'plan-writer']),
  ],
  [
    firstDirectory + '040-6-directory-and-preferences.md',
    batchOne,
    treeFiles(batchOne, [
      firstFrontend + 'directory',
      firstFrontend + 'directory-management',
      'apps/wbs/fe-01/src/components/directory',
    ]),
  ],
  [
    firstDirectory + '040-6b-preferences.md',
    batchOne,
    treeFiles(batchOne, [firstFrontend + 'preferences', 'apps/wbs/fe-01/src/lib/remembered.ts']),
  ],
  [
    firstDirectory + '110-5-reword-current-documents.md',
    batchOne,
    [
      'docs/twilight-structure/names.md',
      'docs/twilight-structure/README.md',
      'docs/twilight-structure/CONTEXT.md',
      'tools/tool-devsync/src/repo-namespacing-handoff.test.ts',
    ],
  ],
  [
    directory + '010-6-templates.md',
    batchTwo,
    cliSources(batchTwo, 'templates', [
      'registry.ts',
      'template.ts',
      'verify.ts',
      'templates.test.ts',
    ]),
  ],
  [
    directory + '020-7-backend-startup.md',
    batchTwo,
    [
      'apps/wbs/be-01/src/boot.ts',
      'apps/wbs/be-01/src/boot.db.test.ts',
      'apps/wbs/be-01/src/main.ts',
    ],
  ],
  [
    directory + '040-1-chromium-proof.md',
    batchTwo,
    [
      'apps/wbs/fe-01/e2e/browser-packages-probe.ts',
      'apps/wbs/fe-01/e2e/browser-packages-bundle.ts',
      'apps/wbs/fe-01/e2e/browser-packages.spec.ts',
      'apps/wbs/fe-01/browser-packages.test.ts',
    ],
  ],
  [
    directory + '040-4-plan-feed.md',
    batchTwo,
    [
      'composition.ts',
      'contract.ts',
      'plan-feed.resource.ts',
      'plan-feed.feature.ts',
      'plan-feed.resource.test.ts',
      'plan-feed.feature.test.ts',
    ].map((name) => 'apps/wbs/fe-01/src/modules/plan-feed/' + name),
  ],
  [
    'docs/superpowers/plans/2026-09-19-batch-1/010-4-rule-model.md',
    batchOne,
    cliSources(batchOne, 'rules', [
      'rule.ts',
      'rule-policy.ts',
      'check.ts',
      'rules.test.ts',
      'registry.ts',
    ]),
  ],
  [
    'docs/superpowers/plans/2026-09-20-batch-2/010-7-rules.md',
    batchTwo,
    cliSources(batchTwo, 'rules', [
      'size-ratchet.ts',
      'kinds.ts',
      'direction.ts',
      'rules.test.ts',
      'rule.ts',
      'rule-policy.ts',
      'check.ts',
      'registry.ts',
    ]),
  ],
  [
    directory + '110-1-test-axes.md',
    batchTwo,
    [
      'tools/tool-devsync/src/test-levels.ts',
      'tools/tool-devsync/src/test-levels.test.ts',
      'tools/tool-devsync/src/scenario-coverage-cli.ts',
    ],
  ],
  [
    directory + '110-6-retire-upstream-sync.md',
    batchTwo,
    ['tools/tool-devsync/src/repo-namespacing-handoff.test.ts'],
  ],
  [
    directory + 'u1-estimate-cell-at-rest.md',
    batchTwo,
    [
      'apps/wbs/fe-01/src/components/wbs/plan-columns/estimates.tsx',
      'apps/wbs/fe-01/src/components/wbs/plan-estimates.test.tsx',
      'apps/wbs/fe-01/src/components/wbs/plan-read-and-write.test.tsx',
      'apps/wbs/fe-01/e2e/layout.spec.ts',
    ],
  ],
  [
    'docs/superpowers/plans/2026-09-19-batch-1/020-1-pin-and-install.md',
    batchOne,
    [
      'docs/superpowers/plans/2026-09-17-personal-package-adoption.md',
      'tools/tool-devsync/src/toolchain-pins.test.ts',
    ],
  ],
];

function cliSources(revision, folder, names) {
  const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', revision], {
    encoding: 'utf8',
  }).split('\n');
  return names.map((name) => {
    const suffix = '/cli/src/' + folder + '/' + name;
    const matches = paths.filter((path) => path.endsWith(suffix));
    if (matches.length !== 1) throw Error('Expected one ' + suffix + ' at ' + revision);
    return matches[0];
  });
}

function readGit(revision, path) {
  return execFileSync('git', ['show', revision + ':' + path], { encoding: 'utf8' });
}

// Three neighboring source lines provide context for a match. Keep ambiguous
// occurrences out of the ledger. Indentation varies inside Markdown lists.
function triples(lines, visit) {
  for (let i = 0; i + 2 < lines.length; i++) {
    const group = lines.slice(i, i + 3).map((line) => line.trim());
    if (group.join('').length >= 70 && group.filter((line) => /\w/.test(line)).length >= 2)
      visit(group.join('\n'), i);
  }
}
function sourceLines(node, lines, lookup, found) {
  if (node.type === 'code' && /^(tsx?|js|javascript|typescript|markdown)$/.test(node.lang)) {
    const first = node.position.start.line;
    const last = node.position.end.line;
    const inside = lines.slice(first, last - 1);
    if (
      inside.map((line) => line.trim()).join('\n') !==
      node.value
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
    )
      return;
    triples(inside, (group, offset) => {
      const hit = lookup.get(group);
      if (!hit) return;
      for (let n = 0; n < 3; n++) {
        const line = first + offset + n + 1;
        const where = hit.revision + ':' + hit.path + '#L' + (hit.index + n + 1);
        if (found.has(line) && found.get(line) !== where) found.set(line, null);
        else found.set(line, where);
      }
    });
  }
  for (const child of node.children ?? []) sourceLines(child, lines, lookup, found);
}

const files = readFileSync(join(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const matches = new Map();
for (const [path, revision, owners] of inputs) {
  const row = files.find((row) => row[1] === 'baseline' && row[2] === path);
  if (!row) throw Error('Missing original ' + path);
  const lookup = new Map();
  for (const owner of owners)
    triples(readGit(revision, owner).split('\n'), (group, index) =>
      lookup.set(group, lookup.has(group) ? null : { path: owner, revision, index }),
    );
  const original = readGit(baseline, path);
  const lines = original.split('\n');
  const found = new Map();
  sourceLines(fromMarkdown(original), lines, lookup, found);
  matches.set(row[0], { found, lines, path });
}
const output = [
  'file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tcoverage\towner\treading\tclass\tinitial_class',
];
for (const line of gunzipSync(readFileSync(join(import.meta.dir, 'claims.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1)) {
  const [id, first, last, start, end, initial] = line.split('\t');
  const plan = matches.get(id);
  if (!plan || first !== last) continue;
  const owner = plan.found.get(Number(first));
  if (owner)
    output.push(
      [
        id,
        start,
        end,
        first,
        last,
        'qualified',
        owner,
        'Source line present in a unique three-line listing match at the batch-results revision after trimming indentation.',
        'R',
        initial,
      ].join('\t'),
    );
  else if (
    plan.path.endsWith('/u1-estimate-cell-at-rest.md') &&
    /^\| (?:unchanged `main`|with U1.s change) *\|/.test(plan.lines[Number(first) - 1]) &&
    readFileSync(plan.path, 'utf8')
      .split('\n')
      .includes(plan.lines[Number(first) - 1])
  )
    output.push(
      [
        id,
        start,
        end,
        first,
        last,
        'qualified',
        baseline + ':' + plan.path + '#L' + first,
        'Original Chromium measurement row retained byte for byte for the next batch. Historical observation.',
        'H',
        initial,
      ].join('\t'),
    );
}
const target = join(import.meta.dir, 'batch-plan-copies.tsv.gz');
const receipt = output.join('\n') + '\n';
if (process.argv[2] === '--write') writeFileSync(target, gzipSync(receipt));
else if (process.argv[2] !== '--verify' || gunzipSync(readFileSync(target)).toString() !== receipt)
  throw Error('Historical listing receipts differ');
console.log(output.length - 1, 'original spans');
