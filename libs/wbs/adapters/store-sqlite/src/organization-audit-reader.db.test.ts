import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';

import { openDatabase } from './db';
import { SqliteOrganizationAuditLog } from './organization-audit-log';

/** A future store's common row envelope; vocabulary enforcement is tested by the real migration. */
describe('the forward-compatible organization audit reader', () => {
  let sqlite: ReturnType<typeof openDatabase> | undefined;
  let directory: string;
  let reader: SqliteOrganizationAuditLog;

  beforeEach(() => {
    sqlite = undefined;
    directory = mkdtempSync(join(tmpdir(), 'audit-reader-'));
    sqlite = openDatabase(join(directory, 'store.db'));
    sqlite.run(`CREATE TABLE organization_audit (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, actor_id TEXT NOT NULL,
      action TEXT NOT NULL, subject_kind TEXT NOT NULL, subject_id TEXT NOT NULL,
      detail TEXT NOT NULL, created_at INTEGER NOT NULL
    )`);
    sqlite.run('CREATE VIEW organization_audit_entries AS SELECT * FROM organization_audit');
    reader = new SqliteOrganizationAuditLog(drizzle({ client: sqlite }));
  });

  afterEach(() => {
    if (sqlite === undefined) return;
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function expectReadFailure(message?: string) {
    let refusal: unknown;
    try {
      await reader.list('org-a');
    } catch (cause: unknown) {
      refusal = cause;
    }
    expect(refusal).toBeInstanceOf(Error);
    if (message !== undefined && refusal instanceof Error)
      expect(refusal.message).toContain(message);
  }

  function insertRow(
    id: string,
    action: string,
    subjectKind: string,
    detail = '{}',
    organizationId = 'org-a',
    at = 1,
  ) {
    sqlite!.run('INSERT INTO organization_audit VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      id,
      organizationId,
      'actor',
      action,
      subjectKind,
      'subject',
      detail,
      at,
    ]);
  }

  it('returns current evidence as a known record without changing its contents', async () => {
    insertRow('known', 'project_created', 'project', '{"name":"Plan"}');
    expect(await reader.list('org-a')).toEqual([
      {
        kind: 'known',
        record: {
          id: 'known',
          organizationId: 'org-a',
          actorId: 'actor',
          action: 'project_created',
          subjectKind: 'project',
          subjectId: 'subject',
          detail: { name: 'Plan' },
          createdAt: 1,
        },
      },
    ]);
  });

  for (const [action, subjectKind] of [
    ['future_created', 'project'],
    ['project_created', 'future_subject'],
    ['future_created', 'future_subject'],
  ]) {
    it(`returns ${action}/${subjectKind} as opaque without exposing its detail`, async () => {
      insertRow('future', action, subjectKind, '{"future":{"private":"wbs_mk_synthetic"}}');
      expect(await reader.list('org-a')).toEqual([
        {
          kind: 'opaque',
          record: {
            id: 'future',
            organizationId: 'org-a',
            actorId: 'actor',
            action,
            subjectKind,
            subjectId: 'subject',
            createdAt: 1,
          },
        },
      ]);
    });
  }

  for (const action of ['project_created', 'future_created']) {
    for (const detail of ['{', 'null', '[]', '42', '"text"']) {
      it(`refuses malformed ${action} detail ${detail}`, async () => {
        insertRow('corrupt', action, 'project', detail);
        await expectReadFailure();
      });
    }
  }

  for (const detail of ['{"nested":{}}', '{"mixed":["one",2]}']) {
    it(`refuses a known record with non-flat detail ${detail}`, async () => {
      insertRow('corrupt', 'project_created', 'project', detail);
      await expectReadFailure('malformed detail');
    });
  }

  for (const assignment of [
    "action=''",
    "subject_kind=''",
    "action=x'6162'",
    "created_at='invalid'",
    "detail=x'7b7d'",
  ]) {
    it(`refuses malformed common identity ${assignment}`, async () => {
      insertRow('corrupt', 'future_created', 'future_subject');
      sqlite!.run('UPDATE organization_audit SET ' + assignment);
      await expectReadFailure('malformed envelope');
    });
  }

  it('keeps both known and opaque rows scoped and ordered by time then identity', async () => {
    insertRow('z', 'project_created', 'project', '{}', 'org-a', 1);
    insertRow('a', 'future_created', 'future_subject', '{}', 'org-a', 1);
    insertRow('early', 'project_created', 'project', '{}', 'org-a', 0);
    insertRow('foreign', 'future_created', 'future_subject', '{}', 'org-b', -1);
    expect((await reader.list('org-a')).map((entry) => entry.record.id)).toEqual([
      'early',
      'a',
      'z',
    ]);
  });
});
