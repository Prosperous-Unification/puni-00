import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const rootText = '# Repository\n\nUse Bun and Nx for workspace commands.\n';
const domainText =
  rootText +
  '\nSee CONTEXT-MAP.md for domain glossaries and openspec/specs/ for product contracts.\n';
const domains = new Set([
  'CONTEXT.md',
  'CONTEXT-MAP.md',
  'docs/assistant/CONTEXT.md',
  'docs/infra/CONTEXT.md',
  'docs/twilight-structure/CONTEXT.md',
  'docs/website/CONTEXT.md',
  'libs/shared/adapters/ui-core-01/CONTEXT.md',
]);
const productSpecs = new Set(
  [
    'authentication',
    'bounded-replay-sweep',
    'ctt-coordination',
    'gateway-request-deadlines',
    'http-endpoint-port',
    'live-plan-snapshot',
    'plan-command-registry',
    'plan-import',
    'plan-refresh',
    'project-assignment-reads',
    'realtime',
    'saved-plans',
    'scheduler-optimization',
    'scheduler-runtime-port',
    'team-removal-revisions',
    'wbs-domain',
    'workflow-identities',
  ].map((name) => 'openspec/specs/' + name + '/spec.md'),
);
const applicationInputs = new Set(['tools/harness-example/input-prompts/010.hello.md']);
const arms = ['A', 'B', 'C'] as const;

