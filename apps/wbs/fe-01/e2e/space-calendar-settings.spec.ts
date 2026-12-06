import {
  addSpaceProject,
  clientFromShapes,
  createSpace,
  patchSpaceSettings,
  readOrganizationSettings,
  readSpaceSettings,
  readWorkPackageSettings,
} from '@wbs/contracts';

import { assertOrdinaryAccount } from './ordinary-context';
import { expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, pageTransport } from './plan-fixture';

test('shows inherited Space settings in the running Work Package', async ({
  page,
  ordinaryRun,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  await page.goto('/');
  await assertOrdinaryAccount(page);
  const { project, workPackage } = fixtureSuccess(
    'create Work Package',
    await fixtureClient(page).postApiProjects({
      body: {
        name: 'Space Project ' + suffix,
        workPackage: { name: 'Space Work Package ' + suffix },
      },
    }),
  ).body;
  if (workPackage === undefined) throw new Error('Missing Work Package');
  const client = clientFromShapes(
    [
      createSpace,
      addSpaceProject,
      patchSpaceSettings,
      readOrganizationSettings,
      readSpaceSettings,
      readWorkPackageSettings,
    ] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const { space } = fixtureSuccess(
    'create Space',
    await client.postApiSpaces({
      body: { name: 'Space settings ' + suffix },
    }),
  ).body;
  const params = { id: space.id };
  const organizationSettings = fixtureSuccess(
    'read Organization settings',
    await client.getApiOrganizationSettings({}),
  ).body.settings;
  const emptySpaceSettings = fixtureSuccess(
    'read settings on an empty Space as its manager',
    await client.getApiSpacesByIdSettings({ params }),
  ).body.settings;
  expect(emptySpaceSettings).toEqual(organizationSettings);
  fixtureSuccess(
    'place Project in Space',
    await client.postApiSpacesByIdProjects({
      params,
      body: { projectId: project.id },
    }),
  );
  const date = '2026-12-07';
  const initialPoint = {
    date,
    name: 'Initial Space point ' + suffix,
    markerId: crypto.randomUUID(),
  };
  fixtureSuccess(
    'seed an inherited Space point',
    await client.patchApiSpacesByIdSettings({
      params,
      body: { calendarMarkers: { add: [initialPoint] } },
    }),
  );
  await page.goto('/?workPackage=' + encodeURIComponent(workPackage.id));
  await expect(page.getByRole('combobox', { name: 'Work package' })).toHaveValue(workPackage.name);
  const start = page.getByLabel('Work package start date');
  await start.fill(date);
  await start.blur();
  await page.getByRole('button', { name: 'Add work item' }).click();
  await expect(page.getByLabel('Name of 010')).toBeVisible();
  await page.getByRole('button', { name: 'Gantt', exact: true }).click();
  await expect(page.locator('[data-gantt-chart]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Live', exact: true })).toBeVisible();
  const initialChip = page.locator('[data-marker-chip]', { hasText: initialPoint.name });
  await expect(initialChip).toHaveCount(1);
  const packageParams = { id: workPackage.id };
  const { value: ancestorTimezone } = fixtureSuccess(
    'read initial Work Package settings',
    await client.getApiWorkPackagesByIdSettings({ params: packageParams }),
  ).body.settings.timezone;
  const spaceTimezone = ancestorTimezone === 'Europe/Berlin' ? 'America/New_York' : 'Europe/Berlin';
  const point = { date, name: 'Space calendar point ' + suffix };
  fixtureSuccess(
    'write Space settings',
    await client.patchApiSpacesByIdSettings({
      params,
      body: {
        timezone: spaceTimezone,
        calendarMarkers: { add: [point], remove: [initialPoint.markerId] },
      },
    }),
  );
  const inherited = fixtureSuccess(
    'read Work Package provenance',
    await client.getApiWorkPackagesByIdSettings({
      params: packageParams,
    }),
  );
  expect(inherited.body.settings.timezone.provenance).toEqual({ level: 'space', id: space.id });
  const chip = page.locator('[data-marker-chip]', { hasText: point.name });
  // Proof: suppressing post-commit Space delivery left the subscribed chart at zero chips.
  await expect(chip).toHaveCount(1);
  await expect(initialChip).toHaveCount(0);
  await page.getByRole('button', { name: 'Work package settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Work package settings' });
  await dialog.getByRole('tab', { name: 'Timezone' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Timezone' })).toHaveValue(spaceTimezone);
  await page.keyboard.press('Escape');
  fixtureSuccess(
    'clear Space settings',
    await client.patchApiSpacesByIdSettings({
      params,
      body: { timezone: null, calendarMarkers: null },
    }),
  );
  await expect(chip).toHaveCount(0);
  await page.getByRole('button', { name: 'Work package settings' }).click();
  await dialog.getByRole('tab', { name: 'Timezone' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Timezone' })).toHaveValue(ancestorTimezone);
});
