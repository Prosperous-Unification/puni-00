import { JwksTokenVerifier } from '@wbs/auth';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { exportJWK, generateKeyPair } from 'jose';

import { type Answer, OrganizationHarness } from '../testing/organization-harness';
import { createFixturePackage, readFixturePackage } from '../testing/space-rollup';

const ISSUER = 'https://idp.test';
const AUDIENCE = 'api://wbs';

let signing: CryptoKeyPair;
let jwks: ReturnType<typeof Bun.serve>;
let h: OrganizationHarness;
let workPackageId: string;
let leaf: string;
let firstStep: string;

beforeAll(async () => {
  signing = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(signing.publicKey);
  jwks = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      Response.json({ keys: [{ ...publicJwk, alg: 'RS256', kid: 'claims', use: 'sig' }] }),
  });
});

afterAll(async () => {
  await jwks.stop(true);
});

/**
 * `person_not_bound` (`wbs-team-claims` task 2.3, D5) over be-01's production
 * composition and real SQLite: the claim reads `person.account_id`, and an
 * organization admin bypasses it. A credential pinned to one person
 * (`credential_not_for_person`) is a machine credential's, tested in
 * `machine-credential.controller.db.test.ts`.
 */
beforeEach(async () => {
  h = OrganizationHarness.openComposedWith({
    upstreamCredential: {
      verifier: new JwksTokenVerifier({
        audience: AUDIENCE,
        issuer: ISSUER,
        jwksUri: new URL(`http://127.0.0.1:${String(jwks.port)}/jwks`),
      }),
      groupPrefix: 'dev',
      groupsClaim: 'wbs_groups',
    },
  });
  for (const username of ['dany', 'mem', 'kat']) await h.register(username);
  h.organization('org-a');
  h.member('org-a', 'dany', 'admin', ['org-admin']);
  h.member('org-a', 'mem', 'member', ['project-contributor', 'org-viewer']);
  h.member('org-a', 'kat', 'member', ['project-contributor', 'org-viewer']);
  for (const username of ['dany', 'mem', 'kat']) h.bind(username, 'org-a');
  h.activate();
  workPackageId = await createFixturePackage(h, 'dany', 'Claims');
  const step = (await readFixturePackage(h, 'dany', workPackageId)).steps.at(0);
  if (step === undefined) throw new Error('claim identity work package has no first step');
  firstStep = step.id;
  const rows = await h.call('dany', 'POST', `/api/work-packages/${workPackageId}/commands`, {
    commands: [{ kind: 'createWorkItem', parentId: null, name: 'Leaf' }],
  });
  if (rows.status !== 200) throw new Error(`leaf refused: ${JSON.stringify(rows)}`);
  leaf = (rows.body as { results: { id: string }[] }).results[0]?.id ?? '';
  for (const [id, account] of [
    ['claire', h.userId('mem')],
    ['codex', h.userId('mem')],
    ['kats-agent', h.userId('kat')],
    ['loose', null],
  ] as const) {
    h.sqlite.run('INSERT INTO person (id, name, kind, account_id) VALUES (?, ?, ?, ?)', [
      id,
      `root-${id}`,
      'agent',
      account,
    ]);
    h.sqlite.run(
      'INSERT INTO person_organization (resource_id, organization_id, name) VALUES (?, ?, ?)',
      [id, 'org-a', id],
    );
  }
});

afterEach(() => {
  h.close();
});

function batch(username: string, commands: unknown[]): Promise<Answer> {
  return h.call(username, 'POST', `/api/work-packages/${workPackageId}/commands`, { commands });
}

// Identity admission claims the first runnable step; later unstarted workflow steps need Dev completion.
const claim = (personId: string) => ({
  kind: 'claimWorkItem',
  workItemId: leaf,
  personId,
  steps: [firstStep],
});

function claimsOf(personId: string): number {
  return (
    h.sqlite
      .query<{ n: number }, [string]>('SELECT count(*) AS n FROM claim WHERE person_id = ?')
      .get(personId)?.n ?? -1
  );
}

