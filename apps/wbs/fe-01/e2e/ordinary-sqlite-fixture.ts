import { execFileSync } from 'node:child_process';

import { readOrdinaryFixture } from './ordinary-context';

interface FixtureWrite {
  readonly sql: string;
  readonly bindings: readonly (number | string)[];
}

/** Writes one fixture transaction through Bun against the validated ordinary run's SQLite file. */
export function writeOrdinaryFixture(writes: readonly FixtureWrite[]): void {
  const { databasePath } = readOrdinaryFixture();
  execFileSync(
    'bun',
    [
      '-e',
      `import { Database } from 'bun:sqlite';
const db = new Database(process.argv[1], { readwrite: true, create: false });
try {
  db.run('PRAGMA foreign_keys=ON');
  db.run('PRAGMA busy_timeout=3000');
  db.transaction(() => {
    for (const { sql, bindings } of JSON.parse(process.argv[2])) db.run(sql, bindings);
  })();
} finally {
  db.close();
}`,
      databasePath,
      JSON.stringify(writes),
    ],
    { stdio: 'pipe' },
  );
}
