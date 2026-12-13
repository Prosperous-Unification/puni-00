import type { AuthorityReceipt, ClaimReceipt, RuntimeState } from '@wbs/contracts';
import { CLAIM_LEASE_MS } from '@wbs/domain';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';

import { addAgentPerson, issueApiKey } from '../testing/machine-credential-fixture';
import { callForwarded, forwardingMachineGrants } from '../testing/mcp-forwarded-call';
import {
  type Answer,
  type HarnessMachineGrants,
  OrganizationHarness,
} from '../testing/organization-harness';
import { createFixturePackage, readFixturePackage } from '../testing/space-rollup';

const T = 1_900_000_000_000;
let now = T;
let machineGrants: HarnessMachineGrants;
let h: OrganizationHarness;
let workPackageId: string;
let leaf: string;
let stepId: string;
let key: string;
let credentialId: string;
let pushed: { subscription: string; seq?: number; message: { type: string } }[];

/**
 * Claim leases over HTTP (`wbs-claim-leases` L1, L4, L8, L12, L13) through
 * be-01's production composition and real SQLite, with the services clock
 * held at `now`: an agent's API-key claim carries a lease the reads show, its
 * heartbeat renews it, a session heartbeat is refused, and revoking its last
 * key releases its claims on the sweep tick the revoke asks for. The agent's
 * key reaches be-01 through mcp-01's forwarded grant ({@link callForwarded}).
 */
beforeAll(async () => {
  machineGrants = await forwardingMachineGrants();
});

beforeEach(async () => {
  now = T;
  pushed = [];
  h = OrganizationHarness.openComposedWith({
    now: () => now,
    machineGrants,
    pushFetch: (_url, init) => {
      // The push client's body is the JSON string it serialized; read it back.
      if (typeof init?.body !== 'string') throw new Error('a push carried no JSON body');
      pushed.push(JSON.parse(init.body) as (typeof pushed)[number]);
      return Promise.resolve(Response.json({ delivered_to_sockets: 1 }));
    },
  });
  await h.register('dany');
  h.organization('org-a');
  h.member('org-a', 'dany', 'super_admin', ['org-super-admin']);
  h.bind('dany', 'org-a');
  h.activate();
  workPackageId = await createFixturePackage(h, 'dany', 'Plan of A');
  const plan = await readFixturePackage(h, 'dany', workPackageId);
  const firstStep = plan.steps.at(0);
  if (firstStep === undefined) throw new Error('work package omitted its first workflow step');
  stepId = firstStep.id;
  const rows = await h.call('dany', 'POST', `/api/work-packages/${workPackageId}/commands`, {
    commands: [{ kind: 'createWorkItem', parentId: null, name: 'Leaf' }],
  });
  if (rows.status !== 200) throw new Error(`leaf refused: ${JSON.stringify(rows)}`);
  leaf = (rows.body as { results: { id: string }[] }).results[0]?.id ?? '';
  addAgentPerson(h.sqlite, 'codex', 'org-a', h.userId('dany'));
  const issued = await issueApiKey(h.sqlite, {
    organizationId: 'org-a',
    personId: 'codex',
    issuedBy: h.userId('dany'),
  });
  key = issued.key;
  credentialId = issued.id;
  h.sqlite.run(
    "INSERT INTO access_grant(id,organization_id,scope_kind,scope_id,subject_kind,subject_id,role_id,origin,created_at) VALUES('lease-worker','org-a','organization','org-a','machine_credential',?,'project-contributor','route',1)",
    [issued.id],
  );
});

afterEach(async () => {
  await h.closeComposed();
});

function asAgent(method: string, path: string, body?: unknown): Promise<Answer> {
  return callForwarded(h, key, method, path, body, { now });
}

async function claimAsAgent(): Promise<void> {
  const claimed = await asAgent('POST', `/api/work-packages/${workPackageId}/commands`, {
    commands: [
      {
        kind: 'claimWorkItem',
        workItemId: leaf,
        personId: 'codex',
        runId: 'run-1',
        steps: [stepId],
      },
    ],
  });
  if (claimed.status !== 200) throw new Error(`claim refused: ${JSON.stringify(claimed)}`);
}

