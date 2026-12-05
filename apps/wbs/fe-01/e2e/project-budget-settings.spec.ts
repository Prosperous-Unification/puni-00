import { clientFromShapes, patchProjectSettings, readWorkPackage } from '@wbs/contracts';

import { assertOrdinaryAccount } from './ordinary-context';
import { expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, pageTransport } from './plan-fixture';

test('sets and clears a Project budget factor inherited by its Work Package', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  await page.goto('/');
  await assertOrdinaryAccount(page);
  const { project, workPackage } = fixtureSuccess(
    'create the Project and its Work Package',
    await fixtureClient(page).postApiProjects({
      body: { name: `Budget factor ${suffix}`, workPackage: { name: `Delivery ${suffix}` } },
    }),
  ).body;
  if (workPackage === undefined) throw new Error('Combined creation returned no Work Package');
  const { id: packageId, name: packageName } = workPackage;
  const projectUrl = `/projects/${encodeURIComponent(project.id)}/settings`;
  const workPackageUrl = `/?workPackage=${encodeURIComponent(packageId)}`;
  const client = clientFromShapes(
    [readWorkPackage] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const field = page.getByRole('spinbutton', { name: 'Budget factor', exact: true });
  const panel = page.getByRole('region', { name: 'Budget factor', exact: true });
  const clear = panel.getByRole('button', { name: 'Clear override' });
  const endpoint = patchProjectSettings.path.replace(':id', encodeURIComponent(project.id));
  async function expectInherited(factor: number) {
    const stored = fixtureSuccess(
      'read the actual committed Work Package',
      await client.getApiWorkPackagesById({ params: { id: packageId } }),
    ).body.workPackage;
    expect(stored.projectId).toBe(project.id);
    expect(stored.budgetFactor).toBe(factor);
    await page.goto(workPackageUrl);
    await expect(page.getByRole('combobox', { name: 'Work package' })).toHaveValue(packageName);
    await page.getByRole('button', { name: 'Work package settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Work package settings' });
    await dialog.getByRole('tab', { name: 'General' }).click();
    const inherited = dialog.getByRole('group', { name: 'Budget factor' });
    await expect(inherited.getByText(String(factor), { exact: true })).toBeVisible();
    await expect(inherited.getByText('Managed at project level')).toBeVisible();
    await expect(inherited.getByRole('spinbutton')).toHaveCount(0);
  }
  function nextPatch() {
    return page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' && new URL(response.url()).pathname === endpoint,
    );
  }
  await page.goto(projectUrl);
  await expect(field).toHaveValue('1');
  await expect(panel.getByText('Default', { exact: true })).toBeVisible();
  await expect(clear).toBeDisabled();
  await field.fill('2.5');
  const write = nextPatch();
  await panel.getByRole('button', { name: 'Save budget factor' }).click();
  const written = await write;
  expect(written.status()).toBe(200);
  expect(written.request().postDataJSON()).toEqual({ budgetFactor: 2.5 });
  await expect(field).toHaveValue('2.5');
  await expect(panel.getByText('Project override', { exact: true })).toBeVisible();
  await expect(clear).toBeEnabled();
  await expectInherited(2.5);
  await page.goto(projectUrl);
  await expect(field).toHaveValue('2.5');
  const reset = nextPatch();
  await clear.click();
  const restored = await reset;
  expect(restored.status()).toBe(200);
  expect(restored.request().postDataJSON()).toEqual({ budgetFactor: null });
  await expect(field).toHaveValue('1');
  await expect(panel.getByText('Default', { exact: true })).toBeVisible();
  await expect(clear).toBeDisabled();
  await expectInherited(1);
});
