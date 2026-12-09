import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

const rosterPath = 'tools/tool-devsync/fixtures/namespaced-migrations.tsv';
const rosterDigest = '5ced6846133518bdfc14656ed13ae5d1b8d59734fb0acb329fb25b2f8f445ec3';

/** Verify the working tree against the WBS migration blobs recorded at the directory move. */
export async function checkNamespacedMigrations(repository: string): Promise<number> {
  const root = await realpath(repository);
  const roster = await readFile(join(root, rosterPath));
  // Proof: omitting a recorded rollback row and changing its SQL passed the old prose inventory.
  if (createHash('sha256').update(roster).digest('hex') !== rosterDigest) {
    throw new Error(`Changed migration manifest: ${rosterPath}`);
  }

  const rows = roster.toString('utf8').trimEnd().split('\n');
  for (const row of rows) {
    const [expected, suffix] = row.split('\t');
    const path = join(root, 'apps/wbs/be-01/drizzle', suffix);
    // Proof: the old scan accepted a symlink to a byte-identical copy of a pinned migration.
    if (!(await lstat(path)).isFile() || (await realpath(path)) !== path) {
      throw new Error(`Expected a regular migration at its recorded path: ${suffix}`);
    }
    const bytes = await readFile(path);
    const blob = createHash('sha1')
      .update(`blob ${String(bytes.length)}\0`)
      .update(bytes)
      .digest('hex');
    if (blob !== expected)
      throw new Error(`Changed migration ${suffix}: expected Git blob ${expected}, found ${blob}`);
  }
  return rows.length;
}

if (import.meta.main) {
  const verified = await checkNamespacedMigrations('.');
  process.stdout.write(`Verified ${String(verified)} historical migration files\n`);
}