function claims(): number {
  return h.sqlite.query<{ n: number }, []>('SELECT count(*) AS n FROM claim').get()?.n ?? -1;
}

/**
 * The work packages each pushed `claims_changed` was announced to, in push order.
 * Each is transient (C21): pushed with no sequence, and never in the event log.
 */
function claimsChangedWorkPackages(): string[] {
  const recorded = h.sqlite
    .query<{ message: string }, []>('SELECT message FROM event_log')
    .all()
    .filter(({ message }) => (JSON.parse(message) as { type: string }).type === 'claims_changed');
  if (recorded.length > 0)
    throw new Error(`claims_changed recorded ${String(recorded.length)} times`);
  const announced = pushed.filter(({ message }) => message.type === 'claims_changed');
  const sequenced = announced.find(({ seq }) => seq !== undefined);
  if (sequenced !== undefined)
    throw new Error(`claims_changed pushed at seq ${String(sequenced.seq)}`);
  return announced.map(({ subscription }) => subscription.slice('work-package:'.length));
}

async function createLeaf(
  name: string,
): Promise<{ workPackage: string; leaf: string; step: string }> {
  const workPackage = await createFixturePackage(h, 'dany', name);
  const plan = await readFixturePackage(h, 'dany', workPackage);
  const step = plan.steps.at(0)?.id;
  if (step === undefined) throw new Error('work package omitted its first workflow step');
  const rows = await h.call('dany', 'POST', `/api/work-packages/${workPackage}/commands`, {
    commands: [{ kind: 'createWorkItem', parentId: null, name: 'Leaf' }],
  });
  if (rows.status !== 200) throw new Error(`leaf refused: ${JSON.stringify(rows)}`);
  return {
    workPackage,
    leaf: (rows.body as { results: { id: string }[] }).results[0]?.id ?? '',
    step,
  };
}

/** Adds an independent eligible leaf so renewal must deduplicate two moved leases per work package. */
async function claimAnother(workPackage: string, step: string, runId: string): Promise<void> {
  const created = await h.call('dany', 'POST', `/api/work-packages/${workPackage}/commands`, {
    commands: [{ kind: 'createWorkItem', parentId: null, name: runId }],
  });
  if (created.status !== 200) throw new Error(`second leaf refused: ${JSON.stringify(created)}`);
  const workItemId = (created.body as { results: { id: string }[] }).results.at(0)?.id;
  if (workItemId === undefined) throw new Error('second leaf absent');
  const claimed = await asAgent('POST', `/api/work-packages/${workPackage}/commands`, {
    commands: [{ kind: 'claimWorkItem', workItemId, personId: 'codex', runId, steps: [step] }],
  });
  if (claimed.status !== 200) throw new Error(`second claim refused: ${JSON.stringify(claimed)}`);
}

