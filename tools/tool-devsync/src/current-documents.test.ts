import { chmod, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scratchAsync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const CHECKOUT = fileURLToPath(new URL('../../../', import.meta.url));
const CLI = join(CHECKOUT, 'tools/tool-devsync/src/check-documents.ts');
const EXEMPTIONS = 'docs/findings/current-document-check-exemptions.json';

function runGit(repository: string, args: string[]): void {
  const invocation = Bun.spawnSync(['git', '-C', repository, ...args], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
}

async function writeDocument(repository: string, path: string, source: string): Promise<void> {
  await mkdir(dirname(join(repository, path)), { recursive: true });
  await writeFile(join(repository, path), source);
}

async function createRepository(): Promise<string> {
  const repository = await scratchAsync('current-documents-');
  for (const group of ['apps', 'libs', 'tools']) await mkdir(join(repository, group));
  await writeDocument(repository, 'LLM_README.md', '# Routes\n\n`docs/guide.md`\n');
  await writeDocument(
    repository,
    'docs/guide.md',
    '# Guide\n\n## Details\n\n[Details](#details)\n',
  );
  await writeDocument(
    repository,
    EXEMPTIONS,
    JSON.stringify({ expires: '2099-12-31', entries: [] }),
  );
  await writeDocument(
    repository,
    'openspec/changes/archive/frozen/design.md',
    '# Historical\n\n[Frozen](missing.md)\n',
  );
  await writeDocument(
    repository,
    'docs/README.md',
    `# Documents

<!-- module-index ${JSON.stringify({
      schemaVersion: 1,
      moduleId: 'module.docs',
      memberships: [
        { kind: 'path', path: 'guide.md' },
        { kind: 'directory-prefix', prefix: 'findings', exclusions: [] },
      ],
      relationshipSelectors: [],
      applicableChecks: [],
      inapplicableSections: [
        { section: 'relationships', reason: 'No relationships in this fixture.' },
        { section: 'invariants', reason: 'No runtime invariant in this fixture.' },
        { section: 'checks', reason: 'The production checker validates this fixture.' },
      ],
      externalConsumers: { kind: 'none-known', knowledgeLimit: 'Only this fixture was inspected.' },
    })} -->

[Guide](guide.md#details)
`,
  );
  runGit(repository, ['init', '--initial-branch=main']);
  runGit(repository, ['add', '--all']);
  runGit(repository, [
    '-c',
    'user.name=Document Fixture',
    '-c',
    'user.email=docs@example.test',
    'commit',
    '-m',
    'fixture',
  ]);
  return repository;
}

async function invokeDocuments(args: string[]): Promise<{ code: number; output: string }> {
  const invocation = Bun.spawn([process.execPath, CLI, ...args], {
    cwd: CHECKOUT,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(invocation.stdout).text(),
    new Response(invocation.stderr).text(),
    invocation.exited,
  ]);
  return { code, output: stdout + stderr };
}

test('the production documents CLI validates the supplied checkout instead of its own source tree', async () => {
  const repository = await createRepository();
  const invocation = await invokeDocuments([repository]);
  expect(invocation.code, invocation.output).toBe(0);
  expect(invocation.output).toContain('Verified current documents and indexes');
}, 60_000);

test('a source link in an active delta still resolves after OpenSpec relocates the requirement', async () => {
  const repository = await createRepository();
  const spec = 'openspec/changes/calendar/specs/calendar/spec.md';
  const other = 'openspec/changes/calendar/notes.md';
  await writeDocument(repository, 'libs/chart.ts', 'export const days = 7;\n');
  await writeDocument(repository, other, '# Notes\n');
  const relative = '../../../../../libs/chart.ts';
  const examples = '\n[Decision](../../notes.md)\n\n```md\n[Example](' + relative + ')\n```\n';
  await writeDocument(repository, spec, '[Chart](' + relative + ')' + examples);
  runGit(repository, ['add', '--', spec, other, 'libs/chart.ts']);
  const broken = await invokeDocuments([repository]);
  expect(broken.code).toBe(1);
  expect(broken.output).toContain(spec + ' -> ' + relative);
  expect(broken.output).toContain('/libs/chart.ts');

  await writeDocument(repository, spec, '[Chart](/libs/chart.ts)' + examples);
  const corrected = await invokeDocuments([repository]);
  expect(corrected.output).toContain('Verified current documents and indexes');
  expect(corrected.code).toBe(0);
}, 60_000);

test('a proposal can move to its archive with working evidence and packet links', async () => {
  const repository = await createRepository();
  const proposal = 'openspec/changes/feature/proposal.md';
  const owner = 'libs/feature.test.ts';
  const sibling = 'openspec/changes/feature/specs/feature/spec.md';
  await writeDocument(repository, owner, 'export const count = 1;\n');
  await writeDocument(repository, sibling, '# Feature\n');
  const body =
    '[Scenarios](specs/feature/spec.md#feature)\n\n' +
    '[Owner][test]\n\n[test]: /libs/feature.test.ts\n\n```md\n[Example](absent.md)\n```\n';
  await writeDocument(repository, proposal, body);
  runGit(repository, ['add', '--', proposal, owner, sibling]);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await writeDocument(
    repository,
    proposal,
    body
      .replace('/libs/feature.test.ts', '../../../libs/feature.test.ts')
      .replace('#feature', '#missing'),
  );
  const broken = await invokeDocuments([repository]);
  expect(broken.output).toContain(
    proposal + ' -> ../../../libs/feature.test.ts (after archive use /libs/feature.test.ts)',
  );
  expect(broken.output).toContain('absent #missing');
  expect(broken.output).not.toContain('absent.md');
  expect(broken.code).not.toBe(0);
  await writeDocument(
    repository,
    proposal,
    body.replace('/libs/feature.test.ts', '/libs/missing.test.ts'),
  );
  const missing = await invokeDocuments([repository]);
  expect(missing.output).toContain('absent libs/missing.test.ts');
  expect(missing.code).not.toBe(0);
  for (const misplaced of [
    '/openspec/changes/feature/specs/feature/spec.md',
    '../feature/specs/feature/spec.md',
  ]) {
    await writeDocument(repository, proposal, body.replace('specs/feature/spec.md', misplaced));
    const stranded = await invokeDocuments([repository]);
    expect(stranded.output).toContain('after archive use specs/feature/spec.md#feature');
    expect(stranded.code).not.toBe(0);
  }
}, 60_000);

test('task, design and verification links keep their targets when the change moves', async () => {
  const repository = await createRepository();
  const packet = 'openspec/changes/chart';
  const files = ['tasks.md', 'design.md', 'verify.md', 'plan.md', 'brainstorm.md'];
  const links =
    '[Suite][suite] [Sibling](evidence/receipt.md) [Prior](/openspec/changes/older/verify.md)\n\n' +
    '[suite]: /libs/chart.ts#L1\n\n~~~md\n[Example](../../../libs/chart.ts)\n~~~\n';
  await writeDocument(repository, 'libs/chart.ts', 'export {};\n');
  await writeDocument(repository, packet + '/evidence/receipt.md', '# Receipt\n');
  await writeDocument(repository, 'openspec/changes/older/verify.md', '# Earlier receipt\n');
  for (const name of files) await writeDocument(repository, packet + '/' + name, links);
  runGit(repository, ['add', '--', 'libs/chart.ts', 'openspec/changes']);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  for (const name of files)
    await writeDocument(
      repository,
      packet + '/' + name,
      links
        .replace('[suite]: /libs/', '[suite]: ../../../libs/')
        .replace('](evidence/', '](/' + packet + '/evidence/')
        .replace('](/openspec/changes/older/', '](../older/'),
    );
  const moved = await invokeDocuments([repository]);
  for (const name of files) {
    const source = packet + '/' + name;
    expect(moved.output).toContain(
      source + ' -> ../../../libs/chart.ts#L1 (after archive use /libs/chart.ts#L1)',
    );
    expect(moved.output).toContain(
      source + ' -> /' + packet + '/evidence/receipt.md (after archive use evidence/receipt.md)',
    );
    expect(moved.output).toContain(
      source + ' -> ../older/verify.md (after archive use /openspec/changes/older/verify.md)',
    );
  }
  expect(moved.code).not.toBe(0);
}, 60_000);

test('links in live packet documents resolve to a checkout file, directory or heading', async () => {
  const repository = await createRepository();
  const packet = 'openspec/changes/chart';
  const files = ['tasks.md', 'design.md', 'verify.md', 'specs/chart/spec.md'];
  const links =
    '[Receipts](/libs/chart/) [Source](/libs/chart/owner.ts) [Section](/libs/chart.md#receipts)\n' +
    '\n```md\n[Example](absent.md)\n```\n';
  await writeDocument(repository, 'libs/chart/owner.ts', 'export {};\n');
  await writeDocument(repository, 'libs/chart.md', '# Receipts\n');
  for (const name of files) await writeDocument(repository, packet + '/' + name, links);
  runGit(repository, ['add', '.']);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  for (const name of files)
    await writeDocument(
      repository,
      packet + '/' + name,
      links.replace('owner.ts', 'lost.ts').replace('#receipts', '#gone'),
    );
  const broken = await invokeDocuments([repository]);
  for (const name of files) {
    expect(broken.output).toContain(
      packet + '/' + name + ' -> /libs/chart/lost.ts (absent libs/chart/lost.ts)',
    );
    expect(broken.output).toContain(packet + '/' + name + ' -> /libs/chart.md#gone (absent #gone)');
  }
  expect(broken.output).not.toContain('absent.md');
  expect(broken.code).toBe(1);
}, 60_000);

test('installed Claude skill directories load their repository entry points', async () => {
  const repository = await createRepository();
  const alias = '.claude/skills/architecture';
  const owner = '.agents/skills/architecture';
  const entry = owner + '/SKILL.md';
  await mkdir(join(repository, '.claude/skills'), { recursive: true });
  await writeDocument(repository, owner + '/guide.md', '# Notes');
  await symlink('../../' + owner, join(repository, alias));
  runGit(repository, ['add', '--all']);
  const missing = await invokeDocuments([repository]);
  expect(missing.code, missing.output).not.toBe(0);
  expect(missing.output).toContain(alias + '/SKILL.md');
  await writeDocument(repository, entry, '# Architecture');
  await writeDocument(repository, '.agents/skills/other/SKILL.md', '# Other');
  runGit(repository, ['add', '--all']);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await rm(join(repository, alias));
  await symlink('../../.agents/skills/other', join(repository, alias));
  const wrong = await invokeDocuments([repository]);
  expect(wrong.code, wrong.output).not.toBe(0);
  expect(wrong.output).toContain(entry);
  await rm(join(repository, alias));
  await symlink(join(repository, owner), join(repository, alias));
  const absolute = await invokeDocuments([repository]);
  expect(absolute.code, absolute.output).not.toBe(0);
  expect(absolute.output).toContain('repository-relative link');
  await rm(join(repository, alias));
  await writeDocument(repository, 'ignored-skill/SKILL.md', '# Local only');
  await writeDocument(repository, '.gitignore', 'ignored-skill/\n');
  await symlink('../../ignored-skill', join(repository, alias));
  const unpublished = await invokeDocuments([repository]);
  expect(unpublished.code, unpublished.output).not.toBe(0);
  expect(unpublished.output).toContain('skill entry point is not a repository file');
}, 60_000);

test('skill links resolve relative to the skill and fenced template links stay examples', async () => {
  const repository = await createRepository();
  const owner = '.agents/skills/architecture/SKILL.md';
  const guide = '.agents/skills/domain-modeling/ADR-FORMAT.md';
  const claudeGuide = '.claude/skills/architecture/GUIDE.md';
  const template = '\n\n```md\n[Example](somewhere.md)\n```\n';
  await writeDocument(repository, guide, '# Decision format\n');
  await writeDocument(repository, owner, '[Decision](../domain-modeling/ADR-FORMAT.md)' + template);
  await writeDocument(repository, claudeGuide, '[Decision](/' + guide + ')' + template);
  runGit(repository, ['add', '--', guide, owner, claudeGuide]);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await writeDocument(repository, owner, '[Decision](../domain-model/ADR-FORMAT.md)' + template);
  await writeDocument(repository, claudeGuide, '[Decision](missing.md)' + template);
  const broken = await invokeDocuments([repository]);
  expect(broken.output).toContain('absent .agents/skills/domain-model/ADR-FORMAT.md');
  expect(broken.output).toContain('absent .claude/skills/architecture/missing.md');
  expect(broken.code).not.toBe(0);
}, 60_000);

test('local decision tickets resolve prototype links against the checkout', async () => {
  const repository = await createRepository();
  const ticket = '.scratch/twilight-structure/issues/06-view.md';
  await writeDocument(repository, ticket, '[Prototype](../../../docs/guide.md#details)');
  runGit(repository, ['add', '--', ticket]);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await writeDocument(repository, ticket, '[Prototype](/tmp/old-worktree/docs/guide.md)');
  const broken = await invokeDocuments([repository]);
  expect(broken.output).toContain(
    ticket + ' -> /tmp/old-worktree/docs/guide.md (absent tmp/old-worktree/docs/guide.md)',
  );
  expect(broken.code).not.toBe(0);
}, 60_000);

test('a live spec resolves its local implementation link and ignores a fenced sample', async () => {
  const repository = await createRepository();
  const spec = 'openspec/specs/ownership/spec.md';
  const example = '\n\n```md\n[Sample](missing-example.ts)\n```\n';
  await writeDocument(repository, 'libs/owner.ts', 'export const owner = "scope";\n');
  await writeDocument(repository, spec, '[Implementation](../../../libs/owner.ts)' + example);
  runGit(repository, ['add', '--', spec, 'libs/owner.ts']);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await writeDocument(repository, spec, '[Implementation](../../../libs/renamed.ts)' + example);
  const broken = await invokeDocuments([repository]);
  expect(broken.output).toContain(spec + ' -> ../../../libs/renamed.ts (absent libs/renamed.ts)');
  expect(broken.output).not.toContain('missing-example.ts');
  expect(broken.code).not.toBe(0);
}, 60_000);

test.each([
  ['setext', 'Rendered heading\n----------------', 'rendered-heading'],
  ['quoted HTML attribute', '## <span title="a > b">Visible</span> heading', 'visible-heading'],
  ['inline code angle brackets', '## `<script>` title', 'script-title'],
])(
  'the production documents CLI resolves rendered heading text with %s',
  async (_name, heading, anchor) => {
    const repository = await createRepository();
    await writeDocument(
      repository,
      'docs/guide.md',
      `# Guide\n\n## Details\n\n${heading}\n\n[Heading](#${anchor})\n`,
    );
    const invocation = await invokeDocuments([repository]);
    expect(invocation.code, invocation.output).toBe(0);
    expect(invocation.output).toContain('Verified current documents and indexes');
  },
  60_000,
);

test('skill references cannot target a sample heading or HTML anchor inside code', async () => {
  const repository = await createRepository();
  const owner = '.agents/skills/example/SKILL.md';
  const target = '.agents/skills/example/GUIDE.md';
  await writeDocument(
    repository,
    target,
    ['# Guide', '', '```md', '## Example heading', '<a id="sample-link"></a>', '```'].join('\n'),
  );
  await writeDocument(
    repository,
    owner,
    '[Heading](GUIDE.md#example-heading) · [ID](GUIDE.md#sample-link)',
  );
  runGit(repository, ['add', '--', target, owner]);
  const invocation = await invokeDocuments([repository]);
  expect(invocation.code, invocation.output).not.toBe(0);
  expect(invocation.output).toContain(
    owner + ' -> GUIDE.md#example-heading (absent #example-heading)',
  );
  expect(invocation.output).toContain(owner + ' -> GUIDE.md#sample-link (absent #sample-link)');
}, 60_000);

test.each([
  ['missing link', '[Fault](missing.md)', 'absent docs/missing.md'],
  ['missing anchor', '[Fault](#missing)', 'absent #missing'],
  ['missing selector', '`bunx nx test absent-project`', 'absent-project'],
  [
    'legacy path',
    '`' + ['libs', 'domain', 'src', 'fault.ts'].join('/') + '`',
    'docs/guide.md:' + ['libs', 'domain', ''].join('/'),
  ],
])(
  'the production documents CLI refuses %s',
  async (_name, fault, diagnostic) => {
    const repository = await createRepository();
    await writeDocument(repository, 'docs/guide.md', `# Guide\n\n## Details\n\n${fault}\n`);
    const invocation = await invokeDocuments([repository]);
    expect(invocation.code, invocation.output).not.toBe(0);
    expect(invocation.output).toContain(diagnostic);
  },
  60_000,
);

test('the production documents CLI refuses an absent inline-code root route', async () => {
  const repository = await createRepository();
  await writeDocument(repository, 'LLM_README.md', '`docs/missing-runbook.md`\n');
  const invocation = await invokeDocuments([repository]);
  expect(invocation.code, invocation.output).not.toBe(0);
  expect(invocation.output).toContain('LLM_README.md -> docs/missing-runbook.md');
}, 60_000);

test.each(['absent', 'unreadable', 'malformed'] as const)(
  'the production documents CLI refuses %s exemption state',
  async (fault) => {
    const repository = await createRepository();
    const path = join(repository, EXEMPTIONS);
    if (fault === 'absent') await rm(path);
    if (fault === 'unreadable') await chmod(path, 0);
    if (fault === 'malformed') await writeFile(path, '{"expires":"2099-12-31","entries":{}}');
    try {
      const invocation = await invokeDocuments([repository]);
      expect(invocation.code, invocation.output).not.toBe(0);
      expect(invocation.output).toContain(
        fault === 'malformed' ? 'entries must be an array' : EXEMPTIONS,
      );
      if (fault === 'unreadable') expect(invocation.output).toContain('EACCES');
      if (fault === 'absent') expect(invocation.output).toContain('ENOENT');
    } finally {
      if (fault === 'unreadable') await chmod(path, 0o644);
    }
  },
  60_000,
);

test.each([
  [
    'expired',
    {
      expires: '2000-01-01',
      entries: [{ path: 'docs/guide.md', reason: 'Frozen', excuses: ['links'] }],
    },
    'expired',
  ],
  [
    'absent document',
    {
      expires: '2099-12-31',
      entries: [{ path: 'docs/absent.md', reason: 'Frozen', excuses: ['links'] }],
    },
    'absent exemption document',
  ],
  [
    'unneeded check',
    {
      expires: '2099-12-31',
      entries: [{ path: 'docs/guide.md', reason: 'Frozen', excuses: ['links'] }],
    },
    'unneeded exemption',
  ],
  [
    'unknown check',
    {
      expires: '2099-12-31',
      entries: [{ path: 'docs/guide.md', reason: 'Frozen', excuses: ['unknown'] }],
    },
    'unknown',
  ],
])(
  'the production documents CLI refuses %s exemptions',
  async (_name, exemptions, diagnostic) => {
    const repository = await createRepository();
    await writeFile(join(repository, EXEMPTIONS), JSON.stringify(exemptions));
    const invocation = await invokeDocuments([repository]);
    expect(invocation.code, invocation.output).not.toBe(0);
    expect(invocation.output).toContain(diagnostic);
  },
  60_000,
);

test('the production documents CLI refuses exemptions outside current documents', async () => {
  const repository = await createRepository();
  await writeFile(
    join(repository, EXEMPTIONS),
    JSON.stringify({
      expires: '2099-12-31',
      entries: [
        { path: 'openspec/changes/archive/frozen/design.md', reason: 'Frozen', excuses: ['links'] },
      ],
    }),
  );
  const invocation = await invokeDocuments([repository]);
  expect(invocation.code, invocation.output).not.toBe(0);
  expect(invocation.output).toContain(
    'non-current exemption document: openspec/changes/archive/frozen/design.md',
  );
}, 60_000);

test('the production documents CLI runs actual index membership validation', async () => {
  const repository = await createRepository();
  const path = join(repository, 'docs/README.md');
  await writeFile(
    path,
    (await readFile(path, 'utf8')).replace('"path":"guide.md"', '"path":"absent.md"'),
  );
  const invocation = await invokeDocuments([repository]);
  expect(invocation.code, invocation.output).not.toBe(0);
  expect(invocation.output).toContain('absent.md');
}, 60_000);

test('the production documents CLI refuses unexpected arguments', async () => {
  const invocation = await invokeDocuments(['.', 'unexpected']);
  expect(invocation.code, invocation.output).not.toBe(0);
  expect(invocation.output).toContain('usage: check-documents.ts [repository]');
});

test('the documents CLI checks the introduction and Language section of an active glossary', async () => {
  const repository = await createRepository();
  const path = 'CONTEXT.md';
  const title = '# Orders\n\n';
  const term = '\n\n## Language\n\n**Invoice**:\nA request for payment.\n';
  await writeDocument(repository, path, title + 'Order fulfillment.' + term);
  runGit(repository, ['add', '--all']);
  for (const [source, diagnostic] of [
    [title + '<!-- write later -->\n\n```text\nSome context.\n```' + term, 'context introduction'],
    [
      title + 'Orders go to billing.\n\nInvoices follow.\n\nCollection follows.' + term,
      '3 sentences',
    ],
    [title + 'Orders go to billing.\n\n```md\n## Language\n```', '## Language'],
    [title + '## Examples\n\nHere is some context.' + term, 'context introduction'],
  ]) {
    await writeDocument(repository, path, source);
    const run = await invokeDocuments([repository]);
    expect(run.output, source).toContain(diagnostic);
    expect(run.code, source).not.toBe(0);
  }
  await writeDocument(
    repository,
    path,
    title + 'Orders, e.g. preorders, use `v1.2`.\n\nSee the [guide](docs/guide.md).' + term,
  );
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
}, 60_000);

test('canonical glossary declarations are unique within their active context and heading', async () => {
  const repository = await createRepository();
  const scope = 'libs/twilight/CONTEXT.md';
  const term = '**Accepted outcome**:\nDefinition.\n';
  const section = '# Factory\nShared factory terminology.\n## Language\n\n### Levers\n\n';
  const examples =
    '\n**Accepted outcome**: an inline label.\n\n```md\n' +
    term +
    '```\n\n> **Accepted outcome**:\n> Example.\n\n#### Examples\n\n' +
    term +
    '\n' +
    term;
  await writeDocument(
    repository,
    'CONTEXT-MAP.md',
    '## Contexts\n\n- [Factory](./' +
      scope +
      ')\n- [WBS](CONTEXT.md)\n\n## Relationships\n\n- [Historical](fixtures/old/CONTEXT.md)\n',
  );
  await writeDocument(repository, 'CONTEXT.md', section + term);
  await writeDocument(repository, scope, section + term + examples + '\n### Delivery\n\n' + term);
  await writeDocument(repository, 'fixtures/old/CONTEXT.md', section + term + '\n' + term);
  runGit(repository, ['add', '--all']);
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
  await writeDocument(repository, scope, section + term + '\n  ' + term);
  const broken = await invokeDocuments([repository]);
  expect(broken.output).toContain(
    scope + ':10: duplicate glossary term "Accepted outcome" under "Levers" (first at line 7)',
  );
  expect(broken.code).not.toBe(0);
  await rm(join(repository, 'CONTEXT-MAP.md'));
  runGit(repository, ['add', '--all']);
  await writeDocument(repository, 'CONTEXT.md', section + term + '\n' + term);
  const single = await invokeDocuments([repository]);
  expect(single.output).toContain('CONTEXT.md:10: duplicate glossary term');
  expect(single.output).not.toContain(scope);
  expect(single.code).not.toBe(0);
});

test('the documents CLI enforces two sentences across canonical glossary definitions', async () => {
  const repository = await createRepository();
  const path = 'CONTEXT.md';
  const heading = '# Scheduling\nShared scheduling terminology.\n## Language\n\n';
  const entry =
    '**Estimate**:\nThree points, e.g. 0.5, 1 and 2.\nThe key is `a.b. C`. [Contract](CONTEXT.md)\n_Avoid_: Duration. Size.\n';
  await writeDocument(repository, path, heading + entry);
  runGit(repository, ['add', '--all']);
  const accepted = await invokeDocuments([repository]);
  expect(accepted.code, accepted.output).toBe(0);
  const third = entry.replace(' [Contract]', '\n\nOnly whole minutes are accepted. [Contract]');
  await writeDocument(repository, path, heading + third);
  const refused = await invokeDocuments([repository]);
  expect(refused.code, refused.output).not.toBe(0);
  expect(refused.output).toContain('Estimate');
  expect(refused.output).toContain('3 sentences');
}, 60_000);

test('the documents CLI requires glossary terms to have a definition before aliases or the next term', async () => {
  const repository = await createRepository();
  const path = 'CONTEXT.md';
  const heading = '# Scheduling\nShared scheduling terminology.\n## Language\n\n';
  const entries = [
    '**Estimate**:\n_Avoid_: Guess',
    '**Status**:\n<!-- Awaiting a definition. -->',
    '**Finish**:',
    '**Effort**:\nA quantity of work.',
    '**Plan**:',
  ];
  await writeDocument(repository, path, heading + entries.join('\n\n'));
  runGit(repository, ['add', '--all']);
  const missing = await invokeDocuments([repository]);
  expect(missing.code, missing.output).not.toBe(0);
  for (const term of ['Estimate', 'Status', 'Finish', 'Plan'])
    expect(missing.output).toContain('glossary term "' + term + '" has no definition');
  expect(missing.output).not.toContain('glossary term "Effort"');

  await writeDocument(
    repository,
    path,
    heading +
      [
        '**Estimate**:\n[Forecast](CONTEXT.md)\n_Avoid_: Guess',
        '**Status**:\n<!-- Clarification. -->\n\nA condition.',
        '**Finish**:\n\n- Delivery of the agreed work.',
        '**Plan**:\n`ProjectPlan`',
      ].join('\n\n'),
  );
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
}, 60_000);

test('the context map resolves Markdown references before checking each declared glossary', async () => {
  const repository = await createRepository();
  const map = 'CONTEXT-MAP.md';
  const path = 'apps/product/CONTEXT.md';
  const source = '# Product\nProduct terminology.\n## Language\n\n**Release**:\n_Avoid_: Launch\n';
  const route =
    '## Contexts\n\n- [**Product**][product glossary]\n\n[Product Glossary]: apps/product/CONTEXT.md\n';
  await writeDocument(repository, path, source);
  await writeDocument(repository, map, route);
  runGit(repository, ['add', '--all']);
  const reference = await invokeDocuments([repository]);
  expect(reference.code, reference.output).not.toBe(0);
  expect(reference.output).toContain(path + ':5: glossary term "Release" has no definition');

  await writeDocument(repository, path, source.replace('_Avoid_', 'A published version.\n_Avoid_'));
  const restored = await invokeDocuments([repository]);
  expect(restored.code, restored.output).toBe(0);
  await writeDocument(repository, map, route.replace(path, 'gone/CONTEXT.md'));
  const missing = await invokeDocuments([repository]);
  expect(missing.code, missing.output).not.toBe(0);
  expect(missing.output).toContain('absent gone/CONTEXT.md');
}, 60_000);

test('a multi-context map supplies a relationship inside its own section', async () => {
  const repository = await createRepository();
  const map = 'CONTEXT-MAP.md';
  const contexts = '## Contexts\n\n- [Planning](CONTEXT.md)\n- [Billing](billing/CONTEXT.md)\n';
  for (const path of ['CONTEXT.md', 'billing/CONTEXT.md'])
    await writeDocument(repository, path, '# Vocabulary\nTerms for this context.\n## Language\n');
  await writeDocument(repository, map, contexts);
  runGit(repository, ['add', '--all']);
  for (const empty of [
    '',
    '```md\n## Relationships\nPlanning sends invoices.\n```',
    '## Relationships\n\n<!-- Pending -->\n\n[link]: CONTEXT.md\n\n## Other\n\nUnrelated.',
  ]) {
    await writeDocument(repository, map, contexts + '\n' + empty);
    const refused = await invokeDocuments([repository]);
    expect(refused.code).not.toBe(0);
    expect(refused.output).toContain(
      'CONTEXT-MAP.md: describe how the contexts relate under ## Relationships',
    );
  }
  for (const described of [
    '### Events\n\nBilling consumes a planning event.',
    '```mermaid\ngraph LR\n  Planning --> Billing\n```',
  ]) {
    await writeDocument(repository, map, '## Relationships\n\n' + described + '\n\n' + contexts);
    const valid = await invokeDocuments([repository]);
    expect(valid.code, valid.output).toBe(0);
  }
}, 60_000);

test('every context map entry resolves a glossary and an empty map cannot disable validation', async () => {
  const repository = await createRepository();
  const map = 'CONTEXT-MAP.md';
  const product = 'apps/product/CONTEXT.md';
  await writeDocument(
    repository,
    product,
    '# Product\nProduct terminology.\n## Language\n\n**Release**:\n_Avoid_: Launch\n',
  );
  const first = '- [Shared](CONTEXT.md)\n';
  await writeDocument(repository, 'CONTEXT.md', '# Shared\nShared terminology.\n## Language\n');
  await writeDocument(repository, map, '## Contexts\n\n' + first);
  runGit(repository, ['add', '--all']);
  for (const entry of [
    '- Product\n',
    '- [Product](docs/guide.md)\n',
    '- [Product][unresolved]\n',
  ]) {
    await writeDocument(repository, map, '## Contexts\n\n' + first + entry);
    const skipped = await invokeDocuments([repository]);
    expect(skipped.output).toContain('CONTEXT-MAP.md:4: context has no local CONTEXT.md link');
    expect(skipped.code).not.toBe(0);
  }
  await writeDocument(repository, map, '## Relationships\n\n' + first);
  const empty = await invokeDocuments([repository]);
  expect(empty.output).toContain('CONTEXT-MAP.md: no glossaries listed under Contexts');
  expect(empty.code).not.toBe(0);

  const entry = '- Product uses **[the glossary](' + product + ')**. [Overview](docs/guide.md)\n';
  await writeDocument(
    repository,
    map,
    '## Contexts\n\n' +
      first +
      entry +
      '\n## Relationships\n\nProduct publishes releases to Shared.\n',
  );
  const routed = await invokeDocuments([repository]);
  expect(routed.output).toContain(product + ':5: glossary term "Release" has no definition');
  await writeDocument(
    repository,
    product,
    '# Product\nProduct terminology.\n## Language\n\n**Release**:\nA published version.\n',
  );
  const valid = await invokeDocuments([repository]);
  expect(valid.code, valid.output).toBe(0);
}, 60_000);
