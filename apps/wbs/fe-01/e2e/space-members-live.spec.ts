import {
  addSpacePerson,
  addSpaceProject,
  addSpaceTeam,
  clientFromShapes,
  createSpace,
  readPasswordSession,
  readSpace,
  registerPassword,
  selectActiveOrganization,
} from '@wbs/contracts';
import { Database } from 'bun:sqlite';

import { assertOrdinaryAccount, type OrdinaryFixture, ordinaryReply } from './ordinary-context';
import { type Browser, expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, pageTransport } from './plan-fixture';

async function assertViewer(
  browser: Browser,
  fixture: OrdinaryFixture,
  spaceId: string,
  personName: string,
  teamName: string,
): Promise<void> {
  const context = await browser.newContext({
    baseURL: fixture.appOrigin,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const { user, token } = await ordinaryReply(
      await context.request.post(fixture.beOrigin + '/api/auth/register', {
        headers: { origin: fixture.appOrigin },
        data: {
          username: `space-viewer-${crypto.randomUUID().slice(0, 8)}`,
          password: 'space-viewer-credential',
        },
      }),
      registerPassword.responses[0].schema,
      200,
      'register the native Space viewer',
    );
    if (user.id === fixture.accountId || token === '')
      throw new Error('Expected a distinct native viewer');
    // Seed only the new viewer's grant in the validated ordinary run's disposable DB.
    // All session, current-authority, directory and membership reads use the mounted handlers.
    const sqlite = new Database(fixture.databasePath, { readwrite: true, create: false });
    try {
      sqlite.run('PRAGMA foreign_keys=ON');
      sqlite.run('PRAGMA busy_timeout=3000');
      sqlite.transaction(() => {
        sqlite.run(
          "INSERT INTO organization_membership(organization_id,user_id,role,created_at) VALUES (?,?,'viewer',1)",
          [fixture.organizationId, user.id],
        );
        sqlite.run(
          "INSERT INTO access_grant(id,organization_id,scope_kind,scope_id,subject_kind,subject_id,role_id,origin,created_at) VALUES (?,?,'organization',?,'user',?,'org-viewer','route',1)",
          [crypto.randomUUID(), fixture.organizationId, fixture.organizationId, user.id],
        );
      })();
    } finally {
      sqlite.close();
    }
    await context.addCookies([
      {
        name: '__Host-wbs_access',
        value: token,
        domain: 'localhost',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const selected = await ordinaryReply(
      await context.request.post(fixture.beOrigin + '/api/organization/active', {
        headers: { origin: fixture.appOrigin },
        data: { organizationId: fixture.organizationId },
      }),
      selectActiveOrganization.responses[0].schema,
      200,
      'select the viewer organization',
    );
    expect(selected.organizationId).toBe(fixture.organizationId);
    const session = await ordinaryReply(
      await context.request.get(fixture.beOrigin + '/api/auth/me'),
      readPasswordSession.responses[0].schema,
      200,
      'read the viewer session',
    );
    expect(session.user?.id).toBe(user.id);
    const space = await ordinaryReply(
      await context.request.get(fixture.beOrigin + `/api/spaces/${encodeURIComponent(spaceId)}`),
      readSpace.responses[0].schema,
      200,
      'read the named Space as its viewer',
    );
    expect(space.writable).toBe(false);
    const viewer = await context.newPage();
    await viewer.goto(`/spaces/${encodeURIComponent(spaceId)}`);
    const people = viewer.getByRole('region', { name: 'People in this space' });
    const teams = viewer.getByRole('region', { name: 'Teams in this space' });
    await expect(people.getByText(personName, { exact: true })).toBeVisible();
    await expect(teams.getByText(teamName, { exact: true })).toBeVisible();
    for (const panel of [people, teams]) {
      await expect(panel.getByRole('combobox')).toHaveCount(0, { timeout: 5000 });
      await expect(panel.getByRole('button', { name: /^Remove/ })).toHaveCount(0, {
        timeout: 5000,
      });
    }
  } finally {
    await context.close();
  }
}

test('manages named people and teams without changing another space or its project grouping', async ({
  page,
  browser,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const personName = `Space coordinator ${suffix}`;
  const teamName = `Space delivery team ${suffix}`;
  const client = clientFromShapes(
    [createSpace, readSpace, addSpaceProject, addSpacePerson, addSpaceTeam] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const plans = fixtureClient(page);
  await page.goto('/');
  await assertOrdinaryAccount(page);

  const { results } = fixtureSuccess(
    'create real Space directory entries',
    await plans.postApiDirectoryCommands({
      body: {
        commands: [
          { kind: 'createPerson', name: personName, ref: 'person' },
          { kind: 'createTeam', name: teamName, ref: 'team' },
          { kind: 'createPerson', name: `Unlinked person ${suffix}` },
          { kind: 'createTeam', name: `Unlinked team ${suffix}` },
        ],
      },
    }),
  ).body;
  const personId = results.find(({ ref }) => ref === 'person')?.id;
  const teamId = results.find(({ ref }) => ref === 'team')?.id;
  if (personId === undefined || teamId === undefined)
    throw new Error('The directory write did not return both member identities');

  const { project, workPackage } = fixtureSuccess(
    'create a Project with a nested Work Package',
    await plans.postApiProjects({
      body: { name: `Space project ${suffix}`, workPackage: { name: `Space package ${suffix}` } },
    }),
  ).body;
  if (workPackage === undefined) throw new Error('Combined creation returned no Work Package');

  async function newSpace(name: string) {
    return fixtureSuccess('create a named Space', await client.postApiSpaces({ body: { name } }))
      .body.space.id;
  }
  const spaceId = await newSpace(`Active space ${suffix}`);
  const siblingId = await newSpace(`Sibling space ${suffix}`);
  fixtureSuccess(
    'place the existing Project in the named Space',
    await client.postApiSpacesByIdProjects({
      params: { id: spaceId },
      body: { projectId: project.id },
    }),
  );
  fixtureSuccess(
    'add the same person to the sibling Space',
    await client.postApiSpacesByIdPeopleByPersonId({ params: { id: siblingId, personId } }),
  );
  fixtureSuccess(
    'add the same team to the sibling Space',
    await client.postApiSpacesByIdTeamsByTeamId({ params: { id: siblingId, teamId } }),
  );

  async function read(id: string) {
    return fixtureSuccess(
      'read committed Space membership',
      await client.getApiSpacesById({ params: { id } }),
    ).body;
  }
  const initial = await read(spaceId);
  const sibling = await read(siblingId);
  expect(sibling).toMatchObject({ personIds: [personId], serviceTeamIds: [teamId] });
  expect(
    initial.projects.map((group) => ({
      projectId: group.project.id,
      workPackageIds: group.workPackages.map(({ id }) => id),
    })),
  ).toEqual([{ projectId: project.id, workPackageIds: [workPackage.id] }]);
  expect(initial).toMatchObject({ personIds: [], serviceTeamIds: [] });

  await page.goto(`/spaces/${encodeURIComponent(spaceId)}`);
  const people = page.getByRole('region', { name: 'People in this space' });
  const teams = page.getByRole('region', { name: 'Teams in this space' });
  await expect(page.getByRole('rowheader', { name: project.name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: workPackage.name, exact: true })).toHaveAttribute(
    'href',
    `/?workPackage=${encodeURIComponent(workPackage.id)}`,
  );
  await people.getByLabel('Add a person', { exact: true }).selectOption({ label: personName });
  await people.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(people.getByRole('list').getByText(personName, { exact: true })).toBeVisible();
  await teams.getByLabel('Add a team', { exact: true }).selectOption({ label: teamName });
  await teams.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(teams.getByRole('list').getByText(teamName, { exact: true })).toBeVisible();
  const linked = await read(spaceId);
  expect(linked).toMatchObject({ personIds: [personId], serviceTeamIds: [teamId] });
  expect(linked.space.revision).toBe(initial.space.revision + 2);
  expect(linked.projects).toEqual(initial.projects);
  await assertViewer(browser, ordinaryRun, spaceId, personName, teamName);

  await page.reload();
  await people.getByRole('button', { name: `Remove person ${personName} from this space` }).click();
  await expect(people.getByText('No people in this space.')).toBeVisible();
  await teams.getByRole('button', { name: `Remove team ${teamName} from this space` }).click();
  await expect(teams.getByText('No teams in this space.')).toBeVisible();
  await page.reload();
  await expect(people.getByText('No people in this space.')).toBeVisible();
  await expect(teams.getByText('No teams in this space.')).toBeVisible();
  const unlinked = await read(spaceId);
  expect(unlinked).toMatchObject({ personIds: [], serviceTeamIds: [] });
  expect(unlinked.space.revision).toBe(initial.space.revision + 4);
  expect(unlinked.projects).toEqual(initial.projects);
  expect(await read(siblingId)).toEqual(sibling);
});