describe('a claim lease over HTTP', () => {
  it("shows an agent's lease on the person-work and startable reads", async () => {
    await claimAsAgent();
    const work = await asAgent('GET', `/api/work-packages/${workPackageId}/people/codex/work`);
    expect(work.status).toBe(200);
    const held = (work.body as { claims: { leaseExpiresAt: number | null }[] }).claims;
    expect(held.map(({ leaseExpiresAt }) => leaseExpiresAt)).toEqual([T + CLAIM_LEASE_MS]);
    const startable = await asAgent('GET', `/api/work-packages/${workPackageId}/startable`);
    expect(startable.status).toBe(200);
    const claimed = (startable.body as { claimed: { leaseExpiresAt: number | null }[] }).claimed;
    expect(claimed.map(({ leaseExpiresAt }) => leaseExpiresAt)).toEqual([T + CLAIM_LEASE_MS]);
  });

  it('renews on an agent heartbeat and refuses a session heartbeat not_pinned', async () => {
    await claimAsAgent();
    now = T + 2 * 60_000;
    expect(await asAgent('POST', '/api/claims/renew')).toMatchObject({
      status: 200,
      body: { leases: 1, leaseExpiresAt: now + CLAIM_LEASE_MS },
    });
    expect(await h.call('dany', 'POST', '/api/claims/renew')).toMatchObject({
      status: 403,
      body: { error: 'not_pinned' },
    });
  });

  it('refuses a heartbeat carrying a body or a query as a typed 400, renewing nothing', async () => {
    await claimAsAgent();
    await claimAnother(workPackageId, stepId, 'run-2');
    now = T + 2 * 60_000;
    expect(await asAgent('POST', '/api/claims/renew', {})).toMatchObject({
      status: 400,
      body: { error: 'invalid_body' },
    });
    expect(await asAgent('POST', '/api/claims/renew?wait=1')).toMatchObject({
      status: 400,
      body: { error: 'invalid_query' },
    });
    // Proof: routing the `{}` request to a body-less (successful) heartbeat made
    // this read the renewed expiry, T + 120,000 + lease, instead of T + lease
    // (watched 2026-10-24).
    expect(
      h.sqlite
        .query<{ at: number }, []>('SELECT lease_expires_at AS at FROM claim ORDER BY at')
        .all()
        .map(({ at }) => at),
    ).toEqual([T + CLAIM_LEASE_MS, T + CLAIM_LEASE_MS]);
    expect(await asAgent('POST', '/api/claims/renew')).toMatchObject({
      status: 200,
      body: { leases: 2, leaseExpiresAt: now + CLAIM_LEASE_MS },
    });
  });

  it('expires a versioned Step attempt and records the transition once', async () => {
    const root = `/api/work-packages/${workPackageId}`;
    const definition = { workflow: 'implement', definitionDigest: 'a'.repeat(64) };
    const configured = await h.call('dany', 'PUT', `${root}/step-workflows`, {
      personId: 'codex',
      binding: {
        workItemId: leaf,
        stepId,
        definition,
        completion: { repository: 'example/work', checkName: 'test', appId: 7 },
      },
    });
    expect(configured.status).toBe(200);
    const read = await asAgent('GET', `${root}/runtime-state?personId=codex`);
    expect(read.status).toBe(200);
    const { ledgerId, basis } = read.body as RuntimeState;
    const pins = { schemaVersion: 1, personId: 'codex', expectedLedgerId: ledgerId };
    const grant = await asAgent('POST', `${root}/runtime-authority`, {
      ...pins,
      commandId: 'lease-authority',
      ownerId: 'worker',
      expectedGeneration: null,
    });
    expect(grant.status).toBe(200);
    const { authority } = (grant.body as AuthorityReceipt).acceptance;
    const accepted = await asAgent('POST', `${root}/runtime-commands`, {
      ...pins,
      commandId: 'lease-claim',
      authority,
      expectedBasis: basis,
      action: {
        kind: 'claim',
        workItemId: leaf,
        stepId,
        parentClaimId: null,
        workflow: definition,
        execution: { storeId: 'runner', runId: 'run', attemptId: 'one', sessionId: 'run' },
      },
    });
    expect(accepted.status).toBe(200);
    const { claim, basisAfter } = (accepted.body as ClaimReceipt).acceptance;
    now += CLAIM_LEASE_MS;
    expect(
      await asAgent('POST', `${root}/runtime-commands`, {
        ...pins,
        commandId: 'too-late',
        authority,
        expectedBasis: basisAfter,
        action: {
          kind: 'write',
          claim,
          commands: [{ kind: 'setProgress', workItemId: leaf, stepId, state: 'in_progress' }],
        },
      }),
    ).toMatchObject({ status: 409, body: { error: 'runtime_claim_mismatch' } });
    const sweep = h.claimLeaseSweep();
    sweep.start();
    await sweep.settled();
    expect(claims()).toBe(0);
    expect(
      await asAgent(
        'GET',
        `${root}/step-workflow-events?personId=codex&after=0&expectedLedgerId=${ledgerId}`,
      ),
    ).toMatchObject({
      status: 200,
      body: {
        next: 1,
        resync: false,
        events: [{ seq: 1, kind: 'claim_expired', claimId: claim.claimId }],
      },
    });
  });

  // Proof: with the revoke route's `afterRevoke()` call removed, and again
  // with app.ts handing the route a no-op in place of `requestSweep`, the
  // claims were still held once the sweep settled (2 pass, 1 fail each);
  // watched 2026-10-23.
  it('releases a revoked agent’s claims on the tick the revoke asks for', async () => {
    await claimAsAgent();
    const sweep = h.claimLeaseSweep();
    sweep.start();
    await sweep.settled();
    expect(claims()).toBe(1);
    now = T + 60_000;
    expect(
      await h.call('dany', 'DELETE', `/api/organization/machine-credentials/${credentialId}`),
    ).toMatchObject({ status: 204 });
    await sweep.settled();
    expect(claims()).toBe(0);
    const history = await h.call('dany', 'GET', `/api/work-packages/${workPackageId}/history`);
    expect(JSON.stringify(history.body)).toContain('(credential revoked)');
  });
});