const hiddenPerson = {
  status: 404,
  body: { error: 'unknown_person', at: 0, kind: 'claimWorkItem' },
};

describe('who may claim as a person', () => {
  // Proof: `ClaimRepository.boundAccountOf` answering null (slice 1's interim
  // port) made this answer 403 person_not_bound (watched 2026-10-20).
  it('accepts a member claiming as a person bound to their own account', async () => {
    expect((await batch('mem', [claim('claire')])).status).toBe(200);
    expect(claimsOf('claire')).toBeGreaterThan(0);
  });

  it('refuses a member claiming as a person bound to another account', async () => {
    expect(await batch('mem', [claim('kats-agent')])).toEqual(hiddenPerson);
    expect(claimsOf('kats-agent')).toBe(0);
  });

  it('refuses a member claiming as a person bound to nobody', async () => {
    expect(await batch('mem', [claim('loose')])).toEqual(hiddenPerson);
    expect(claimsOf('loose')).toBe(0);
  });

  // Proof: `isClaimAdmin` answering false made both admin cases answer 403
  // person_not_bound (watched 2026-10-20).
  it('lets an admin claim as a person bound to nobody', async () => {
    expect((await batch('dany', [claim('loose')])).status).toBe(200);
    expect(claimsOf('loose')).toBeGreaterThan(0);
  });

  it('lets an admin claim as a person bound to another account', async () => {
    expect((await batch('dany', [claim('kats-agent')])).status).toBe(200);
    expect(claimsOf('kats-agent')).toBeGreaterThan(0);
  });

  it('refuses a member releasing a person bound to another account', async () => {
    expect((await batch('kat', [claim('kats-agent')])).status).toBe(200);
    expect(
      await batch('mem', [{ kind: 'releaseWorkItem', workItemId: leaf, personId: 'kats-agent' }]),
    ).toEqual({
      status: 404,
      body: {
        error: 'unknown_person',
        at: 0,
        kind: 'releaseWorkItem',
      },
    });
    expect(claimsOf('kats-agent')).toBeGreaterThan(0);
  });
});

describe('a refused claim names its holder', () => {
  it("names the holder by the organization's name, not the root name", async () => {
    expect((await batch('mem', [claim('claire')])).status).toBe(200);
    const lost = await batch('kat', [claim('kats-agent')]);
    expect(lost.status).toBe(409);
    const { error, holders } = lost.body as {
      error: string;
      holders: { personId: string; name: string }[];
    };
    expect(error).toBe('already_claimed');
    expect(holders.length).toBeGreaterThan(0);
    expect(holders.map(({ personId, name }) => [personId, name])).toEqual(
      holders.map(() => ['claire', 'claire']),
    );
  });
});

describe('a move under a claimed leaf', () => {
  // Proof: with the `destination_claimed` arm removed from the 409 response
  // schema, this answered 500; watched 2026-10-20.
  it('answers 409 destination_claimed naming the holder by the organization’s name', async () => {
    expect((await batch('mem', [claim('claire')])).status).toBe(200);
    const other = await batch('dany', [
      { kind: 'createWorkItem', parentId: null, afterId: leaf, name: 'Other' },
    ]);
    const otherId = (other.body as { results: { id: string }[] }).results[0]?.id ?? '';
    const moved = await batch('dany', [
      { kind: 'moveWorkItem', workItemId: otherId, parentId: leaf, afterId: null },
    ]);
    expect(moved.status).toBe(409);
    const { error, holders } = moved.body as {
      error: string;
      holders: { personId: string; name: string }[];
    };
    expect(error).toBe('destination_claimed');
    expect(holders.length).toBeGreaterThan(0);
    expect(holders.map(({ name }) => name)).toEqual(holders.map(() => 'claire'));
  });
});

