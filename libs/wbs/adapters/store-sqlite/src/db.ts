import { pathToFileURL } from 'node:url';

import { constants, Database, SQLiteError } from 'bun:sqlite';
import type { Logger } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { drizzle, type SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

import { createSqliteCleanupFailure } from './sqlite-cleanup';

export { SQLiteError };

const BUSY_TIMEOUT_MS = 5000;

/**
 * Compiled statements each connection keeps, raised from Bun's default of 20.
 *
 * Drizzle's Bun adapter compiles every statement through `Database.query`, which keeps the
 * most recent `Database.MAX_QUERY_CACHE_SIZE` statements per connection, keyed by SQL text.
 * One authenticated tool call issues about 80 distinct statements, so at 20 each was compiled
 * again on every request: `prepare` was 12.8% of be-01's CPU in the M10 load run
 * (`wbs-mcp-agent-surface` task 4.5). The bound stays, so SQL text that varies by value
 * (an `IN` list's length) cannot grow the cache without limit.
 *
 * The cache is private to its `Database`, so a replaced handle starts empty, and SQLite
 * recompiles a cached statement when another connection changed the schema (blue/green share
 * the file); `db.db.test.ts` observes both. `Database.MAX_QUERY_CACHE_SIZE` is a process-global
 * static that Bun reads on every miss, so importing this file sets it for every `Database` in the
 * process, including ones opened elsewhere.
 */
export const STATEMENT_CACHE_SIZE = 1024;
Database.MAX_QUERY_CACHE_SIZE = STATEMENT_CACHE_SIZE;

/**
 * The only place a SQLite connection is opened. An ESLint rule enforces that
 * (`bun:sqlite` is restricted everywhere else under `apps/wbs/be-01/src`), because
 * two of the three pragmas below are per-*connection* rather than stored in
 * the database file: a second connection opened directly with `new Database()`
 * silently runs with `busy_timeout=0` and `foreign_keys=OFF`.
 *
 * Blue/green runs two be-01 processes against one database file during a swap.
 * Without WAL, a writer takes an EXCLUSIVE lock that blocks readers too, and
 * with the default busy_timeout of 0 the other process fails instantly rather
 * than waiting. Both pragmas are load-bearing for zero-downtime deploys.
 */
export function openDatabase(dbPath: string): Database {
  return openWritableDatabase(dbPath, true);
}

function openWritableDatabase(dbPath: string, isCreateAllowed: boolean): Database {
  const db = new Database(dbPath, { create: isCreateAllowed, readwrite: true });
  return initializeDatabase(db, (client) => {
    // `run` rather than the deprecated `exec`; behavior is identical for these
    // single-statement PRAGMAs.
    client.run(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)};`);
    switchToWal(client);
    client.run('PRAGMA foreign_keys = ON;');
    // Asserted here, not left to the caller. Setting a PRAGMA is a request, not
    // a guarantee — SQLite reports the mode it actually adopted and does not
    // error when it declines, which is why `:memory:` quietly stays on
    // journal_mode=memory. Verifying at the point of opening also means the
    // check cannot be skipped by forgetting to call it: until now `assertPragmas`
    // had exactly one caller (repository/migrate.ts), so every other connection
    // would have been unverified.
    assertPragmas(client);
  });
}

/**
 * Owns a newly constructed native connection until initialization succeeds.
 * Failure finalizes its statements and closes synchronously before rethrowing the
 * original error. A failed close retains its acquired client in an identity-classified
 * aggregate with both errors and initialization as cause.
 * Successful initialization transfers the still-open connection to the caller.
 */
function initializeDatabase(db: Database, initialize: (client: Database) => void): Database {
  try {
    initialize(db);
    return db;
  } catch (cause) {
    const attempt: Parameters<typeof createSqliteCleanupFailure>[1] = {
      client: db,
      // eslint-disable-next-line @typescript-eslint/unbound-method -- retains the selected close; apply below uses its exact recorded native receiver and arguments
      original: db.close,
      receiver: db,
      args: [true],
      phase: 'initialization',
      state: 'not-entered',
      cause: undefined,
    };
    try {
      // Proof: removing close retained 30 malformed activation descriptors with native
      // handles held against GC in database-initialization.db.test.ts (2026-10-23).
      attempt.state = 'entered';
      attempt.original.apply(attempt.receiver, attempt.args);
      attempt.state = 'returned';
    } catch (closeFailure) {
      attempt.state = 'threw';
      attempt.cause = closeFailure;
      // Proof: removing aggregation replaced the primary refusal with the injected
      // cleanup error in the initialization/cleanup failure negative (2026-10-23).
      throw createSqliteCleanupFailure(cause, attempt);
    }
    throw cause;
  }
}

const WAL_SWITCH_ATTEMPTS = 100;
const WAL_SWITCH_PAUSE_MS = 50;

/**
 * Sets `journal_mode = WAL`, retrying `SQLITE_BUSY` and `SQLITE_BUSY_RECOVERY`
 * for up to 100 attempts 50 ms apart.
 *
 * A read-to-write lock upgrade refuses at once, but an exclusive rival can make each attempt
 * wait for the configured `busy_timeout`. Disable that handler during this bounded retry and
 * restore its original setting even when the switch fails.
 * Two processes opening one new file at the same moment meet exactly here, and without the
 * retry one of them fails to open with `database is locked`. mcp-01 hit this race in CI on its
 * own store; its `session-store.ts` carries the same retry.
 *
 * @param db A connection outside any transaction.
 * @param pause Waits between attempts; a test passes one that releases its rival's lock.
 * @throws If the busy timeout cannot be read, the last `SQLITE_BUSY` when every attempt is
 * refused (including WAL recovery contention), or any other error at once.
 */
export function switchToWal(
  db: Database,
  pause: (ms: number) => void = (ms) => {
    Bun.sleepSync(ms);
  },
): void {
  const configured = db.query<{ timeout: number }, []>('PRAGMA busy_timeout;').get();
  // Proof: a reader returning null made the malformed-timeout case refuse before any pragma.
  if (configured === null || !Number.isInteger(configured.timeout) || configured.timeout < 0) {
    throw new Error('SQLite did not report a valid busy timeout before the WAL switch');
  }
  // Proof: without this zero, an exclusive rival held the 20 ms handler for 100 attempts;
  // the adapter test observed 2053 ms against its 1000 ms bound.
  db.run('PRAGMA busy_timeout = 0;');
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        db.run('PRAGMA journal_mode = WAL;');
        return;
      } catch (cause) {
        // Proof: injecting SQLITE_BUSY_RECOVERY at the real locked pragma made
        // `waits out WAL recovery reported as an extended busy error` throw before retry.
        const busy =
          cause instanceof SQLiteError &&
          (cause.code === 'SQLITE_BUSY' || cause.code === 'SQLITE_BUSY_RECOVERY');
        // Proof: removing the non-BUSY branch made a read-only WAL switch pause 99 times
        // instead of throwing SQLITE_READONLY at once.
        if (!busy || attempt === WAL_SWITCH_ATTEMPTS) throw cause;
      }
      pause(WAL_SWITCH_PAUSE_MS);
    }
  } finally {
    // Proof: removing this restore made the rival-release case read 0 instead of 5000,
    // and the SQLITE_READONLY failure case read 0 instead of its caller's 1234.
    db.run(`PRAGMA busy_timeout = ${String(configured.timeout)};`);
  }
}

/**
 * The drizzle client the process runs on. It lives here, next to
 * `openDatabase`, because the ESLint rule that keeps `bun:sqlite` and the
 * drizzle bun adapter in this one file is what guarantees every connection
 * went through the pragma assertions above.
 *
 * `logger` is drizzle's own hook and is how a caller can count the statements a
 * repository method issues — `costs one statement however many workPackages there
 * are` in `work-package.test.ts` is the reason it is here, because "the owner's name
 * costs no extra query" is a claim about the number of round trips and nothing
 * about the returned rows can observe it. The process itself passes none, so
 * every production connection is silent as before.
 */
export function openDrizzle(dbPath: string, logger?: Logger): Drizzle {
  return drizzle({ client: openDatabase(dbPath), logger });
}

/**
 * The drizzle client type, re-exported so callers outside this folder can name
 * it without importing the adapter — the ESLint rule that confines
 * `drizzle-orm` to this directory is what guarantees every connection went
 * through the pragma assertions.
 */
export type Drizzle = SQLiteBunDatabase;

/** A drizzle client and the handle that closes the file underneath it. */
export interface Connection {
  db: Drizzle;
  close: () => void;
}

/**
 * A connection that can be closed again.
 *
 * The raw `Database` never leaves this file — reaching through drizzle's
 * `$client` from a caller is the bypass the import rule exists to stop — so the
 * close is handed out as a function instead. A process that exits without it
 * leaves a WAL to be recovered by whoever opens the file next, which during a
 * blue/green swap is the other colour, mid-request.
 *
 * The optional logger observes this connection's repository statements. It is
 * a diagnostic boundary; production leaves it absent and remains silent.
 *
 * `observeNativeTransaction` is a diagnostic hook for each Bun
 * `Database.transaction` wrapper Drizzle creates. Bun executes a successful
 * wrapper nested under an existing transaction as `SAVEPOINT` plus `RELEASE`,
 * and those native controls bypass Drizzle's query logger. The hook observes
 * the wrapper, not either SQL control separately.
 */
export function openConnection(
  dbPath: string,
  logger?: Logger,
  observeNativeTransaction?: () => void,
): Connection {
  const client = openDatabase(dbPath);
  if (observeNativeTransaction !== undefined) {
    const transaction = client.transaction.bind(client);
    client.transaction = (insideTransaction) => {
      observeNativeTransaction();
      return transaction(insideTransaction);
    };
  }
  return {
    db: drizzle({ client, logger }),
    close: () => {
      client.close();
    },
  };
}

/** Compares physical ownership even if another Drizzle wrapper aliases it. */
export function sharesSqliteClient(left: Drizzle, right: Drizzle): boolean {
  const first: unknown = Reflect.get(left, '$client');
  const second: unknown = Reflect.get(right, '$client');
  // Proof: omitting native identity validation admitted the opaque primary wrapper in the Space owner test.
  if (!(first instanceof Database) || !(second instanceof Database))
    throw new Error('Space preview native connection identity is unavailable');
  return first === second;
}

/** Opens a configured recovery connection without inventing an absent database. */
export function openExistingConnection(dbPath: string): Connection {
  // Proof: creation enabled here; missing-DB CLI negative observed a newly created file; watched 2026-10-13.
  const client = openWritableDatabase(dbPath, false);
  return wrapConnection(client, () => drizzle({ client }));
}

/**
 * Owns the two recovery/report clients through actual Drizzle construction. A wrapper
 * refusal closes once and preserves its primary; a close throw retains the acquired
 * original as cleanup UNKNOWN. A successful wrapper transfers the normal close to its caller.
 */
function wrapConnection(client: Database, wrap: () => Drizzle): Connection {
  let db: Drizzle;
  try {
    db = wrap();
  } catch (cause) {
    const attempt: Parameters<typeof createSqliteCleanupFailure>[1] = {
      client,
      // eslint-disable-next-line @typescript-eslint/unbound-method -- retains the selected close; apply below uses its exact acquired receiver and arguments
      original: client.close,
      receiver: client,
      args: [true],
      phase: 'connection-wrapper',
      state: 'not-entered',
      cause: undefined,
    };
    try {
      attempt.state = 'entered';
      // Proof: actual SC2 existing-wrapper known-close consumer required one production
      // close but received zero after 18 provenance checks. After repair, the SAME consumer
      // and eight controls passed 9/0 (2026-11-03); observed wrapper cleanup only.
      attempt.original.apply(attempt.receiver, attempt.args);
      attempt.state = 'returned';
    } catch (closeFailure) {
      attempt.state = 'threw';
      attempt.cause = closeFailure;
      throw createSqliteCleanupFailure(cause, attempt);
    }
    throw cause;
  }
  return {
    db,
    close: () => {
      client.close();
    },
  };
}

/** Fails loudly if the pragmas were not actually adopted. */
export function assertPragmas(db: Database): void {
  const journal = db.query<{ journal_mode: string }, []>('PRAGMA journal_mode;').get();
  const mode = journal?.journal_mode.toLowerCase();
  if (mode !== 'wal') {
    throw new Error(`expected journal_mode=wal, got ${mode ?? 'unknown'}`);
  }
  const busy = db.query<{ timeout: number }, []>('PRAGMA busy_timeout;').get();
  if (busy === null || busy.timeout < BUSY_TIMEOUT_MS) {
    throw new Error(
      `expected busy_timeout>=${String(BUSY_TIMEOUT_MS)}, got ${String(busy?.timeout)}`,
    );
  }
  // The third pragma, verified for the same reason as the other two. A SQLite
  // build without foreign key support accepts `PRAGMA foreign_keys = ON` and
  // reports 0 afterwards, so setting it proves nothing. The domain schema
  // declares foreign keys throughout and would then enforce none of them:
  // orphan rows would insert silently and surface as a missing parent much
  // later, in a read.
  const foreignKeys = db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys;').get();
  if (foreignKeys?.foreign_keys !== 1) {
    throw new Error(`expected foreign_keys=1, got ${String(foreignKeys?.foreign_keys)}`);
  }
}

/**
 * Turns this connection's busy waiting **off**, so a contended write lock is a
 * refusal at once rather than a wait.
 *
 * Here, next to {@link openDatabase}, because `busy_timeout` is this file's
 * jurisdiction: it is per-connection rather than stored in the file, and the
 * whole reason the ESLint rule confines `bun:sqlite` here is that a connection
 * opened elsewhere carries whatever timeout nobody set on it. This is the one
 * exception to the 5-second default that module argues for, and it is an
 * exception with a name rather than a stray `PRAGMA` in a repository.
 *
 * **It is asserted, for {@link assertPragmas}' reason.** Setting a PRAGMA is a
 * request; SQLite reports the value it adopted and does not error when it
 * declines. An unasserted call that quietly left the timeout at 5 s would turn
 * every save that meets a held lock into a five-second wait — the serialising
 * behaviour the refusal exists to prevent — and nothing downstream could tell,
 * because the error it eventually raises is the same `SQLITE_BUSY`.
 *
 * The save's writer calls this on the connection it opened for itself and
 * closes afterwards, so the setting cannot leak onto a handle anything else
 * uses (`repository/saved-plan.ts`).
 */
export function refuseToWaitForWriteLock(db: Drizzle): void {
  db.run(sql.raw('PRAGMA busy_timeout = 0'));
  const busy: { timeout: number } | undefined = db.get(sql.raw('PRAGMA busy_timeout;'));
  if (busy?.timeout !== 0) {
    throw new Error(`expected busy_timeout=0, got ${String(busy?.timeout)}`);
  }
}

/**
 * A transaction held open around the stores' own, which nest inside it as
 * savepoints (ADR 0007).
 *
 * A command batch no longer uses this: it is a {@link UnitOfWork}, and
 * `sqlite-unit-of-work.ts` writes those three statements itself. What is left
 * here is the **saved plan's** own use — its own connection, its own quota
 * check inside the write — and `drizzleReadTransaction` beside it.
 */
export function drizzleOuterTransaction(db: Drizzle): {
  begin(): void;
  commit(): void;
  rollback(): void;
} {
  return {
    begin() {
      // IMMEDIATE takes SQLite's write lock now rather than at the first write,
      // so a reader on another process cannot turn the batch into SQLITE_BUSY
      // halfway through.
      db.run(sql.raw('BEGIN IMMEDIATE'));
    },
    commit() {
      db.run(sql.raw('COMMIT'));
    },
    rollback() {
      db.run(sql.raw('ROLLBACK'));
    },
  };
}

/**
 * The read snapshot a capture holds open across many separate reads — see
 * `SavedPlanCaptureRepository`. Here beside {@link drizzleOuterTransaction} for
 * the same reason: the raw SQL is this file's to write.
 *
 * `DEFERRED`, not `IMMEDIATE`, and the difference is the whole point of a second
 * function. `IMMEDIATE` takes the write lock at `BEGIN`, which is right for a
 * command batch that is *going* to write and wrong for a capture that never
 * does: it would make every save block concurrent editing for the length of a
 * whole-work-package read. `DEFERRED` takes a read lock at the first statement, and
 * under WAL that pins the snapshot every later read in the block sees.
 *
 * **It must be held on a connection nothing else is using.** SQLite's
 * transaction state belongs to the connection, not to this object, so a
 * `BEGIN DEFERRED` on the process handle encloses every statement any other
 * in-flight request issues until it commits — a stranger's write becomes the
 * capture's to commit or to roll back. `boot.ts` opens exactly one connection
 * for the process and `bun:sqlite` has no pool, so "a connection nothing else
 * is using" means one the caller opened for itself with {@link openConnection}
 * and closes afterwards, or one {@link poolReadConnections} lent it alone. See `openspec/changes/saved-plans/design.md`,
 * "The topology found".
 */
export function drizzleReadTransaction(db: Drizzle): {
  begin(): void;
  commit(): void;
  rollback(): void;
} {
  return {
    begin() {
      db.run(sql.raw('BEGIN DEFERRED'));
    },
    commit() {
      db.run(sql.raw('COMMIT'));
    },
    rollback() {
      db.run(sql.raw('ROLLBACK'));
    },
  };
}

const readOnlyOwners = new WeakMap<Database, object>();

/** Pins the deferred transaction's database snapshot before notifying its observer. */
export function markReadSnapshot(db: Drizzle, snapshotOpened?: () => void): void {
  if (snapshotOpened === undefined) return;
  // Proof: omitting the read let a concurrent deletion remove an item from the saved input.
  db.get(sql`SELECT name FROM main.sqlite_schema LIMIT 1`);
  snapshotOpened();
}

/**
 * A read-only connection to an existing database file, for reports that must
 * leave the file byte for byte as they found it: no file is created, no
 * journal mode is set, and SQLite refuses writes to its main database. Opening a missing file
 * throws.
 */
export function openReadOnlyConnection(dbPath: string, logger?: Logger): Connection {
  const client = openReadOnlyDatabase(dbPath);
  const connection = wrapConnection(client, () => drizzle({ client, logger }));
  readOnlyOwners.set(client, Object.freeze({}));
  return connection;
}

/** A native-owner identity with no database capability; unavailable means this optional reuse is disabled. */
export type ReadEpoch =
  | {
      readonly kind: 'available';
      readonly owner: object;
      readonly version: number;
      readonly schema: number;
      readonly tempSchema: number;
      readonly changes: number;
    }
  | {
      readonly kind: 'unavailable';
      readonly reason: 'unregistered' | 'no_transaction' | 'attached';
    };

/**
 * Identifies the exact held snapshot of one registered readonly native owner, across pool loans.
 * Main commits, main/TEMP DDL and TEMP writes participate independently. Attachments decline
 * optional reuse because their snapshots are not described here. The token never exposes the
 * client or extends the loan. All queries still pass through its active Drizzle wrapper.
 * @throws on expired loans, absent native clients or malformed required native evidence.
 */
export function captureReadEpoch(db: Drizzle): ReadEpoch {
  const client: unknown = Reflect.get(db, '$client');
  // Proof: native-client omission admitted the missing-client boundary as unsupported (V114 native refusal test).
  if (!(client instanceof Database)) throw new Error('read epoch native client is unavailable');
  const owner = readOnlyOwners.get(client);
  // Proof: native-owner omission exposed writable owner evidence (V114 writable-owner test).
  if (owner === undefined) return { kind: 'unavailable', reason: 'unregistered' };
  const active: unknown = client.inTransaction;
  // Proof: native-state omission treated an injected undefined native state as no transaction (V114).
  if (typeof active !== 'boolean')
    throw new Error('read epoch native transaction state is malformed');
  // Proof: native-transaction omission admitted a readonly handle without a held snapshot (V114).
  if (!active) return { kind: 'unavailable', reason: 'no_transaction' };
  const schemas = db.all<{ name: unknown }>('PRAGMA database_list');
  let hasMain = false;
  let hasAttachment = false;
  for (const schema of schemas) {
    // Proof: native-schema omission reached the wrong main-absence refusal for a null schema name (V114).
    if (typeof schema.name !== 'string' || schema.name === '')
      throw new Error('read epoch schema identity is malformed');
    if (schema.name === 'main') hasMain = true;
    else if (schema.name !== 'temp') hasAttachment = true;
  }
  // Proof: native-main omission fabricated evidence from an injected empty native schema list (V114).
  if (!hasMain) throw new Error('read epoch main schema is absent');
  // Proof: native-attached omission admitted reuse with a real attached memory database (V114).
  if (hasAttachment) return { kind: 'unavailable', reason: 'attached' };
  return {
    kind: 'available',
    owner,
    version: readEpochInteger(db, 'PRAGMA main.data_version', 'data_version'),
    schema: readEpochInteger(db, 'PRAGMA main.schema_version', 'schema_version'),
    tempSchema: readEpochInteger(db, 'PRAGMA temp.schema_version', 'schema_version'),
    changes: readEpochInteger(db, 'SELECT total_changes() AS changes', 'changes'),
  };
}

function readEpochInteger(db: Drizzle, statement: string, key: string): number {
  const scalar = db.get<Record<string, unknown> | undefined>(statement)?.[key];
  // Proof: native-integer whole-guard omission admitted missing/string/negative/NaN native scalars (V114).
  if (typeof scalar !== 'number' || !Number.isSafeInteger(scalar) || scalar < 0)
    throw new Error(`read epoch integer is absent or malformed: ${key}`);
  return scalar;
}

/**
 * Acquires only the E37 stopped-window SOURCE on readonly media with no creating/writable mode.
 * The window owner must reject nonempty/nonregular WAL immediately before acquisition and after
 * close, and retain digest/full-ledger rechecks plus E36's external stopped-writer/poller/lock barrier.
 * SQLite immutable bypasses locking/change detection: this asserts that barrier, never proves it.
 * {@link https://sqlite.org/uri.html#uriimmutable}
 * The URL API preserves literal ?, #, % and spaces. Snapshots/capture/ordinary readers keep their
 * existing acquisition/recovery behavior. The caller owns one close, including close failure.
 */
export function openWindowSourceDatabase(dbPath: string): Database {
  // Proof: window-native-url-encoding changes/removes this production behavior boundary; observed named RED: opens the exact immutable source whose native filename contains URI delimiters. Actual production-path negative; no broader host/deployment claim.
  const uri = pathToFileURL(dbPath);
  // Proof: window-native-readonly-mode-tuple changes/removes this native mode tuple boundary; observed named RED: window native source acquisition refuses SQL writes without changing evidence; window native source acquisition never creates an absent escaped path. One combined mode proof: immutable alone also enforces readonly, so both assertions must be compromised to admit the real DELETE. No independent-bit write-bypass claim.
  // Proof: window-native-immutable-readonly-media changes/removes this native capability prerequisite boundary; observed named RED: verifies a WAL-header report with absent source sidecars and denied artifact writes. Reached WAL2/2, absent source sidecars, and real EACCES directory controls. Earlier writable/existing-sidecar positives are insufficient.
  uri.searchParams.set('immutable', '1');
  // Proof: window-native-readonly-flag-prerequisite changes/removes this native dependency prerequisite boundary; observed named RED: opens the exact immutable source whose native filename contains URI delimiters. Removing the access-mode bit invalidates native flags. It does not demonstrate writable admission; immutable also forces readonly.
  // Proof: window-native-uri-flag changes/removes this native dependency prerequisite boundary; observed named RED: opens the exact immutable source whose native filename contains URI delimiters. Installed Bun requires URI interpretation for this escaped file URL. This is an acquisition prerequisite fault, not evidence of a successful write bypass.
  return new Database(uri.href, constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI);
}

/** Open an existing SQLite file without creating it or changing its journal mode. */
export function openReadOnlyDatabase(dbPath: string): Database {
  // Proof: opening without `readonly` made `refuses every write through the
  // read-only connection` in `organization-selection-preview.db.test.ts`
  // delete the memberships; watched 2026-09-28.
  const client = new Database(dbPath, { readonly: true, create: false });
  return initializeDatabase(client, (database) => {
    database.run(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)};`);
  });
}

/**
 * Runs `read` on a connection of its own inside one `BEGIN DEFERRED` read
 * transaction, then commits and closes it: the committed state at one
 * instant, never a batch's uncommitted writes on the process connection and
 * never another process's commit landing between two of its statements.
 *
 * What `read` answers must be plain data and must not keep `db`: on return the
 * connection is closed or, when it came from {@link poolReadConnections}, lent
 * to the next observation, where a kept handle would read inside another
 * caller's snapshot. A pooled handle throws on any use after its release.
 *
 * @throws what `read` throws; an AggregateError of that and the rollback's
 * failure when the rollback fails too.
 */
export async function observeCommitted<T>(
  openConnection: () => Connection,
  read: (db: Drizzle) => Promise<T> | T,
): Promise<T> {
  const connection = openConnection();
  try {
    const transaction = drizzleReadTransaction(connection.db);
    // Proof: omitting BEGIN failed the claim-observation path with no active transaction at settlement.
    transaction.begin();
    try {
      const captured = await read(connection.db);
      // Proof: omitting commit failed the successful owned claim observation: its close saw an active transaction.
      transaction.commit();
      return captured;
    } catch (failure) {
      // Proof: omitting rollback failed the owned claim trusted-state read failure: its close saw an active transaction.
      try {
        transaction.rollback();
      } catch (rollbackFailure) {
        // Proof: rethrowing the read's failure alone made `reports a read failure and its failed
        // rollback together` (db.db.test.ts) lose the rollback's; watched 2026-10-28.
        throw new AggregateError(
          [failure, rollbackFailure],
          'an observation failed and its read transaction did not roll back',
          { cause: rollbackFailure },
        );
      }
      throw failure;
    }
  } finally {
    // Proof: omitting close failed the owned claim success case (zero closes); the
    // claim lifecycle tests also require a closed native handle on refusal, throw, and BEGIN failure.
    connection.close();
  }
}