/**
 * The heartbeat's announcement (`wbs-claim-display` C4): one type-only
 * `claims_changed` per work package in which the renewal moved a lease, recorded
 * after the renewal commits, and nothing when nothing moved.
 */
describe('a heartbeat announcing claims_changed', () => {
  it('announces once to each work package whose lease moved', async () => {
    await claimAsAgent();
    const other = await createLeaf('Plan of A, second');
    const claimed = await asAgent('POST', `/api/work-packages/${other.workPackage}/commands`, {
      commands: [
        {
          kind: 'claimWorkItem',
          workItemId: other.leaf,
          personId: 'codex',
          runId: 'run-2',
          steps: [other.step],
        },
      ],
    });
    expect(claimed.status).toBe(200);
    await claimAnother(workPackageId, stepId, 'run-3');
    await claimAnother(other.workPackage, other.step, 'run-4');
    expect(claims()).toBe(4);
    expect(claimsChangedWorkPackages()).toEqual([]);
    now = T + 2 * 60_000;
    expect(await asAgent('POST', '/api/claims/renew')).toMatchObject({
      status: 200,
      body: { leases: 4, leaseExpiresAt: now + CLAIM_LEASE_MS },
    });
    // Proof: omitting SQLite's moved-work-package Set made this actual composed
    // heartbeat announce [A,A,B,B] instead of [A,B] (1 fail), then restored.
    expect(claimsChangedWorkPackages().sort()).toEqual([workPackageId, other.workPackage].sort());
  });

  it('announces nothing for a heartbeat within the minute, nor a refused one', async () => {
    await claimAsAgent();
    await claimAnother(workPackageId, stepId, 'run-2');
    expect(claims()).toBe(2);
    now = T + 2 * 60_000;
    expect((await asAgent('POST', '/api/claims/renew')).status).toBe(200);
    expect(claimsChangedWorkPackages()).toEqual([workPackageId]);
    now = T + 2 * 60_000 + 30_000;
    expect(await asAgent('POST', '/api/claims/renew')).toMatchObject({
      status: 200,
      body: { leases: 2, leaseExpiresAt: T + 2 * 60_000 + CLAIM_LEASE_MS },
    });
    now = T + 4 * 60_000;
    expect(await h.call('dany', 'POST', '/api/claims/renew')).toMatchObject({
      status: 403,
      body: { error: 'not_pinned' },
    });
    expect(claimsChangedWorkPackages()).toEqual([workPackageId]);
  });

  it('announces nothing when the renewal rolls back', async () => {
    await claimAsAgent();
    h.sqlite.run(
      `CREATE TRIGGER refuse_renewal BEFORE UPDATE OF lease_expires_at ON claim
       BEGIN SELECT RAISE(ABORT, 'renewal refused'); END`,
    );
    now = T + 2 * 60_000;
    const refused = await asAgent('POST', '/api/claims/renew');
    h.sqlite.run('DROP TRIGGER refuse_renewal');
    expect(claimsChangedWorkPackages()).toEqual([]);
    expect(refused.status).toBe(500);
    expect(
      h.sqlite.query<{ at: number }, []>('SELECT min(lease_expires_at) AS at FROM claim').get()?.at,
    ).toBe(T + CLAIM_LEASE_MS);
  });
});