function moveEvidence() {
  return {
    rows: ['work_item', 'claim', 'plan_event', 'event_log', 'event_sequencer'].map((table) =>
      h.sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    ),
    journal: h.sqlite.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
  };
}

describe('a move out of a claimed parent', () => {
  it('refuses a move that would leave a subtree claim on a leaf', async () => {
    const created = await batch('dany', [
      { kind: 'createWorkItem', parentId: leaf, name: 'Only child' },
    ]);
    expect(created.status).toBe(200);
    const child = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    if (child === undefined) throw new Error('Only child is missing');
    expect(
      await batch('mem', [{ kind: 'claimWorkItem', workItemId: leaf, personId: 'claire' }]),
    ).toMatchObject({ status: 200 });
    expect(h.sqlite.query('SELECT step_id FROM claim WHERE work_item_id = ?').all(leaf)).toEqual([
      { step_id: null },
    ]);
    const before = moveEvidence();
    const route = '/api/work-packages/' + workPackageId + '/work-items/' + child + '/move-preview';
    const preview = await h.call('dany', 'POST', route, {
      dryRun: true,
      parentId: null,
      afterId: null,
    });
    const applied = await batch('dany', [
      { kind: 'moveWorkItem', workItemId: child, parentId: null, afterId: null },
    ]);
    expect([preview, applied]).toEqual(
      Array.from({ length: 2 }, () => ({
        status: 409,
        body: { at: 0, kind: 'moveWorkItem', error: 'source_parent_claimed' },
      })),
    );
    expect(moveEvidence()).toEqual(before);
  });

  for (const direction of ['undo', 'redo'] as const) {
    it('refuses ' + direction + ' when another editor has claimed the parent', async () => {
      const created = await batch('dany', [
        {
          kind: 'createWorkItem',
          parentId: direction === 'redo' ? leaf : null,
          name: 'Only child',
        },
      ]);
      expect(created.status).toBe(200);
      const child = (created.body as { results: { id: string }[] }).results.at(0)?.id;
      if (child === undefined) throw new Error('Only child is missing');
      expect(
        (
          await batch('dany', [
            {
              kind: 'moveWorkItem',
              workItemId: child,
              parentId: direction === 'redo' ? null : leaf,
              afterId: null,
            },
          ])
        ).status,
      ).toBe(200);
      h.sqlite.run("UPDATE step_blockage_activation SET state='ENABLED' WHERE id=1");
      const path = '/api/work-packages/' + workPackageId;
      if (direction === 'redo')
        expect(await h.call('dany', 'POST', path + '/undo')).toMatchObject({ status: 200 });
      expect(h.sqlite.query('SELECT parent_id FROM work_item WHERE id = ?').get(child)).toEqual({
        parent_id: leaf,
      });
      const priorRevision = h.sqlite
        .query<{ revision: number }, [string]>('SELECT revision FROM work_item WHERE id = ?')
        .get(leaf);
      if (priorRevision === null) throw new Error('Missing parent revision');
      expect(
        (await batch('mem', [{ kind: 'claimWorkItem', workItemId: leaf, personId: 'claire' }]))
          .status,
      ).toBe(200);
      // Isolate the owned move check after the earlier journal revision check has passed.
      h.sqlite.run('UPDATE work_item SET revision = ? WHERE id = ?', [
        priorRevision.revision,
        leaf,
      ]);
      const before = moveEvidence();
      const selected = h.sqlite
        .query<{ id: string }, [string]>(
          'SELECT id FROM command_journal WHERE user_id = ? ORDER BY seq DESC LIMIT 1',
        )
        .get(h.userId('dany'));
      if (selected === null) throw new Error('Missing move journal entry');
      expect(await h.call('dany', 'POST', path + '/' + direction)).toEqual({
        status: 409,
        body: {
          error: 'stale_undo',
          detail: 'the parent the work would leave holds a subtree claim.',
        },
      });
      expect(moveEvidence()).toEqual({
        ...before,
        journal: before.journal.filter(({ id }) => id !== selected.id),
      });
    });
  }
});
