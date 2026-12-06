import { bindCatalogueStep } from '@wbs/contracts';

import { ordinaryReply, readOrdinaryFixture } from './ordinary-context';
import { expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, seedPlan } from './plan-fixture';

test('previews a type change before applying it and explains the protected estimate', async ({
  page,
}, testInfo) => {
  const spikeName = 'Preview Spike';
  const storyName = 'Preview Story';
  const seeded = await seedPlan(
    page,
    { name: 'Type change preview', steps: [], rows: [{ ref: 'spike', name: 'Research risk' }] },
    { run: 'type-preview', worker: testInfo.parallelIndex, test: 'protected-estimate' },
  );
  const { projectId, workPackageId, rowIds } = seeded;
  const workItemId = rowIds['spike'];
  expect(workItemId, 'the seeded research leaf has an ID').toBeTruthy();

  const client = fixtureClient(page);
  const { results } = fixtureSuccess(
    'create the preview fixture types',
    await client.postApiDirectoryCommands({
      body: {
        commands: [
          { kind: 'createWorkItemType', ref: 'spike', name: spikeName },
          { kind: 'createWorkItemType', ref: 'story', name: storyName },
        ],
      },
    }),
  ).body;
  const spikeId = results.find(({ ref }) => ref === 'spike')?.id;
  const storyId = results.find(({ ref }) => ref === 'story')?.id;
  if (spikeId === undefined || storyId === undefined)
    throw new Error('Missing the preview fixture types');

  const { appOrigin, organizationId } = readOrdinaryFixture();
  const { binding } = await ordinaryReply(
    await page.request.post(appOrigin + bindCatalogueStep.path, {
      headers: { origin: appOrigin, 'X-WBS-Expected-Organization': organizationId },
      data: {
        scopeKind: 'project',
        scopeId: projectId,
        workItemTypeId: spikeId,
        position: 0,
        define: {
          code: 'preview-research',
          name: 'Research',
          position: 0,
          defaultEstimateUnit: 'workdays',
          defaultAllowanceBps: 0,
        },
      },
    }),
    bindCatalogueStep.responses[0].schema,
    201,
    'bind Research to spikes',
  );
  const { stepId } = binding;
  const days = { optimistic: 2, realistic: 3, pessimistic: 4 };
  fixtureSuccess(
    'type the leaf and estimate its Research step',
    await client.postApiWorkPackagesByIdCommands({
      params: { id: workPackageId },
      body: {
        commands: [
          { kind: 'patchWorkItem', workItemId, patch: { typeIds: [spikeId] } },
          { kind: 'setEstimate', workItemId, stepId, days },
        ],
      },
    }),
  );
  async function readLeaf() {
    const { workItems } = fixtureSuccess(
      'read the protected research leaf',
      await client['getApiWorkPackagesByIdWork-items']({ params: { id: workPackageId } }),
    ).body;
    const leaf = workItems.find(({ id }) => id === workItemId);
    if (leaf === undefined) throw new Error('The research leaf is missing from the plan');
    return leaf;
  }
  expect(await readLeaf()).toMatchObject({
    typeIds: [spikeId],
    steps: [{ stepId, name: 'Research' }],
    estimates: { [stepId]: days },
  });

  await page.evaluate((id) => {
    localStorage.setItem('wbs.workPackage', id);
  }, workPackageId);
  await page.reload();
  await page.getByText('Columns', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Types', exact: true }).check();
  await page.getByText('Columns', { exact: true }).click();

  const row = page.locator(`tr[data-row-id="${workItemId}"]`);
  const estimate = row.getByLabel('Research estimate for 010');
  await expect(estimate).toHaveValue('2/3/4');
  await expect(row.getByLabel(`Remove ${spikeName} from 010`)).toBeVisible();

  const requests: { path: string; body: unknown }[] = [];
  const commandsPath = `/api/work-packages/${workPackageId}/commands`;
  const previewPath = `/api/work-packages/${workPackageId}/work-items/${workItemId}/type-preview`;
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && (path === previewPath || path === commandsPath)) {
      requests.push({ path, body: request.postDataJSON() });
    }
  });

  async function chooseStory() {
    const picker = row.getByRole('combobox', { name: 'Types for 010' });
    await picker.blur();
    await row.getByLabel('Add a type to 010').click();
    await picker.fill(storyName);
    await expect(row.getByRole('option', { name: storyName, exact: true })).toBeVisible();
    await picker.press('Enter');
  }

  const storyPreview = { path: previewPath, body: { dryRun: true, choice: { typeId: storyId } } };
  await chooseStory();
  await expect.poll(() => requests.at(0)).toEqual(storyPreview);
  await expect(row.getByText(/Research.*estimate/i)).toBeVisible();
  expect(requests).toEqual([storyPreview]);
  await expect(row.getByLabel(`Remove ${spikeName} from 010`)).toBeVisible();
  await expect(estimate).toHaveValue('2/3/4');
  expect(await readLeaf()).toMatchObject({
    typeIds: [spikeId],
    estimates: { [stepId]: days },
  });

  await estimate.fill('');
  await expect(row.getByRole('alert')).toHaveCount(0);
  await estimate.blur();
  await expect.poll(async () => (await readLeaf()).estimates[stepId]).toBeUndefined();
  const clearEstimate = {
    path: commandsPath,
    body: { commands: [{ kind: 'clearEstimate', workItemId, stepId }] },
  };
  expect(requests).toEqual([storyPreview, clearEstimate]);

  await chooseStory();
  await expect(row.getByLabel(`Remove ${storyName} from 010`)).toBeVisible();
  expect(requests).toEqual([
    storyPreview,
    clearEstimate,
    storyPreview,
    {
      path: commandsPath,
      body: { commands: [{ kind: 'patchWorkItem', workItemId, patch: { typeIds: [storyId] } }] },
    },
  ]);
  await expect(row.getByLabel('Research estimate for 010')).toHaveCount(0);
  expect(await readLeaf()).toMatchObject({ typeIds: [storyId], steps: [] });
});
