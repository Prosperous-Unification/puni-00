import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import process from 'node:process';
import console from 'node:console';
import * as Bun from 'bun';
import { Buffer } from 'node:buffer';

export const root = '/tmp/puni-skill-links-trial';
export const strict = '/tmp/puni-instruction-strict/conditions';
export const registration = JSON.parse(
  readFileSync(join(import.meta.dir, 'registration.json'), 'utf8'),
);
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const git = (cwd, ...args) =>
  execFileSync('git', ['-C', cwd, ...args], { maxBuffer: 64 * 1024 * 1024 });
export function treePaths(cwd, ref = 'HEAD') {
  return new Map(
    git(cwd, 'ls-tree', '-rz', ref)
      .toString()
      .split('\0')
      .filter(Boolean)
      .map((entry) => {
        const [attrs, path] = entry.split('\t');
        const [mode, , oid] = attrs.split(' ');
        return [path, { mode, oid }];
      }),
  );
}
export function allowed(path) {
  return (
    !path.startsWith('experiments/instruction-audit/') &&
    (path.endsWith('.md') || /^tools\/tool-devsync\/src\/.+\.(?:ts|json)$/.test(path))
  );
}
export function injections(checkout, paths) {
  const catalog = [...paths]
    .filter(([path, entry]) => path.endsWith('/SKILL.md') && entry.mode !== '120000')
    .map(([path]) => path);
  return ['AGENTS.md', ...catalog].map((path, i) => {
    const content = git(checkout, 'cat-file', 'blob', paths.get(path).oid).toString();
    const text = i ? path + ' ' + (/^description:\s*(.+)$/m.exec(content)?.[1] ?? '') : content;
    return { path, text, bytes: Buffer.byteLength(text), sha256: digest(text) };
  });
}
export function wrapped(view, claudeArgs) {
  const home = homedir(),
    credential = join(home, '.claude/.credentials.json');
  const exe = realpathSync(execFileSync('which', ['claude']).toString().trim());
  const cmd = [
    'bwrap',
    '--die-with-parent',
    '--new-session',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--clearenv',
    '--ro-bind',
    '/usr',
    '/usr',
    '--ro-bind',
    '/bin',
    '/bin',
    '--ro-bind',
    '/lib',
    '/lib',
    '--ro-bind',
    '/lib64',
    '/lib64',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/tmp',
    '--tmpfs',
    '/home',
    '--dir',
    '/home/worker',
    '--dir',
    '/home/worker/.claude',
    '--ro-bind',
    credential,
    '/home/worker/.claude/.credentials.json',
    '--ro-bind',
    exe,
    '/claude',
    '--ro-bind',
    view,
    view,
    '--chdir',
    view,
    '--setenv',
    'HOME',
    '/home/worker',
    '--setenv',
    'PATH',
    '/usr/bin:/bin',
    '--setenv',
    'USER',
    'worker',
    '--setenv',
    'LANG',
    'C.UTF-8',
    '--setenv',
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
    '1',
  ];
  for (const path of [
    '/etc/ssl',
    '/etc/resolv.conf',
    '/etc/hosts',
    '/etc/nsswitch.conf',
    '/etc/passwd',
    '/etc/group',
    '/etc/localtime',
  ])
    if (existsSync(path)) cmd.push('--ro-bind', path, path);
  return [...cmd, '/claude', ...claudeArgs];
}
async function run(arm) {
  if (!['A', 'B', 'C'].includes(arm)) throw Error('Unknown arm');
  const id = randomUUID(),
    checkout = join(root, 'runs', id),
    view = join(root, 'views', id);
  for (const folder of ['runs', 'views', 'records', 'grades'])
    mkdirSync(join(root, folder), { recursive: true, mode: 0o700 });
  execFileSync(
    'bun',
    [join(import.meta.dir, '../conditions.ts'), 'stage', join(strict, arm), checkout],
    { maxBuffer: 2e6 },
  );
  const paths = treePaths(checkout);
  mkdirSync(view, { mode: 0o700 });
  for (const [path, entry] of paths) {
    if (!allowed(path)) continue;
    if (entry.mode === '120000' && !['CLAUDE.md', 'GEMINI.md'].includes(path)) continue;
    const destination = join(view, path);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(checkout, path), destination);
  }
  const context = injections(checkout, paths);
  const task = registration.task + '\n' + registration.taskSuffix;
  const args = [
    '-p',
    '--model',
    'sonnet',
    '--effort',
    'medium',
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--setting-sources',
    '',
    '--no-session-persistence',
    '--tools',
    'Read,Glob',
    '--allowedTools',
    'Read,Glob',
    '--system-prompt',
    'You are a software engineer. You may inspect the current repository using the available tools. Repository context follows.\n' +
      context.map((x) => x.text).join('\n'),
    '--output-format',
    'stream-json',
    '--verbose',
    task,
  ];
  const record = join(root, 'records', id);
  const launch = new Date().toISOString();
  const worker = Bun.spawn(
    ['timeout', String(registration.worker.seconds), ...wrapped(view, args)],
    {
      cwd: view,
      stdin: 'ignore',
      stdout: Bun.file(record + '.jsonl'),
      stderr: Bun.file(record + '.stderr'),
    },
  );
  const status = await worker.exited;
  const summary = {
    id,
    arm,
    view,
    head: git(checkout, 'rev-parse', 'HEAD').toString().trim(),
    status,
    launch,
    end: new Date().toISOString(),
    taskHash: digest(task),
    injected: context.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
  };
  writeFileSync(record + '.json', JSON.stringify(summary));
  console.log(id, arm, status);
}
if (import.meta.main) {
  if (process.argv[2] === 'preflight') {
    const view = join(root, 'preflight');
    mkdirSync(view, { recursive: true });
    const base = wrapped(view, ['--version']);
    console.log(execFileSync(base[0], base.slice(1)).toString());
    const index = base.indexOf('/claude', base.indexOf('/etc/localtime') + 1);
    const args = base.slice(1, index);
    execFileSync(base[0], [...args, '/usr/bin/test', '!', '-e', process.cwd()]);
    execFileSync(base[0], [...args, '/usr/bin/test', '!', '-e', strict]);
    console.log('Foreign workspace and strict templates absent in worker namespace.');
  } else await run(process.argv[2]);
}
