import { Buffer } from 'node:buffer';

import {
  addSpaceProject,
  clientFromShapes,
  createSpace,
  listStepCatalogue,
  readProject,
  readProjectSteps,
  retireStepDefinition,
  unbindCatalogueStep,
} from '@wbs/contracts';

import { assertOrdinaryAccount, openWorkPackageActions } from './ordinary-context';
import { expect, type Page, test as ordinaryTest } from './ordinary-test';
import { fixtureClient, fixtureSuccess, pageTransport } from './plan-fixture';

const test = ordinaryTest.extend<{
  scopeIdentity: { suffix: string; ownCode: (code: string) => Promise<void> };
}>({
  scopeIdentity: async ({ page, ordinaryRun }, runScenario) => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const codes = new Set<string>();
    const catalogue = clientFromShapes(
      [listStepCatalogue, unbindCatalogueStep, retireStepDefinition] as const,
      pageTransport(page, ordinaryRun.organizationId),
    );
    async function readCatalogue() {
      return fixtureSuccess(
        'read catalogue for scoped fixture ownership',
        await catalogue.listStepCatalogue({}),
      ).body;
    }
    await runScenario({
      suffix,
      ownCode: async (code) => {
        const { definitions } = await readCatalogue();
        expect(definitions.map((definition) => definition.code)).not.toContain(code);
        codes.add(code);
      },
    });
    if (codes.size === 0) return;

    const { definitions, bindings } = await readCatalogue();
    // An organization binding changes the package-wide column union even when the type is unique.
    // Clean up only definitions this test attempted to author and their bindings.
    for (const definition of definitions.filter(({ code }) => codes.has(code))) {
      for (const { bindingId } of bindings.filter(({ stepId }) => stepId === definition.id)) {
        const removed = fixtureSuccess(
          'remove test-owned Step binding',
          await catalogue.unbindCatalogueStep({ params: { bindingId }, body: { dryRun: false } }),
        );
        expect(removed.status).toBe(204);
      }
      fixtureSuccess(
        'retire test-owned Step definition',
        await catalogue.retireStepDefinition({ params: { stepId: definition.id } }),
      );
    }
  },
});

async function defineStep(
  page: Page,
  definition: { name: string; code: string; workItemType: string },
): Promise<void> {
  const form = page.getByRole('form', { name: 'New step definition' });
  await form.getByLabel('Step name').fill(definition.name);
  await form.getByLabel('Step code').fill(definition.code);
  await form.getByLabel('Default estimate unit').selectOption({ label: 'Minutes' });
  await form.getByLabel('Default allowance (%)').fill('12.5');
  await form.getByLabel('Work item type').selectOption({ label: definition.workItemType });
  await form.getByRole('button', { name: 'Create and bind step' }).click();
}

async function bindStep(page: Page, stepId: string, workItemType: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Bind existing step' });
  await form.getByLabel('Existing step').selectOption(stepId);
  await form.getByLabel('Work item type').selectOption({ label: workItemType });
  await form.getByRole('button', { name: 'Bind step here' }).click();
}

