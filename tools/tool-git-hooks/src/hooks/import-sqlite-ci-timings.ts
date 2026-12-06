import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

const project = 'libs/wbs/adapters/store-sqlite/';

/** Derives scheduling weights from passing case durations. Missing submillisecond timings
 * contribute zero. The emitted native file groups and summary must cover the checkout,
 * including files that register only type-level assertions. */
export function importSqliteTimings(transcript: string, head: string, inventory: string[]) {
  const lines = stripVTControlCharacters(transcript).split(/\r?\n/);
  if (
    !lines.some((line) =>
      line.startsWith('runtime phase start partition=heavy-wbs-store-sqlite head=' + head + ' '),
    ) ||
    !lines.some((line) =>
      /^runtime phase end partition=heavy-wbs-store-sqlite .* exit=0$/.test(line),
    )
  )
    throw new Error('Expected completed SQLite phase at exact baseline revision');
  const weights = new Map<string, { milliseconds: number }>();
  let current: { milliseconds: number } | undefined;
  let timed = 0,
    cases = 0,
    passed: number | undefined,
    skipped = 0,
    failed: number | undefined;
  let total: number | undefined, count: number | undefined, bun: string | undefined;
  for (const line of lines) {
    if (!line.startsWith('wbs-store-sqlite: ')) continue;
    const body = line.slice('wbs-store-sqlite: '.length).trim();
    let match: RegExpExecArray | null;
    if ((match = /^bun test v(\S+)/.exec(body))) bun = match[1];
    else if ((match = /^::group::(.+):$/.exec(body))) {
      const file = match[1];
      if (weights.has(file)) throw new Error('Invalid or duplicate SQLite file group: ' + file);
      current = { milliseconds: 0 };
      weights.set(file, current);
    } else if (body.startsWith('✓ ')) {
      if (!current) throw new Error('SQLite case outside a file group');
      cases++;
      match = /\[([\d.]+)ms\]$/.exec(body);
      if (match) {
        const ms = Number(match[1]);
        if (!Number.isFinite(ms)) throw new Error('Invalid SQLite case duration');
        timed++;
        current.milliseconds += ms;
      }
    } else if ((match = /^(\d+) pass$/.exec(body))) passed = Number(match[1]);
    else if ((match = /^(\d+) skip$/.exec(body))) skipped = Number(match[1]);
    else if ((match = /^(\d+) fail$/.exec(body))) failed = Number(match[1]);
    else if ((match = /^Ran (\d+) tests? across (\d+) files?\. /.exec(body))) {
      if (total !== undefined) throw new Error('Repeated SQLite test summary');
      total = Number(match[1]);
      count = Number(match[2]);
    }
  }
  if (
    !bun ||
    timed === 0 ||
    passed !== cases ||
    failed !== 0 ||
    total !== cases + skipped ||
    count !== weights.size ||
    count !== inventory.length ||
    inventory.some((name) => !weights.has(name))
  )
    throw new Error('SQLite log and baseline test inventory disagree');
  return {
    bun,
    cases: total,
    timed,
    files: Object.fromEntries(
      [...weights]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, file]) => [name, Math.round(file.milliseconds)]),
    ),
  };
}

if (import.meta.main) {
  const [log, head, run, job, artifact, attempt] = process.argv.slice(2);
  if (
    !log ||
    !head ||
    !/^[a-f0-9]{40}$/.test(head) ||
    ![run, job, artifact, attempt].every((value) => value && /^[1-9]\d*$/.test(value))
  )
    throw new Error('Expected nx-gate.log, head SHA, run ID, job ID, artifact ID and run attempt');
  const checked = Bun.spawnSync(
    ['git', 'ls-tree', '-r', '-z', '--name-only', head, '--', project],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  if (checked.exitCode !== 0) throw new Error(checked.stderr.toString());
  const inventory = checked.stdout
    .toString()
    .split('\0')
    .map((path) => path.slice(project.length))
    .filter((path) => /(?:^|[._])(?:test|spec)\.[cm]?[jt]sx?$/.test(path));
  const raw = readFileSync(log);
  const { bun, cases, timed, files } = importSqliteTimings(raw.toString('utf8'), head, inventory);
  const source = {
    head,
    run,
    job,
    artifact,
    attempt,
    bun,
    cases,
    timed,
    logSha256: createHash('sha256').update(raw).digest('hex'),
  };
  console.log(JSON.stringify({ version: 1, source, files }, null, 2));
}