function git(cwd: string, args: string[], input?: string, env = process.env) {
  const proc = spawnSync('git', ['-c', 'gc.auto=0', ...args], {
    cwd,
    input,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) throw Error(args.join(' ') + '\n' + proc.stderr);
  return proc.stdout;
}

function inventory(repo: string, revision: string) {
  return git(repo, ['ls-tree', '-rz', revision])
    .split('\0')
    .filter(Boolean)
    .map((row) => {
      const tab = row.indexOf('\t');
      return { row, path: row.slice(tab + 1) };
    });
}

function isGuidance(path: string) {
  if (applicationInputs.has(path)) return false;
  return (
    /\.md(?:\.txt)?$/.test(path) ||
    /^(?:\.agents\/|\.claude\/|openspec\/schemas\/)/.test(path) ||
    path === 'openspec/config.yaml' ||
    path === 'skills-lock.json'
  );
}

function isDomain(path: string) {
  return domains.has(path) || productSpecs.has(path);
}

function digest(rows: string[]) {
  return createHash('sha256')
    .update(rows.join('\0') + '\0')
    .digest('hex');
}

function createCheckout(source: string, revision: string, target: string) {
  mkdirSync(target);
  git(target, ['init', '--quiet', '--initial-branch=main', '--template=']);
  git(target, [
    '-c',
    'protocol.file.allow=always',
    'fetch',
    '--no-auto-maintenance',
    '--no-tags',
    '--no-write-fetch-head',
    source,
    revision,
  ]);
  git(target, ['update-ref', 'refs/heads/main', revision]);
  git(target, ['read-tree', '-u', '-m', 'HEAD']);
  // Proof: staging a source with two commits exited 1 on the isolation check.
  if (
    git(target, ['status', '--porcelain=v1', '--untracked-files=all']) ||
    git(target, ['rev-list', '--all']).trim() !== revision ||
    git(target, ['remote']).trim() ||
    existsSync(join(target, '.git/objects/info/alternates'))
  ) {
    throw Error('Checkout isolation or cleanliness mismatch at ' + target);
  }
}

function generate(source: string, destination: string, strict: boolean) {
  mkdirSync(destination);
  const original = inventory(source, base);
  const preserved = new Set(
    original
      .filter(
        ({ path, row }) =>
          strict &&
          isGuidance(path) &&
          (row.startsWith('120000 ') || !/\.md(?:\.txt)?$/.test(path)),
      )
      .map(({ path }) => path),
  );
  const selectable = (path: string) => isGuidance(path) && !preserved.has(path);
  const shared = original.filter(({ path }) => !selectable(path));
  const sharedDigest = digest(shared.map(({ row }) => row));
  const objectStore = git(source, [
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'objects',
  ]).trim();
  const staging = mkdtempSync(join(tmpdir(), 'instruction-build-'));
  try {
    git(staging, ['init', '--quiet', '--bare', '--template=', '--initial-branch=main']);
    writeFileSync(join(staging, 'objects/info/alternates'), objectStore + '\n');
    const commitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Trial',
      GIT_AUTHOR_EMAIL: 'trial@example.invalid',
      GIT_COMMITTER_NAME: 'Trial',
      GIT_COMMITTER_EMAIL: 'trial@example.invalid',
      GIT_AUTHOR_DATE: '2000-01-01T00:00:00+0000',
      GIT_COMMITTER_DATE: '2000-01-01T00:00:00+0000',
    };
    const receipts = [];
    for (const arm of arms) {
      git(staging, ['read-tree', base]);
      if (arm !== 'A') {
        const removed = original.filter(
          ({ path }) => selectable(path) && !(arm === 'B' && isDomain(path)),
        );
        git(
          staging,
          ['--work-tree=' + staging, 'update-index', '--force-remove', '-z', '--stdin'],
          removed.map(({ path }) => path).join('\0') + '\0',
        );
        const blob = git(
          staging,
          ['hash-object', '-w', '--stdin'],
          arm === 'B' ? domainText : rootText,
        ).trim();
        git(staging, [
          '--work-tree=' + staging,
          'update-index',
          '--add',
          '--cacheinfo',
          '100644,' + blob + ',AGENTS.md',
        ]);
      }
      const tree = git(staging, ['write-tree']).trim();
      const commit = git(
        staging,
        ['-c', 'commit.gpgSign=false', 'commit-tree', tree],
        'Starting snapshot\n',
        commitEnv,
      ).trim();
      const target = join(destination, arm);
      createCheckout(staging, commit, target);
      const actual = inventory(target, 'HEAD');
      const expected = original.filter(
        ({ path }) =>
          arm === 'A' ||
          !selectable(path) ||
          path === 'AGENTS.md' ||
          (arm === 'B' && isDomain(path)),
      );
      // Proof: corrupting package.json’s listed blob in A exited 1 on this comparison.
      if (
        digest(actual.map(({ path }) => path)) !== digest(expected.map(({ path }) => path)) ||
        digest(actual.filter(({ path }) => !selectable(path)).map(({ row }) => row)) !==
          sharedDigest ||
        (arm === 'A' && tree !== git(source, ['rev-parse', base + '^{tree}']).trim())
      ) {
        throw Error('Tree did not match planned condition ' + arm);
      }
      const retainedGuidance = actual.filter(({ path }) => selectable(path));
      const receipt = {
        arm,
        commit,
        tree,
        files: actual.length,
        guidancePaths: retainedGuidance.length,
        guidanceRowsSha256: digest(retainedGuidance.map(({ row }) => row)),
      };
      receipts.push(receipt);
      console.log(arm, commit, target);
    }
    const manifest = {
      base,
      ...(strict ? { preservedMachineInputsAndAliases: [...preserved] } : {}),
      sharedPaths: shared.length,
      sharedTreeRowsSha256: sharedDigest,
      receipts,
    };
    writeFileSync(join(destination, 'conditions.json'), JSON.stringify(manifest, null, 2) + '\n');
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const [mode, origin, output] = process.argv.slice(2);
if (!origin || !output)
  throw Error(
    'Usage: bun conditions.ts generate|generate-strict SOURCE NEW_DIRECTORY | stage CONDITION NEW_CHECKOUT',
  );
if (mode === 'generate' || mode === 'generate-strict')
  generate(resolve(origin), resolve(output), mode === 'generate-strict');
else if (mode === 'stage')
  createCheckout(resolve(origin), git(origin, ['rev-parse', 'HEAD']).trim(), resolve(output));
else throw Error('Unknown command ' + mode);