test('authors and reads scoped Step bindings through organization, space and project settings', async ({
  page,
  ordinaryRun,
  scopeIdentity: { suffix, ownCode },
}) => {
  const shared = { name: `Scoped review ${suffix}`, code: `review-${suffix}` };
  const local = { name: `Project check ${suffix}`, code: `check-${suffix}` };
  const workItemType = `Scoped spike ${suffix}`;
  const scopeClient = clientFromShapes(
    [createSpace, addSpaceProject, listStepCatalogue, readProjectSteps] as const,
    pageTransport(page, ordinaryRun.organizationId),
  );
  const plans = fixtureClient(page);

  await page.goto('/');
  await assertOrdinaryAccount(page);
  const { project } = fixtureSuccess(
    'create empty project',
    await plans.postApiProjects({ body: { name: `Scoped project ${suffix}` } }),
  ).body;
  const { space } = fixtureSuccess(
    'create named space',
    await scopeClient.postApiSpaces({ body: { name: `Scoped space ${suffix}` } }),
  ).body;
  fixtureSuccess(
    'place empty project in named space',
    await scopeClient.postApiSpacesByIdProjects({
      params: { id: space.id },
      body: { projectId: project.id },
    }),
  );
  const { results } = fixtureSuccess(
    'create real work item type',
    await plans.postApiDirectoryCommands({
      body: { commands: [{ kind: 'createWorkItemType', ref: 'spike', name: workItemType }] },
    }),
  ).body;
  const typeId = results.find(({ ref }) => ref === 'spike')?.id;
  if (typeId === undefined) throw new Error('Missing the assigned work item type');

  async function readCatalogue() {
    return fixtureSuccess('read scoped bindings', await scopeClient.listStepCatalogue({})).body;
  }

  async function readProjectBindings() {
    return (await readCatalogue()).bindings
      .filter(({ scopeKind, scopeId }) => scopeKind === 'project' && scopeId === project.id)
      .sort(
        (left, right) =>
          left.position - right.position ||
          Buffer.compare(Buffer.from(left.bindingId), Buffer.from(right.bindingId)),
      );
  }

  await page.goto('/organization');
  await ownCode(shared.code);
  await defineStep(page, { ...shared, workItemType });
  const organizationBindings = page.getByRole('table', { name: 'Bindings at Organization' });
  await expect(organizationBindings.getByRole('rowheader', { name: shared.name })).toBeVisible();
  const catalogue = await readCatalogue();
  const definition = catalogue.definitions.find(({ code }) => code === shared.code);
  if (definition === undefined)
    throw new Error('The organization did not save its Step definition');
  expect(definition).toMatchObject({
    name: shared.name,
    defaultEstimateUnit: 'minutes',
    defaultAllowanceBps: 1250,
  });
  expect(catalogue.bindings).toContainEqual(
    expect.objectContaining({
      scopeKind: 'organization',
      scopeId: ordinaryRun.organizationId,
      stepId: definition.id,
      workItemTypeId: typeId,
    }),
  );

  await page.goto(`/spaces/${encodeURIComponent(space.id)}`);
  await bindStep(page, definition.id, workItemType);
  const spaceBindings = page.getByRole('table', { name: `Bindings at ${space.name}` });
  await expect(spaceBindings.getByRole('rowheader', { name: shared.name })).toBeVisible();
  expect((await readCatalogue()).bindings).toContainEqual(
    expect.objectContaining({
      scopeKind: 'space',
      scopeId: space.id,
      stepId: definition.id,
      workItemTypeId: typeId,
    }),
  );

  await page.goto('/');
  await openWorkPackageActions(page);
  await page.getByRole('combobox', { name: 'Destination project' }).selectOption(project.id);
  await page.getByRole('link', { name: `Project settings for ${project.name}` }).click();
  await expect(page).toHaveURL(`/projects/${encodeURIComponent(project.id)}/settings`);
  await ownCode(local.code);
  await defineStep(page, { ...local, workItemType: 'Every type' });
  const projectBindings = page.getByRole('table', { name: `Bindings at ${project.name}` });
  await expect(projectBindings.getByRole('rowheader', { name: local.name })).toBeVisible();
  await bindStep(page, definition.id, workItemType);
  await expect(projectBindings.getByRole('rowheader', { name: shared.name })).toBeVisible();

  const resolved = page.getByRole('table', { name: 'Resolved project steps' });
  const inherited = resolved
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: shared.name }) });
  await expect(resolved.getByRole('rowheader', { name: local.name })).toBeVisible();
  await expect(inherited).toHaveCount(0);
  await page
    .getByRole('combobox', { name: 'Resolve steps for' })
    .selectOption({ label: workItemType });
  await expect(inherited.getByRole('listitem')).toHaveText([
    `Organization · ${workItemType}`,
    `Space · ${workItemType}`,
    `Project · ${workItemType}`,
  ]);

  const beforeOrder = await readProjectBindings();
  expect(beforeOrder).toHaveLength(2);
  const first = beforeOrder.at(0);
  if (first === undefined) throw new Error('The project has no first binding');
  const firstIsTyped = first.workItemTypeId === typeId;
  await page
    .getByLabel('View bindings')
    .selectOption({ label: firstIsTyped ? workItemType : 'Every type' });
  await expect(projectBindings.getByRole('rowheader')).toHaveCount(1);
  await projectBindings
    .getByRole('button', {
      name: `Move ${firstIsTyped ? `${shared.name} for ${workItemType}` : `${local.name} for Every type`} later`,
    })
    .click();
  await expect
    .poll(async () => (await readProjectBindings()).map(({ bindingId }) => bindingId))
    .toEqual(beforeOrder.map(({ bindingId }) => bindingId).reverse());

  await page.getByLabel('View bindings').selectOption({ label: 'All types' });
  await projectBindings
    .getByRole('button', { name: `Preview removal of ${shared.name} for ${workItemType}` })
    .click();
  const confirm = page.getByRole('button', { name: 'Confirm binding removal' });
  await expect(confirm).toBeVisible();
  expect((await readProjectBindings()).map(({ stepId }) => stepId)).toContain(definition.id);
  await confirm.click();
  await expect(projectBindings.getByRole('rowheader', { name: shared.name })).toHaveCount(0);
  await expect(inherited.getByRole('listitem')).toHaveText([
    `Organization · ${workItemType}`,
    `Space · ${workItemType}`,
  ]);
  const persisted = fixtureSuccess(
    'read project provenance after removal',
    await scopeClient.readProjectSteps({
      params: { id: project.id },
      query: { type: typeId },
    }),
  ).body.steps.find(({ stepId }) => stepId === definition.id);
  expect(persisted?.via.map(({ scopeKind, scopeId }) => ({ scopeKind, scopeId }))).toEqual([
    { scopeKind: 'organization', scopeId: ordinaryRun.organizationId },
    { scopeKind: 'space', scopeId: space.id },
  ]);
  await expect(
    projectBindings.getByRole('button', { name: new RegExp(`Preview removal of ${shared.name}`) }),
  ).toHaveCount(0);
});

test('renames a Project and deletes only an explicitly confirmed empty Project', async ({
  page,
  ordinaryRun,
  scopeIdentity: { suffix },
}) => {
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
