import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

async function run(argv: string[]) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    PYTHON_COLORS: '0',
  };
  delete env['NODE_OPTIONS'];
  delete env['BUN_OPTIONS'];
  const child = Bun.spawn(argv, { env, stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' });
  async function consume() {
    const decoder = new TextDecoder();
    let tail = '';
    for await (const chunk of child.stdout) {
      process.stdout.write(chunk);
      tail = (tail + decoder.decode(chunk, { stream: true })).slice(-65536);
    }
    return tail + decoder.decode();
  }
  const [code, tail] = await Promise.all([child.exited, consume()]);
  if (code !== 0 || child.signalCode !== null)
    throw new Error('Required Remote gate command failed: ' + argv.join(' '));
  return stripVTControlCharacters(tail);
}

function isolatedReceipts(output: string): readonly unknown[] {
  const summary: unknown = JSON.parse(output.trimEnd().split('\n').at(-1) ?? '');
  if (
    !summary ||
    typeof summary !== 'object' ||
    !('completed' in summary) ||
    !Array.isArray(summary.completed)
  )
    throw new Error('Remote workers did not publish their terminal evidence');
  const workers: readonly unknown[] = summary.completed;
  return workers.map((worker) => {
    if (!worker || typeof worker !== 'object' || !('receipt' in worker))
      throw new Error('Remote worker terminal receipt is absent');
    return worker.receipt;
  });
}

/** Extract the fresh receipt from the existing Nx stream output. */
export function readRestReceipt(output: string, head: string): unknown {
  const matches = stripVTControlCharacters(output)
    .split('\n')
    .flatMap((line) => {
      const start = line.indexOf('{"head":');
      if (start < 0 || !line.includes('"leaf":"rest"')) return [];
      const receipt: unknown = JSON.parse(line.slice(start));
      if (!receipt || typeof receipt !== 'object' || !('head' in receipt) || receipt.head !== head)
        throw new Error('Remote rest receipt has the wrong head');
      return [receipt];
    });
  if (matches.length !== 1) throw new Error('Remote rest did not produce one fresh receipt');
  return matches[0];
}

/** Reuse the closed worker roster and the ordinary Nx rest target, including its Caddy edge. */
async function qualify(head: string | undefined) {
  const {
    TMPDIR: scratch,
    DASH_JOB_ID: job,
    DASH_JOB_REMOTE_SCOPE: scope,
    DASH_JOB_REMOTE_HEAD: admittedHead,
  } = process.env;
  if (!head || !/^[0-9a-f]{40}$/.test(head) || head !== admittedHead || !scratch || !job || !scope)
    throw new Error('Remote gate requires the admitted scope, head and evidence directory');
  // Proof: removing the override refusal reached scratch creation and failed with ENOENT.
  if (process.env['MCP_CADDY_BINARY'] !== undefined)
    throw new Error('Remote gate requires the pinned Caddy container');
  const evidence = await mkdtemp(join(scratch, 'gate-remote-'));
  const isolated = isolatedReceipts(
    await run([
      process.execPath,
      join(import.meta.dir, 'host-qualification.ts'),
      '--gate',
      head,
      evidence,
    ]),
  );
  const rest = readRestReceipt(
    await run([
      process.execPath,
      'x',
      'nx',
      'run',
      'tool-remote-scripts:test:ci:rest',
      `--head=${head}`,
      '--parallel=1',
      '--skip-nx-cache',
      '--output-style=stream',
    ]),
    head,
  );
  await writeFile(
    join(scratch, 'remote-gate-coverage.json'),
    JSON.stringify({
      head,
      job,
      isolated,
      rest,
      caddy: 'passed',
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
}

if (import.meta.main) await qualify(process.argv[2]);
