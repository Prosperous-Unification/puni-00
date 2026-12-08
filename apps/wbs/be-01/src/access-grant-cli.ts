import { accessSync, constants } from 'node:fs';
import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';

import type { Command, StoreRefusal } from './access-grant-cli-store';

/**
 * The host operator's one path to an organization's super-admins outside the
 * product (`wbs-permissions` P21): for an organization where no super-admin
 * can act. It needs the host, not a login. Each write is one immediate
 * transaction of the access grant repository, so it runs beside a live
 * be-01. `--user` names a `users.id`, never a machine credential. There is no
 * `--force`: a non-member is admitted through onboarding first.
 */
const USAGE =
  'usage: DB_PATH=/path/plan.db bun access-grant-cli.ts grant-super-admin --organization <id> --user <id>\n' +
  '       … revoke-super-admin --organization <id> --user <id>';

/**
 * Every refusal the CLI models, each with its own exit code. A refusal is one
 * JSON line on stderr and nothing is written; anything else throws (exit 1).
 * A machine credential's id is refused as `machine_credential` rather than
 * the store's `not_a_member` (which it would earn as a `user` subject) or
 * `unknown_credential` (the store's word for a credential subject), so the
 * operator learns the id was a credential, not an absent account.
 */
const REFUSAL_EXIT_CODES = {
  malformed: 2,
  missing_database: 3,
  unreadable_database: 4,
  unknown_organization: 5,
  machine_credential: 6,
  not_a_member: 7,
  already_granted: 8,
  not_granted: 9,
  last_super_admin: 10,
} as const;

type Refusal =
  | { readonly refusal: 'malformed'; readonly reason: string; readonly usage: string }
  | {
      readonly refusal: 'missing_database' | 'unreadable_database';
      readonly path: string;
      readonly reason: string;
    }
  | StoreRefusal;

/**
 * The command `argv` names, or the refusal it earns. Validates the whole
 * invocation before the database is opened, so a malformed one touches nothing.
 */
function parseCommand(argv: readonly string[]): Command | Refusal {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: { organization: { type: 'string' }, user: { type: 'string' } },
      strict: true,
      allowPositionals: true,
    });
  } catch (cause) {
    // `parseArgs` throws only for the invocation it was given: an unknown flag,
    // a flag without its value. That is the modeled `malformed` refusal.
    return malformed(cause instanceof Error ? cause.message : String(cause));
  }
  const { values, positionals } = parsed;
  const [kind, ...extra] = positionals;
  if (positionals.length === 0)
    return malformed('name a command: grant-super-admin or revoke-super-admin');
  if (extra.length > 0) return malformed(`unexpected arguments: ${extra.join(' ')}`);
  if (kind !== 'grant-super-admin' && kind !== 'revoke-super-admin')
    return malformed(`unknown command ${kind}`);
  const organizationId = values.organization?.trim();
  if (organizationId === undefined || organizationId === '')
    return malformed('--organization <id> is required');
  const userId = values.user?.trim();
  if (userId === undefined || userId === '') return malformed('--user <id> is required');
  return { kind, organizationId, userId };
}

function malformed(reason: string): Refusal {
  return { refusal: 'malformed', reason, usage: USAGE };
}

/**
 * The refusal an absent database, or one not readable and writable by this
 * login, earns, or null when the file may be opened for reading and writing.
 * `unreadable_database` covers a mode-0 file, a readable but read-only file
 * and a file under a directory this login may not search. Checked before opening,
 * because `openExistingConnection` throws one undifferentiated error for both.
 *
 * Proof: 2026-11-08, the `unreadable_database` return replaced by
 * `process.exit(0)` failed `refuse an unreadable database, writing nothing`
 * (no refusal line) in `access-grant-cli.db.test.ts`, and the `ENOENT` branch
 * answering null failed `refuse a missing database without creating it` (the
 * open's own error, 17 stderr lines).
 *
 * @throws any other failure to reach the file (a directory path is opened and
 * throws there).
 */
function databaseRefusal(path: string): Refusal | null {
  try {
    accessSync(path, constants.R_OK | constants.W_OK);
    return null;
  } catch (cause) {
    const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
    const reason = cause instanceof Error ? cause.message : String(cause);
    if (code === 'ENOENT') return { refusal: 'missing_database', path, reason };
    if (code === 'EACCES' || code === 'EPERM')
      return { refusal: 'unreadable_database', path, reason };
    throw cause;
  }
}

/** Raw bytes, one line: Bun's console.error colours its output under FORCE_COLOR, which Nx sets. */
function refuse(refusal: Refusal): void {
  process.stderr.write(`${JSON.stringify(refusal)}\n`);
  process.exitCode = REFUSAL_EXIT_CODES[refusal.refusal];
}

/**
 * The operating-system login P21's committed audit row names as
 * `operator:<login>`.
 *
 * @throws when the login is empty, so no change is attributed to nobody.
 */
function operatorLogin(): string {
  const login = userInfo().username;
  if (login === '') throw new Error('the operating-system login is empty');
  return login;
}

const command = parseCommand(process.argv.slice(2));
if ('refusal' in command) refuse(command);
else {
  const dbPath = process.env['DB_PATH'];
  if (dbPath === undefined || dbPath === '') throw new Error('DB_PATH must be set');
  const unopenable = databaseRefusal(dbPath);
  if (unopenable !== null) refuse(unopenable);
  else {
    const login = operatorLogin();
    // Proof: with the store absent, the eager entry failed to load and the deferred entry returned malformed (2026-12-08).
    const { runCommand } = await import('./access-grant-cli-store');
    const refusal = await runCommand(command, dbPath, login);
    if (refusal !== null) refuse(refusal);
  }
}
