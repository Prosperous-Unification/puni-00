import { clientFromShapes, moveWorkPackage, readProject, renameProject } from '@wbs/contracts';

import { assertOrdinaryAccount } from './ordinary-context';
import { writeOrdinaryFixture } from './ordinary-sqlite-fixture';
import { expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, pageTransport } from './plan-fixture';

test('renames a Project and deletes only an explicitly confirmed empty Project', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const occupiedName = `Occupied project ${suffix}`;
  const originalName = `Empty project ${suffix}`;
  const renamedName = `Renamed project ${suffix}`;
  await page.goto('/');
  await assertOrdinaryAccount(page);
  const plans = fixtureClient(page);
  const { project: occupied } = fixtureSuccess(
    'create Project with a Work Package',
    await plans.postApiProjects({
      body: { name: occupiedName, workPackage: { name: `Delivery ${suffix}` } },
    }),
  ).body;
  const { project: empty } = fixtureSuccess(
    'create empty Project',
    await plans.postApiProjects({ body: { name: originalName } }),
  ).body;
  const read = clientFromShapes(
    [readProject] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const managementRoute = (id: string) => `/projects/${id}/settings`;
  async function confirm() {
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm deletion' }).click();
  }

  await page.goto(managementRoute(empty.id));
  await expect(page.getByRole('heading', { level: 1, name: originalName })).toBeVisible();
  const name = page.getByRole('textbox', { name: 'Project name' });
  await name.fill(occupiedName);
  await page.getByRole('button', { name: 'Save project name' }).click();
  await expect(page.getByText('A project already uses this name.')).toBeVisible();
  await expect(name).toHaveValue(occupiedName);
  await name.fill(renamedName);
  await page.getByRole('button', { name: 'Save project name' }).click();
  await expect(page.getByRole('heading', { level: 1, name: renamedName })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: renamedName })).toBeVisible();

  await page.goto(managementRoute(occupied.id));
  await expect(page.getByRole('heading', { level: 1, name: occupiedName })).toBeVisible();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await confirm();
  await expect(
    page.getByText('Move all work packages out of this project before deleting it.'),
  ).toBeVisible();
  const preserved = fixtureSuccess(
    'read refused Project',
    await read.getApiProjectsById({ params: { id: occupied.id } }),
  );
  expect(preserved.body.project.workPackages).toHaveLength(1);

  await page.goto(managementRoute(empty.id));
  await expect(page.getByRole('heading', { level: 1, name: renamedName })).toBeVisible();
  const remove = page.getByRole('button', { name: 'Delete project' });
  await remove.click();
  await page
    .getByRole('dialog', { name: `Delete ${renamedName}?` })
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(remove).toBeFocused();
  fixtureSuccess(
    'read Project after cancelled deletion',
    await read.getApiProjectsById({ params: { id: empty.id } }),
  );
  await remove.click();
  await confirm();
  await expect(page.getByRole('heading', { level: 1, name: 'Project deleted' })).toBeVisible();
  const deleted = await read.getApiProjectsById({ params: { id: empty.id } });
  expect(deleted).toMatchObject({ kind: 'refusal', status: 404, body: { error: 'not_found' } });
  await page.getByRole('link', { name: 'Back to work packages' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('previews and confirms a move from the current Project after refusing a stale source', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const name = `Relocate delivery ${suffix}`;
  await page.goto('/');
  await assertOrdinaryAccount(page);
  const plans = fixtureClient(page);
  async function create(name: string) {
    return fixtureSuccess(
      'create move destination',
      await plans.postApiProjects({ body: { name } }),
    ).body.project;
  }
  const created = fixtureSuccess(
    'create first Work Package in source Project',
    await plans.postApiProjects({
      body: { name: `Source ${suffix}`, workPackage: { name } },
    }),
  ).body;
  if (created.workPackage === undefined)
    throw new Error('Project fixture omitted the first package');
  const moving = created.workPackage;
  const source = created.project;
  const competing = await create(`Competing ${suffix}`);
  const target = await create(`Destination ${suffix}`);
  const client = clientFromShapes(
    [moveWorkPackage, readProject, renameProject] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const settings = (id: string) => '/projects/' + encodeURIComponent(id) + '/settings';
  const moveButton = page.getByRole('button', { name: 'Move ' + name });
  async function preview(destination: { id: string; name: string }) {
    await moveButton.click();
    const dialog = page.getByRole('dialog', { name: 'Move ' + name });
    await dialog.getByLabel('Destination project').selectOption(destination.id);
    const confirm = dialog.getByRole('button', { name: 'Confirm move' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('button', { name: 'Preview move' }).click();
    await expect(confirm).toBeEnabled();
    return confirm;
  }
  async function packages(id: string) {
    return fixtureSuccess(
      'read actual Project membership',
      await client.getApiProjectsById({ params: { id } }),
    ).body.project.workPackages;
  }

  await page.goto(settings(source.id));
  const confirm = await preview(target);
  expect((await packages(source.id)).map(({ id }) => id)).toContain(moving.id);
  fixtureSuccess(
    'simulate another authorized writer',
    await client.postApiWorkPackagesByIdMove({
      params: { id: moving.id },
      body: { projectId: competing.id, expectedSourceProjectId: source.id },
    }),
  );
  await confirm.click();
  await expect(page.getByText(name + ' is no longer in this Project.')).toBeVisible();
  await expect(moveButton).toHaveCount(0);
  expect((await packages(competing.id)).map(({ id }) => id)).toContain(moving.id);
  expect(await packages(target.id)).toEqual([]);

  await page.goto(settings(competing.id));
  const apply = await preview(target);
  const newName = 'Renamed ' + target.name;
  fixtureSuccess(
    'rename the destination after the original preview',
    await client.patchApiProjectsById({
      params: { id: target.id },
      body: { name: newName },
    }),
  );
  const readBack = (path: string) =>
    page.waitForResponse(
      (reply) =>
        new URL(reply.url()).pathname === path &&
        reply.request().method() === 'GET' &&
        reply.status() === 200,
    );
  await Promise.all([
    readBack('/api/work-packages/' + moving.id),
    readBack('/api/projects/' + target.id),
    apply.click(),
  ]);
  await expect(page.getByText('Moved ' + name + ' to ' + newName + '.')).toBeVisible();
  await expect(moveButton).toHaveCount(0);
  await page.goto(settings(target.id));
  await expect(moveButton).toBeVisible();
  expect((await packages(target.id)).map(({ id }) => id)).toContain(moving.id);
  expect(await packages(competing.id)).toEqual([]);
});

test('explains destination type conflicts during preview and rechecks them on confirm', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  await page.goto('/');
  await assertOrdinaryAccount(page);
  const plans = fixtureClient(page);
  const { project: source, workPackage: moving } = fixtureSuccess(
    'create move source with a real Work Package',
    await plans.postApiProjects({
      body: { name: `Typed source ${suffix}`, workPackage: { name: `Typed delivery ${suffix}` } },
    }),
  ).body;
  if (moving === undefined) throw new Error('Project fixture omitted the first package');
  const { project: target } = fixtureSuccess(
    'create the destination Project',
    await plans.postApiProjects({ body: { name: `Typed destination ${suffix}` } }),
  ).body;
  const { results } = fixtureSuccess(
    'type an actual work item in the moving package',
    await plans.postApiWorkPackagesByIdCommands({
      params: { id: moving.id },
      body: {
        commands: [
          { kind: 'createWorkItemType', ref: 'in-use', name: `Used type ${suffix}` },
          { kind: 'createWorkItemType', ref: 'permitted', name: `Permitted type ${suffix}` },
          { kind: 'createWorkItem', ref: 'row', name: 'Typed work', parentId: null, afterId: null },
          { kind: 'patchWorkItem', workItemRef: 'row', patch: { typeRefs: ['in-use'] } },
        ],
      },
    }),
  ).body;
  const permitted = results.find(({ ref }) => ref === 'permitted')?.id;
  if (permitted === undefined) throw new Error('Missing the admitted fixture type');

  // The public Project allow-list writer is a separate slice. Seed only this
  // Project in the ordinary run's validated disposable database.
  function setDestinationTypes(typeIds: readonly string[]) {
    writeOrdinaryFixture([
      {
        sql: `INSERT INTO setting_value(scope_kind,scope_id,key,value_json,created_at,created_by)
              VALUES('project',?,'allowedWorkItemTypes',?,1,?)
              ON CONFLICT(scope_kind,scope_id,key) DO UPDATE SET value_json=excluded.value_json`,
        bindings: [target.id, JSON.stringify(typeIds), ordinaryRun.accountId],
      },
    ]);
  }
  setDestinationTypes([permitted]);
  await page.goto('/projects/' + encodeURIComponent(source.id) + '/settings');
  await page.getByRole('button', { name: 'Move ' + moving.name }).click();
  const dialog = page.getByRole('dialog', { name: 'Move ' + moving.name });
  const preview = dialog.getByRole('button', { name: 'Preview move' });
  const confirm = dialog.getByRole('button', { name: 'Confirm move' });
  const conflict = dialog.getByText(
    'The destination Project excludes work item types used in this work package.',
  );
  await dialog.getByLabel('Destination project').selectOption(target.id);
  await preview.click();
  await expect(conflict).toBeVisible();
  await expect(confirm).toBeDisabled();

  setDestinationTypes([]);
  await preview.click();
  await expect(confirm).toBeEnabled();
  setDestinationTypes([permitted]);
  await confirm.click();
  await expect(conflict).toBeVisible();
  await expect(confirm).toBeDisabled();

  const client = clientFromShapes(
    [readProject] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const observed = fixtureSuccess(
    'read the source after destination type refusal',
    await client.getApiProjectsById({ params: { id: source.id } }),
  ).body.project;
  expect(observed.workPackages.map(({ id }) => id)).toEqual([moving.id]);

  setDestinationTypes([]);
  await preview.click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByText('Moved ' + moving.name + ' to ' + target.name + '.')).toBeVisible();
});