/**
 * A batch's own renewal (`wbs-claim-display` C19): the agent's leases in other
 * work packages move with it, so each such work package hears one `claims_changed` after
 * the batch commits; the batch's own work package hears its `tree_replaced` alone.
 */
describe('a batch renewal announcing claims_changed elsewhere', () => {
  let other: { workPackage: string; leaf: string; step: string };

  beforeEach(async () => {
    await claimAsAgent();
    other = await createLeaf('Plan of A, second');
    const claimed = await asAgent('POST', `/api/work-packages/${other.workPackage}/commands`, {
      commands: [
        {
          kind: 'claimWorkItem',
          workItemId: other.leaf,
          personId: 'codex',
          runId: 'run-2',
          steps: [other.step],
        },
      ],
    });
    if (claimed.status !== 200) throw new Error(`claim refused: ${JSON.stringify(claimed)}`);
    await claimAnother(workPackageId, stepId, 'run-3');
    await claimAnother(other.workPackage, other.step, 'run-4');
    expect(claims()).toBe(4);
  });

  function renameAsAgent(workItemId: string, name: string): Promise<Answer> {
    return asAgent('POST', `/api/work-packages/${workPackageId}/commands`, {
      commands: [{ kind: 'patchWorkItem', workItemId, patch: { name } }],
    });
  }

  it('announces once to each other work package, none extra to its own', async () => {
    expect(claimsChangedWorkPackages()).toEqual([]);
    now = T + 2 * 60_000;
    expect((await renameAsAgent(leaf, 'Leaf, renamed')).status).toBe(200);
    expect(claimsChangedWorkPackages()).toEqual([other.workPackage]);
    expect(
      h.sqlite.query<{ at: number }, []>('SELECT min(lease_expires_at) AS at FROM claim').get()?.at,
    ).toBe(now + CLAIM_LEASE_MS);
  });

  it('announces its own work package for a batch that changed no row', async () => {
    now = T + 2 * 60_000;
    const empty = await asAgent('POST', `/api/work-packages/${workPackageId}/commands`, {
      commands: [],
    });
    expect(empty.status).toBe(200);
    expect(claimsChangedWorkPackages().sort()).toEqual([workPackageId, other.workPackage].sort());
    now = T + 4 * 60_000;
    const tagged = await asAgent('POST', `/api/work-packages/${workPackageId}/commands`, {
      commands: [],
    });
    expect(tagged.status).toBe(200);
    expect(claimsChangedWorkPackages().filter((each) => each === workPackageId)).toHaveLength(2);
  });

  it('announces nothing within the minute', async () => {
    now = T + 2 * 60_000;
    expect((await renameAsAgent(leaf, 'Leaf, renamed')).status).toBe(200);
    now = T + 2 * 60_000 + 30_000;
    expect((await renameAsAgent(leaf, 'Leaf, again')).status).toBe(200);
    expect(claimsChangedWorkPackages()).toEqual([other.workPackage]);
  });

  it('announces nothing for a refused batch', async () => {
    now = T + 2 * 60_000;
    expect((await renameAsAgent('no-such-item', 'Ghost')).status).not.toBe(200);
    expect(claimsChangedWorkPackages()).toEqual([]);
  });

  it('announces nothing when the batch rolls back', async () => {
    h.sqlite.run(
      `CREATE TRIGGER refuse_renewal BEFORE UPDATE OF lease_expires_at ON claim
       BEGIN SELECT RAISE(ABORT, 'renewal refused'); END`,
    );
    now = T + 2 * 60_000;
    const refused = await renameAsAgent(leaf, 'Leaf, renamed');
    h.sqlite.run('DROP TRIGGER refuse_renewal');
    expect(claimsChangedWorkPackages()).toEqual([]);
    expect(refused.status).toBe(500);
    expect(
      h.sqlite
        .query<{ name: string }, [string]>('SELECT name FROM work_item WHERE id = ?')
        .get(leaf)?.name,
    ).toBe('Leaf');
  });
});
