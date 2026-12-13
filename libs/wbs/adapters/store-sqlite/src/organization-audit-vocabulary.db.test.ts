import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { OrganizationAuditAction, OrganizationAuditSubjectKind } from '@wbs/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { sql } from 'drizzle-orm';

import { type Connection, type Drizzle, openConnection, openDatabase } from './db';
import { runMigrations } from './migrate';
import { rollbackTo } from './migrate-down';
import { appendOrganizationAudit, SqliteOrganizationAuditLog } from './organization-audit-log';
import { migrateEmptyCatalogueFixture } from './testing/catalogue-database';
import { copyRecoveryPrefix, readRecoveryState } from './testing/recovery-state';

const FOLDER = new URL('../../../../../apps/wbs/be-01/drizzle', import.meta.url).pathname;
const PREDECESSOR = '20261118210000_add_step_retirements';
const MIGRATION = '20261206120000_add_organization_audit_vocabulary';
let directory: string, template: string, migrations: string, path: string, db: Drizzle;
let connection: Connection | undefined;
let originalRows: unknown[], originalSchema: { name: string; sql: string }[];
const custody = { hasUnknownOwner: false };

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'audit-vocabulary-'));
  template = join(directory, 'before.db');
  const epoch = join(directory, 'audit-epoch');
  mkdirSync(epoch);
  migrations = copyRecoveryPrefix(epoch, MIGRATION);
  migrateEmptyCatalogueFixture({ path: template, directory, reportedAt: 1 }, custody);
  rollbackTo(template, FOLDER, PREDECESSOR);
  const sqlite = openDatabase(template);
  try {
    sqlite.run(
      "INSERT INTO organization(id,name,created_at) VALUES('org-a','Before',1),('org-b','Other',1)",
    );
    sqlite.run(
      "INSERT INTO organization_audit VALUES('legacy','org-a','actor','project_created','project','project-a','{}',1)",
    );
    originalRows = sqlite.query('SELECT * FROM organization_audit').all();
    originalSchema = sqlite
      .query<{ name: string; sql: string }, []>(
        "SELECT name,sql FROM sqlite_master WHERE tbl_name='organization_audit' ORDER BY name",
      )
      .all();
  } finally {
    sqlite.close();
  }
});

beforeEach(() => {
  if (custody.hasUnknownOwner) throw Error('audit vocabulary fixture has unknown custody');
  path = join(directory, crypto.randomUUID() + '.db');
  cpSync(template, path);
  runMigrations(path, migrations);
  connection = openConnection(path);
  db = connection.db;
});

afterEach(() => {
  connection?.close();
  connection = undefined;
});
afterAll(() => {
  if (custody.hasUnknownOwner) throw Error('retained audit vocabulary fixture: ' + directory);
  rmSync(directory, { recursive: true, force: true });
});

function admitFuture() {
  db.run(
    sql`INSERT INTO organization_audit_vocabulary(action,subject_kind,storage) VALUES('future_created','future_subject','extension')`,
  );
}

/** A later release's closed typed call, exercising today's shared writer with its future wire values. */
function appendFuture(
  tx: Parameters<typeof appendOrganizationAudit>[0],
  id = 'future',
  detail = { name: 'Future' },
) {
  appendOrganizationAudit(tx, {
    id,
    organizationId: 'org-a',
    actorId: 'actor',
    action: 'future_created' as OrganizationAuditAction,
    subjectKind: 'future_subject' as OrganizationAuditSubjectKind,
    subjectId: 'future-subject',
    detail,
    at: 2,
  });
}

function renameAndAppend(id = 'future', detail = { name: 'Future' }) {
  db.transaction((tx) => {
    tx.run(sql`UPDATE organization SET name='After' WHERE id='org-a'`);
    appendFuture(tx, id, detail);
  });
}

function readOrganizationName() {
  return db.get(sql`SELECT name FROM organization WHERE id='org-a'`);
}

function snapshotExtension() {
  return db.all(sql`SELECT * FROM organization_audit_extension ORDER BY id`);
}