/** Read-only connections one source lifetime reuses; see {@link poolReadConnections}. */
export interface ReadConnectionPool {
  /** An idle connection, or a new one: the caller's alone until it calls `close`. */
  acquire(): Connection;
  /** Closes every idle connection; a connection released afterwards is closed too. */
  close(): void;
}

/**
 * Reuses the read-only connections {@link observeCommitted} opens, so each observation does not
 * open a file and compile its statements again (about a tenth of be-01's CPU per call under the
 * M10 load run, `wbs-mcp-agent-surface` task 4.5).
 *
 * States: each connection `open()` made is idle, lent or closed; the pool is open or closed.
 * Events: `acquire` lends an idle connection (or a new one; none while closed); a lent handle's
 * first `close` releases it, back to idle only while the pool is open, below `idleLimit` idle
 * and outside a transaction, else closed; later `close` calls do nothing; the pool's `close`
 * closes every idle one. Invariants, held by `db.pool.model.db.test.ts`: connections open equal
 * idle plus lent; none is lent twice; none is idle once the pool closed; and with no lent
 * connection inside a transaction, no snapshot blocks a full WAL checkpoint, so the next
 * `BEGIN DEFERRED` reads the state committed by then.
 *
 * A lent handle's `db` throws on any use after its release, so a handle a read kept cannot read
 * inside the next borrower's snapshot. The pool belongs to one source, whose `close` drains
 * idle connections; outstanding loans close physically when released afterwards. Like the process connection,
 * a pooled one keeps the file it opened: a database replaced by rename while be-01 runs stays
 * unseen by both, which is why a restore stops be-01 first.
 *
 * @throws from `acquire` whatever `open` throws, and when the pool is closed.
 */
