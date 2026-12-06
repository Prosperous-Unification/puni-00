import { bindCatalogueStep } from '@wbs/contracts';

import { ordinaryReply, readOrdinaryFixture } from './ordinary-context';
import { expect, test } from './ordinary-test';
import { fixtureClient, fixtureSuccess, seedPlan } from './plan-fixture';

test('shows only the steps resolved for each leaf in the estimates table', async ({
  page,
}, testInfo) => {
  const seeded = await seedPlan(
    page,
    {
      name: 'Per-leaf estimates',
      steps: [],
      rows: [
        { ref: 'story', name: 'Story leaf' },
        { ref: 'spike', name: 'Spike leaf' },
        { ref: 'untyped', name: 'Untyped leaf' },
      ],
    },
    { run: 'per-leaf', worker: testInfo.parallelIndex, test: 'estimates' },
  );
  const client = fixtureClient(page);
  const { results } = fixtureSuccess(
    'create catalogue fixture types',
    await client.postApiDirectoryCommands({
      body: {
        commands: [
          { kind: 'createWorkItemType', ref: 'story', name: 'Estimate story' },
          { kind: 'createWorkItemType', ref: 'spike', name: 'Estimate spike' },
        ],
      },
    }),
  ).body;
  const storyType = results.find(({ ref }) => ref === 'story')?.id;
  const spikeType = results.find(({ ref }) => ref === 'spike')?.id;
  if (storyType === undefined || spikeType === undefined) {
    throw new Error('The directory did not return both fixture types');
  }

  const { appOrigin, organizationId } = readOrdinaryFixture();
  const headers = { origin: appOrigin, 'X-WBS-Expected-Organization': organizationId };
  const scope = { scopeKind: 'project', scopeId: seeded.projectId } as const;
  const stepIds = new Map<string, string>();
  for (const [name, code, position] of [
    ['Leaf Dev', 'leaf-dev', 0],
    ['Leaf Review', 'leaf-review', 1],
    ['Leaf QA', 'leaf-qa', 2],
  ] as const) {
    const { binding } = await ordinaryReply(
      await page.request.post(appOrigin + bindCatalogueStep.path, {
        headers,
        data: {
          ...scope,
          workItemTypeId: storyType,
          position,
          define: { code, name, position, defaultEstimateUnit: 'workdays', defaultAllowanceBps: 0 },
        },
      }),
      bindCatalogueStep.responses[0].schema,
      201,
      'Bind story step',
    );
    stepIds.set(name, binding.stepId);
  }
  for (const [name, position] of [
    ['Leaf QA', 2],
    ['Leaf Dev', 3],
  ] as const) {
    const stepId = stepIds.get(name);
    if (stepId === undefined) throw new Error('Missing fixture step ' + name);
    await ordinaryReply(
      await page.request.post(appOrigin + bindCatalogueStep.path, {
        headers,
        data: { ...scope, workItemTypeId: spikeType, position, stepId },
      }),
      bindCatalogueStep.responses[0].schema,
      201,
      'Bind spike step',
    );
  }

  const { workPackageId, rowIds } = seeded;
  fixtureSuccess(
    'apply actual types to the catalogue fixture leaves',
    await client.postApiWorkPackagesByIdCommands({
      params: { id: workPackageId },
      body: {
        commands: [
          { kind: 'patchWorkItem', workItemId: rowIds['story'], patch: { typeIds: [storyType] } },
          { kind: 'patchWorkItem', workItemId: rowIds['spike'], patch: { typeIds: [spikeType] } },
        ],
      },
    }),
  );
  const tree = fixtureSuccess(
    'read the current catalogue fixture tree',
    await client['getApiWorkPackagesByIdWork-items']({ params: { id: workPackageId } }),
  ).body;
  expect(tree.steps.map(({ name }) => name)).toEqual(['Leaf Dev', 'Leaf Review', 'Leaf QA']);
  expect(tree.workItems.map(({ id, steps }) => [id, steps?.map(({ name }) => name)])).toEqual([
    [rowIds['story'], ['Leaf Dev', 'Leaf Review', 'Leaf QA']],
    [rowIds['spike'], ['Leaf QA', 'Leaf Dev']],
    [rowIds['untyped'], []],
  ]);

  await page.evaluate((id) => {
    localStorage.setItem('wbs.workPackage', id);
  }, workPackageId);
  await page.reload();
  const story = page.locator(`tr[data-row-id="${rowIds['story']}"]`);
  const spike = page.locator(`tr[data-row-id="${rowIds['spike']}"]`);
  const untyped = page.locator(`tr[data-row-id="${rowIds['untyped']}"]`);

  const storyReview = story.getByLabel('Leaf Review estimate for 010');
  const appFault = page.locator('[data-app-fault]');
  await expect(storyReview.or(appFault)).toBeVisible();
  expect(await appFault.count()).toBe(0);
  await expect(spike.getByLabel('Leaf Dev estimate for 020')).toBeVisible();
  await expect(spike.getByLabel('Leaf QA estimate for 020')).toBeVisible();
  await expect(spike.getByText('Step order: Leaf QA → Leaf Dev')).toBeVisible();
  await expect(spike.getByLabel('Leaf Review estimate for 020')).toHaveCount(0);
  await expect(untyped.getByText('No applicable steps')).toBeVisible();
  await expect(untyped.getByLabel(/^Leaf .* estimate for 030$/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Unfold Leaf Review estimates' }).click();
  await expect(story.getByLabel('Leaf Review optimistic for 010')).toBeVisible();
  await expect(story.getByLabel('Leaf Review assignee for 010')).toBeVisible();
  await expect(spike.getByLabel(/^Leaf Review .* for 020$/)).toHaveCount(0);
  await expect(untyped.getByLabel(/^Leaf Review .* for 030$/)).toHaveCount(0);

  const spikeDev = spike.getByLabel('Leaf Dev estimate for 020');
  const spikeQa = spike.getByLabel('Leaf QA estimate for 020');
  await spikeDev.press('Tab');
  await expect(spikeQa).toBeFocused();
  await spikeQa.press('Shift+Tab');
  await expect(spikeDev).toBeFocused();

  fixtureSuccess(
    'change the untyped leaf to a spike',
    await client.postApiWorkPackagesByIdCommands({
      params: { id: workPackageId },
      body: {
        commands: [
          { kind: 'patchWorkItem', workItemId: rowIds['untyped'], patch: { typeIds: [spikeType] } },
        ],
      },
    }),
  );
  await expect(untyped.getByLabel('Leaf QA estimate for 030')).toBeVisible();
  await expect(untyped.getByText('Step order: Leaf QA → Leaf Dev')).toBeVisible();
  await expect(untyped.getByText('No applicable steps')).toHaveCount(0);
  await expect(untyped.getByLabel(/^Leaf Review .* for 030$/)).toHaveCount(0);
});
