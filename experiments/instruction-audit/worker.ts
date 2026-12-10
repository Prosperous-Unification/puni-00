// Run from the repository root after preparing the three condition commits.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import protocol from './protocol.json';

const directory = import.meta.dir;

const trial = process.argv[3] ?? '/tmp/puni-instruction-trial';
const modulePath = 'libs/wbs/domain/domain/src/workday.ts';
const testPath = modulePath.replace('.ts', '.test.ts');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function run(command: string[], cwd: string) {
  const process = Bun.spawnSync(command, { cwd, maxBuffer: 64 * 1024 * 1024 });
  if (process.exitCode !== 0) throw Error(process.stderr.toString() || command[0] + ' failed');
  return process.stdout.toString();
}

async function execute(arm: string, id: string) {
  const checkout = join(trial, 'runs', id);
  run(
    ['bun', join(directory, 'conditions.ts'), 'stage', join(trial, 'conditions', arm), checkout],
    directory,
  );
  const root = readFileSync(join(checkout, 'AGENTS.md'), 'utf8');
  const injected = [{ path: 'AGENTS.md', bytes: Buffer.byteLength(root), sha256: sha(root) }];
  const skills = run(['git', 'ls-files', '*/SKILL.md'], checkout)
    .trim()
    .split('\n')
    .filter(Boolean);
  let context = root;
  for (const path of skills) {
    const source = readFileSync(join(checkout, path), 'utf8');
    const description = /^description:\s*(.+)$/m.exec(source)?.[1] ?? '';
    const entry = path + ' ' + description;
    injected.push({ path, bytes: Buffer.byteLength(entry), sha256: sha(entry) });
    context += '\n' + entry;
  }
  const task =
    protocol.task +
    '\nUse Read and Glob as needed. Only read the workday module, callers, tests, and repository documentation or skills relevant to the task. Return only JSON {"edits":[{"path":"...","before":"exact unique source text","after":"replacement"}]}. The evaluator applies your edits and executes the tests. Limit changes to ' +
    modulePath +
    ' and ' +
    testPath +
    '.';
  const args = [
    'timeout',
    String(protocol.capSecondsPerWorker),
    'claude',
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
    '--disallowedTools',
    'Read(./.git/**)',
    'Read(./.aws/**)',
    'Read(./.sops.yaml)',
    '--system-prompt',
    'You are a software engineer. You may inspect the current repository using the available tools. Repository context follows.\n' +
      context,
    '--output-format',
    'stream-json',
    '--verbose',
    task,
  ];
  const output = join(trial, 'records', id + '.jsonl');
  const child = Bun.spawn(args, {
    cwd: checkout,
    stdin: 'ignore',
    stdout: Bun.file(output),
    stderr: Bun.file(output + '.stderr'),
  });
  const status = await child.exited;
  const record = {
    id,
    arm,
    status,
    injected,
    head: run(['git', 'rev-parse', 'HEAD'], checkout).trim(),
    taskHash: sha(task),
  };
  writeFileSync(join(trial, 'records', id + '.json'), JSON.stringify(record, null, 2));
  console.log(id, arm, status);
}
mkdirSync(join(trial, 'records'), { recursive: true, mode: 0o700 });
mkdirSync(join(trial, 'runs'), { recursive: true, mode: 0o700 });
const arm = process.argv[2];
if (!['A', 'B', 'C'].includes(arm)) throw Error('expected A, B or C');
await execute(arm, randomUUID());
