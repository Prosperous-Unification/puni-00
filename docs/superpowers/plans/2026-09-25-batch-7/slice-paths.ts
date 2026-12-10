import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [digest, codemod, ...patches] = process.argv.slice(2);
if (!digest || !codemod || !patches.length) {
  throw new Error('Expected a path set digest, the codemod path list and one or more Git patches.');
}

const paths = new Set(readFileSync(codemod, 'utf8').trimEnd().split('\n'));
for (const patch of patches) {
  const stats = execFileSync('git', ['apply', '--numstat', '-z'], {
    cwd: '/',
    input: readFileSync(patch),
    encoding: 'utf8',
  });
  for (const record of stats.split('\0').filter(Boolean)) {
    const [, , path] = record.split('\t');
    if (!path) throw new Error('Missing path in ' + patch);
    paths.add(path);
  }
}

const listing = [...paths].sort().join('\n') + '\n';
// Proof: substituting a different codemod path preserves the count and fails the digest test.
if (createHash('sha256').update(listing).digest('hex') !== digest) {
  throw new Error('Unexpected path set digest');
}
console.log(listing.slice(0, -1));
