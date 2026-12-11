import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const sourceCommit = 'd49fdad843aeb3e0de8fd20662793690fc4ec42a';
const seedCommit = '5a02e986fd0036a383b4c1e3b8feaceedcbef413';
const seedPath = 'openspec/changes/bun-scripts/script-inventory.md';
const seedDigest = '374432e28043986627c47362a1ac6220605a275f2ffc89f97f8f57a525df2fef';
const classifications = [
  'runtime',
  'configuration',
  'browser',
  'verification',
  'historical',
] as const;

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function readSeed() {
  const markdown = git('show', `${seedCommit}:${seedPath}`);
  if (createHash('sha256').update(markdown).digest('hex') !== seedDigest)
    throw new Error('The historical executable seed differs from its recorded digest');

  const sourcePaths = new Set(
    git('ls-tree', '--full-tree', '-r', '--name-only', '-z', sourceCommit).split('\0'),
  );
  const seen = new Set<string>();
  const entries = markdown
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => {
      const row = /^\|\s*`([^`]+)`\s*\|\s*([a-z]+)\s*\|$/.exec(line);
      if (!row) throw new Error('Invalid executable seed row ' + line);
      const [, path, label] = row;
      const classification = classifications.find((value) => value === label);
      if (classification === undefined)
        throw new Error('Invalid executable seed classification ' + label);
      if (!sourcePaths.has(path) || seen.has(path))
        throw new Error('Invalid or repeated historical executable path ' + path);
      seen.add(path);
      return { path, classification };
    });
  return { sourceCommit, entries };
}

if (import.meta.main) {
  if (process.argv.length > 2) throw new Error('Usage: bun historical-seed.ts');
  await Bun.write(Bun.stdout, JSON.stringify(readSeed(), null, 2) + '\n');
}
