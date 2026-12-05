import { clientFromShapes, readProject } from '@wbs/contracts';

import { assertOrdinaryAccount } from './ordinary-context';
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