describe('the additive organization audit vocabulary', () => {
  it('preserves the legacy table bytes and indexes while adding an empty extension', () => {
    expect(db.all(sql`SELECT * FROM organization_audit`)).toEqual(originalRows);
    const schema = db.all<{ name: string; sql: string }>(
      sql`SELECT name,sql FROM sqlite_master WHERE tbl_name='organization_audit' ORDER BY name`,
    );
    expect(schema.filter(({ name }) => name !== 'organization_audit_extension_identity')).toEqual(
      originalSchema,
    );
    expect(db.all(sql`SELECT * FROM organization_audit_extension`)).toEqual([]);
    expect(
      db.get<{ n: number }>(
        sql`SELECT count(*) AS n FROM organization_audit_vocabulary WHERE storage='extension'`,
      ),
    ).toEqual({ n: 0 });
  });

  it('keeps current shared and old direct writes visible once to the pre-bridge reader', async () => {
    db.transaction((tx) => {
      appendOrganizationAudit(tx, {
        id: 'current',
        organizationId: 'org-a',
        actorId: 'actor',
        action: 'project_renamed',
        subjectKind: 'project',
        subjectId: 'project-a',
        detail: {},
        at: 2,
      });
    });
    db.run(
      sql`INSERT INTO organization_audit VALUES('old','org-a','actor','project_created','project','project-b','{}',3)`,
    );
    expect(db.all(sql`SELECT id FROM organization_audit ORDER BY created_at,id`)).toEqual([
      { id: 'legacy' },
      { id: 'current' },
      { id: 'old' },
    ]);
    expect(snapshotExtension()).toEqual([]);
    expect(
      (await new SqliteOrganizationAuditLog(db).list('org-a')).map((entry) => entry.record.id),
    ).toEqual(['legacy', 'current', 'old']);
  });

  it('refuses an unregistered write and rolls back its business mutation', () => {
    expect(() => {
      renameAndAppend();
    }).toThrow();
    expect(readOrganizationName()).toEqual({ name: 'Before' });
    expect(snapshotExtension()).toEqual([]);
  });

  it('routes future admitted evidence in its transaction and reads it as opaque', async () => {
    admitFuture();
    renameAndAppend();
    expect(readOrganizationName()).toEqual({ name: 'After' });
    expect(snapshotExtension()).toHaveLength(1);
    expect(db.all(sql`SELECT id FROM organization_audit`)).toEqual([{ id: 'legacy' }]);
    expect(await new SqliteOrganizationAuditLog(db).list('org-a')).toEqual([
      {
        kind: 'known',
        record: {
          id: 'legacy',
          organizationId: 'org-a',
          actorId: 'actor',
          action: 'project_created',
          subjectKind: 'project',
          subjectId: 'project-a',
          detail: {},
          createdAt: 1,
        },
      },
      {
        kind: 'opaque',
        record: {
          id: 'future',
          organizationId: 'org-a',
          actorId: 'actor',
          action: 'future_created',
          subjectKind: 'future_subject',
          subjectId: 'future-subject',
          createdAt: 2,
        },
      },
    ]);
  });

  it('rolls back both extension append and business mutation on a later failure', () => {
    admitFuture();
    expect(() =>
      db.transaction((tx) => {
        tx.run(sql`UPDATE organization SET name='After' WHERE id='org-a'`);
        appendFuture(tx);
        throw Error('after audit');
      }),
    ).toThrow('after audit');
    expect(readOrganizationName()).toEqual({ name: 'Before' });
    expect(snapshotExtension()).toEqual([]);
  });

  it('retains the shared secret refusal on future writes', () => {
    admitFuture();
    expect(() => {
      renameAndAppend('secret', { name: 'wbs_mk_synthetic' });
    }).toThrow(/secret or a full subject/);
    expect(readOrganizationName()).toEqual({ name: 'Before' });
    expect(snapshotExtension()).toEqual([]);
  });

  it('refuses identity collisions between stores and replacement within the extension', () => {
    admitFuture();
    expect(() => {
      renameAndAppend('legacy');
    }).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_extension VALUES('legacy','org-a','actor','future_created','future_subject','s','{}',2)`,
      ),
    ).toThrow();
    expect(readOrganizationName()).toEqual({ name: 'Before' });
    renameAndAppend();
    const before = snapshotExtension();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit VALUES('future','org-a','actor','project_created','project','p','{}',3)`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT OR REPLACE INTO organization_audit_extension SELECT * FROM organization_audit_extension WHERE id='future'`,
      ),
    ).toThrow();
    expect(snapshotExtension()).toEqual(before);
  });

  it('refuses unregistered direct extension inserts, updates and deletes', () => {
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_extension VALUES('bad','org-a','actor','future_created','future_subject','s','{}',2)`,
      ),
    ).toThrow();
    admitFuture();
    renameAndAppend();
    const before = snapshotExtension();
    expect(() => db.run(sql`UPDATE organization_audit_extension SET detail='{}'`)).toThrow();
    expect(() => db.run(sql`DELETE FROM organization_audit_extension`)).toThrow();
    expect(snapshotExtension()).toEqual(before);
  });

  it('prevents current routing substitution and referenced vocabulary rollback', () => {
    expect(() =>
      db.run(
        sql`UPDATE organization_audit_vocabulary SET storage='extension' WHERE action='project_created'`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT OR REPLACE INTO organization_audit_vocabulary VALUES('project_created','project','extension')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(sql`DELETE FROM organization_audit_vocabulary WHERE action='project_created'`),
    ).toThrow();
    admitFuture();
    renameAndAppend();
    expect(() =>
      db.run(sql`DELETE FROM organization_audit_vocabulary WHERE action='future_created'`),
    ).toThrow();
    expect(snapshotExtension()).toHaveLength(1);
    expect(
      db.get<{ storage: string }>(
        sql`SELECT storage FROM organization_audit_vocabulary WHERE action='project_created' AND subject_kind='project'`,
      ),
    ).toEqual({ storage: 'legacy' });
  });

  it('rejects replacement through the unified append boundary', () => {
    const before = db.all(sql`SELECT * FROM organization_audit`);
    expect(() =>
      db.run(
        sql`INSERT OR REPLACE INTO organization_audit_entries VALUES('legacy','org-a','actor','project_renamed','project','changed','{}',3)`,
      ),
    ).toThrow();
    expect(db.all(sql`SELECT * FROM organization_audit`)).toEqual(before);
  });

  it('keeps legacy-only machine issuance and valid vocabulary identities enforced', () => {
    for (const action of ['machine_token_issued', 'machine_token_issued_overflow'])
      expect(() =>
        db.run(
          sql`INSERT INTO organization_audit_vocabulary VALUES(${action},'future_subject','extension')`,
        ),
      ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES('future_created','future_subject','legacy')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES('','future_subject','extension')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES(x'6162','future_subject','extension')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES('future_created',x'6162','extension')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES('future_created','','extension')`,
      ),
    ).toThrow();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_vocabulary VALUES('future_created','future_subject','missing')`,
      ),
    ).toThrow();
    expect(
      db.all(sql`SELECT * FROM organization_audit_vocabulary WHERE storage='extension'`),
    ).toEqual([]);
  });

  it('retains the organization foreign key for admitted extension evidence', () => {
    admitFuture();
    expect(() =>
      db.run(
        sql`INSERT INTO organization_audit_extension VALUES('foreign','absent','actor','future_created','future_subject','s','{}',2)`,
      ),
    ).toThrow();
    expect(snapshotExtension()).toEqual([]);
  });

  it('allows rollback of an unused future vocabulary addition', () => {
    admitFuture();
    db.run(sql`DELETE FROM organization_audit_vocabulary WHERE action='future_created'`);
    expect(() => {
      renameAndAppend();
    }).toThrow();
    expect(readOrganizationName()).toEqual({ name: 'Before' });
  });

  it('refuses schema rollback before effects when extension evidence exists', () => {
    admitFuture();
    renameAndAppend();
    const before = snapshotExtension();
    const retained = readRecoveryState(path);
    const ledger = db.all(sql`SELECT name,hash FROM __drizzle_migrations ORDER BY name`);
    expect(() => rollbackTo(path, FOLDER, PREDECESSOR)).toThrow(/extension evidence/);
    expect(snapshotExtension()).toEqual(before);
    expect(db.all(sql`SELECT name,hash FROM __drizzle_migrations ORDER BY name`)).toEqual(ledger);
    expect(readRecoveryState(path)).toEqual(retained);
  });

  for (const fault of ['missing-down', 'unreadable-down', 'changed-forward']) {
    it(`refuses ${fault} before rollback changes physical state`, () => {
      const retained = readRecoveryState(path);
      const copy = join(directory, crypto.randomUUID() + '-migrations');
      cpSync(migrations, copy, { recursive: true });
      const down = join(copy, MIGRATION, 'down.sql');
      if (fault === 'changed-forward')
        writeFileSync(join(copy, MIGRATION, 'migration.sql'), '-- changed after application\n', {
          flag: 'a',
        });
      else {
        rmSync(down);
        if (fault === 'unreadable-down') mkdirSync(down);
      }
      expect(() => rollbackTo(path, copy, PREDECESSOR)).toThrow();
      expect(readRecoveryState(path)).toEqual(retained);
    });
  }

  it('rolls back only the new objects and preserves legacy writes made after upgrade', () => {
    db.transaction((tx) => {
      appendOrganizationAudit(tx, {
        id: 'after',
        organizationId: 'org-a',
        actorId: 'actor',
        action: 'project_renamed',
        subjectKind: 'project',
        subjectId: 'p',
        detail: {},
        at: 2,
      });
    });
    expect(rollbackTo(path, FOLDER, PREDECESSOR)).toEqual([MIGRATION]);
    expect(db.all(sql`SELECT id FROM organization_audit ORDER BY id`)).toEqual([
      { id: 'after' },
      { id: 'legacy' },
    ]);
    expect(
      db.all(
        sql`SELECT name FROM sqlite_master WHERE name IN ('organization_audit_entries','organization_audit_extension','organization_audit_vocabulary')`,
      ),
    ).toEqual([]);
    expect(
      db.all(
        sql`SELECT name,sql FROM sqlite_master WHERE tbl_name='organization_audit' ORDER BY name`,
      ),
    ).toEqual(originalSchema);
  });
});
