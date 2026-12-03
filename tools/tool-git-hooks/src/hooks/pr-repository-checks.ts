import { type } from 'arktype';

import { lintMigration } from './migration-lint';
import { scan } from './plaintext-secrets';
import { resolvePrBase } from './pr-merge-base';
import { findPrivateLeaks, parseIndex } from './private-nesting';

const migrationSpecimens = new Set(
  [
    'add-project',
    'add-setting-value',
    'rename-project-to-work-package',
    'space-holds-projects-people-teams',
    'widen-organization-audit-projects',
  ].map((name) => `tools/tool-git-hooks/src/hooks/fixtures/window-migrations/${name}.sql`),
);
const specSummary = type({ summary: { totals: { failed: '0', passed: 'number > 0' } } });

async function run(command: string[], capture = false, env = process.env): Promise<string> {
  const child = Bun.spawn(command, {
    env,
    stdout: capture ? 'pipe' : 'inherit',
    stderr: 'inherit',
  });
  const [output, status] = await Promise.all([
    child.stdout ? new Response(child.stdout).text() : '',
    child.exited,
  ]);
  if (status !== 0) throw new Error(`${command.join(' ')} exited ${String(status)}`);
  return output;
}

/** Executes the repository checks against the tracked PR candidate using the established validators. */
async function checkRepository(): Promise<void> {
  const files = parseIndex(await run(['git', 'ls-files', '-s', '-z'], true));
  const leaks = findPrivateLeaks(
    process.cwd(),
    files.map(({ path }) => path),
    files,
  );
  if (leaks.length > 0) throw new Error(leaks.join('\n'));
  for (const { path } of files) {
    const finding = await scan(path);
    if (finding !== null) throw new Error(`Plaintext secret: ${finding.file}: ${finding.finding}`);
    if (path.endsWith('.sql') && !migrationSpecimens.has(path)) {
      const issue = await lintMigration(path);
      if (issue !== null) throw new Error(`${issue.file}: ${issue.reason}`);
    }
  }
  const base =
    process.env['EVENT_NAME'] === 'pull_request'
      ? resolvePrBase(process.env)
      : (await run(['git', 'rev-parse', '--verify', 'HEAD^'], true)).trim();
  const head = (await run(['git', 'rev-parse', '--verify', 'HEAD'], true)).trim();
  const changed = new Set(
    (
      await run(['git', 'diff', '--name-only', '--diff-filter=ACMRT', '-z', base, head, '--'], true)
    ).split('\0'),
  );
  const regularChanges = files
    .filter(({ mode, path }) => (mode === '100644' || mode === '100755') && changed.has(path))
    .map(({ path }) => path);
  for (let offset = 0; offset < regularChanges.length; offset += 256) {
    await run([
      process.execPath,
      'x',
      'prettier',
      '--check',
      '--ignore-unknown',
      '--',
      ...regularChanges.slice(offset, offset + 256),
    ]);
  }
  console.log(
    `Format scope ${base}..${head} has ${String(regularChanges.length)} changed tracked files.`,
  );
  await run([process.execPath, 'run', 'tools/tool-git-hooks/src/hooks/doc-caps.ts']);
  // Proof: an inherited clean/process filter failed document validation before this scoped override and passed with it.
  await run(
    [process.execPath, 'x', 'nx', 'run', 'tool-devsync:check:docs', '--skip-nx-cache'],
    false,
    {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  );
  const summary = await run(['./node_modules/.bin/openspec', 'validate', '--all', '--json'], true);
  const verified = specSummary.assert(JSON.parse(summary));
  console.log(
    `Secret, migration and format checks passed. OpenSpec validated ${String(verified.summary.totals.passed)} entries.`,
  );
}

if (import.meta.main) await checkRepository();
