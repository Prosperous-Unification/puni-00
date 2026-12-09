import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const args = process.argv.slice(2);
const [commit, path, context, range] = args;
if (
  args.length !== 4 ||
  !/^[0-9a-f]{40}$/.test(commit) ||
  !/^[\w./-]+$/.test(path) ||
  !/^\d+$/.test(context) ||
  !/^[1-9]\d*:[1-9]\d*$/.test(range)
) {
  throw new Error('Expected COMMIT PATH CONTEXT FIRST:LAST');
}

const diff = execFileSync(
  'git',
  [
    '--literal-pathspecs',
    '-c',
    'diff.suppressBlankEmpty=true',
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--abbrev=7',
    '--diff-algorithm=myers',
    '--indent-heuristic',
    '-U' + context,
    commit + '^!',
    '--',
    path,
  ],
  { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' },
);
const lines = diff.split('\n').slice(0, -1);
const [first, last] = range.split(':').map(Number);
// Proof: removing the upper bound made the out-of-range CLI test print a partial diff and exit 0.
if (last < first || last > lines.length) {
  throw new Error(`Excerpt ${range} is outside the Git diff for ${path}`);
}
writeFileSync(process.stdout.fd, lines.slice(first - 1, last).join('\n') + '\n');
