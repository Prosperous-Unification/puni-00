import { clientFromShapes, createProject, readProject, validateSchema } from '@wbs/contracts';

import { assertOrdinaryAccount, openWorkPackageActions } from './ordinary-context';
import { expect, test } from './ordinary-test';
import { fixtureSuccess, pageTransport } from './plan-fixture';

test('creates a Project and its first Work Package together and opens the committed pair', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const projectName = `Project ${suffix}`;
  const packageName = `First delivery ${suffix}`;
  await page.goto('/');
  await assertOrdinaryAccount(page);
  await openWorkPackageActions(page);
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  const submit = dialog.getByRole('button', { name: 'Create project' });
  await expect(submit).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Project name' }).fill(projectName);
  await expect(submit).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'First work package name' }).fill(packageName);

  const posts: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && (path === '/api/projects' || path === '/api/work-packages'))
      posts.push(path);
  });
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/projects' &&
      response.request().method() === 'POST',
  );
  await submit.click();
  const response = await created;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toEqual({
    name: projectName,
    workPackage: { name: packageName },
  });
  const decoded = await validateSchema(createProject.responses[0].schema, await response.json());
  if (decoded.issues !== undefined || decoded.value.workPackage === undefined)
    throw new Error('Combined create returned no committed pair');
  const { project, workPackage } = decoded.value;
  expect(workPackage.projectId).toBe(project.id);

  const picker = page.getByRole('combobox', { name: 'Work package' });
  await expect(dialog).toBeHidden();
  await expect(picker).toHaveValue(packageName);
  await expect(page.getByRole('button', { name: 'Add work item' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wbs.workPackage')))
    .toBe(workPackage.id);
  await openWorkPackageActions(page);
  await expect(page.getByRole('combobox', { name: 'Destination project' })).toHaveValue(project.id);
  await page.reload();
  await expect(picker).toHaveValue(packageName);
  await openWorkPackageActions(page);
  await expect(page.getByRole('combobox', { name: 'Destination project' })).toHaveValue('');
  await expect(
    page.getByRole('banner').getByRole('button', { name: 'Create new work package' }),
  ).toBeDisabled({ timeout: 5_000 });
  expect(posts).toEqual(['/api/projects']);

  const client = clientFromShapes(
    [readProject] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const read = fixtureSuccess(
    'read committed Project and first Work Package',
    await client.getApiProjectsById({ params: { id: project.id } }),
  );
  expect(read.body.project).toMatchObject({
    name: projectName,
    workPackages: [{ id: workPackage.id, name: packageName }],
  });
});