export function poolReadConnections(open: () => Connection, idleLimit = 8): ReadConnectionPool {
  const idle: Connection[] = [];
  let closed = false;
  return {
    acquire() {
      if (closed) throw new Error('the read connection pool is closed');
      const connection = idle.pop() ?? open();
      let released = false;
      // Proof: handing out `connection.db` itself made `refuses a pooled handle used after its
      // release` (db.db.test.ts) read through it; watched 2026-10-28.
      const db = new Proxy(connection.db, {
        get(target, key, receiver) {
          if (released) throw new Error('a pooled read connection was used after its release');
          return Reflect.get(target, key, receiver) as unknown;
        },
      });
      return {
        db,
        close: () => {
          if (released) return;
          released = true;
          // Proof: pooling regardless of this test made `closes a connection released inside a
          // transaction` (db.db.test.ts) count it still open; watched 2026-10-28.
          if (closed || idle.length >= idleLimit || isInTransaction(connection)) connection.close();
          else idle.push(connection);
        },
      };
    },
    close() {
      closed = true;
      for (const connection of idle.splice(0)) connection.close();
    },
  };
}

/**
 * Whether `connection` holds an open transaction. A connection whose client cannot be read
 * counts as holding one, so it is closed rather than reused.
 */
function isInTransaction(connection: Connection): boolean {
  // Drizzle's Bun adapter keeps the `Database` it was given as `$client`; this file is the one
  // place allowed to read it, and an absent client answers true above.
  const client = (connection.db as Drizzle & { readonly $client?: Database }).$client;
  return client?.inTransaction !== false;
}

/**
 * Actual supplied connection state, read only after the caller owns its write turn.
 * This chooses transaction nesting; it supplies no admission, scope or lifetime
 * authority. The native client is confined to this database boundary.
 * @throws if the configured Bun connection cannot be inspected.
 */
export function hasSqliteTransaction(db: Drizzle): boolean {
  const client: unknown = Reflect.get(db, '$client');
  if (!(client instanceof Database)) throw new Error('SQLite transaction client is unavailable');
  const active: unknown = client.inTransaction;
  if (typeof active !== 'boolean') throw new Error('SQLite transaction state is unreadable');
  return active;
}
