import type { SubtreeStore, WorkItemStore } from '@wbs/core';
import { createLocalDependencyContext } from '@wbs/core';
import { servicesOver } from '@wbs/core/compose';
import { createWorkingPlan } from '@wbs/core/module/plan-commands/working-plan.resource';
import { LEGACY_EDIT_ADMISSION } from '@wbs/core/ports/edit-admission';
import { recordingBroadcaster } from '@wbs/core/testing/broadcast-fixture';
import { testClock } from '@wbs/core/testing/clock-fixture';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { expect, test } from 'bun:test';

import type { StepCatalogueEvidence, StepCatalogueFixture } from '../step-catalogue-fixture';

/** Awaits the actual operation's terminal rejection before any persistence assertion. */
export async function observeMoveFailure(call: Promise<unknown>): Promise<unknown> {
  const observed = await call.then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  expect(observed.ok).toBe(false);
  if (observed.ok) throw Error('owned move unexpectedly resolved');
  return observed.cause;
}

/** Checks a real rejection after it settles, without awaiting a void matcher or using an untyped asymmetric field. */
export async function expectMoveError(call: Promise<unknown>, message: string): Promise<void> {
  const cause = await observeMoveFailure(call);
  expect(cause).toBeInstanceOf(Error);
  if (!(cause instanceof Error)) throw cause;
  expect(cause.message).toContain(message);
}

export const MOVE_PERSON = 'move-person';

type OpenMoveFixture<Fixture extends StepCatalogueFixture = StepCatalogueFixture> =
  () => Promise<Fixture>;

type CloseMoveFixture = StepCatalogueFixture & { readCommittedEvidence(): StepCatalogueEvidence };

async function withinMoveFixture<Fixture extends StepCatalogueFixture>(
  open: OpenMoveFixture<Fixture>,
  act: (fixture: Fixture) => Promise<void>,
): Promise<void> {
  const fixture = await open();
  const execution = await act(fixture).then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  const closing = await fixture.close().then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  if (!execution.ok && !closing.ok)
    throw new AggregateError(
      [execution.cause, closing.cause],
      'move assertion and Source close failed',
      { cause: closing.cause },
    );
  if (!execution.ok) throw execution.cause;
  if (!closing.ok) throw closing.cause;
}

async function seedMove(fixture: StepCatalogueFixture, reach: 'all' | 'destination' = 'all') {
  const { source, seed } = fixture,
    { stores } = source;
  expect(
    await stores.stepCatalogue.defineAndBindStep(
      seed.organizationId,
      {
        id: 'owned-move-step',
        code: 'owned-move',
        name: 'Owned move step',
        position: 10,
        defaultEstimateUnit: 'workdays',
        defaultAllowancePercent: 0,
      },
      {
        bindingId: 'owned-move-binding',
        scopeKind: 'organization',
        scopeId: seed.organizationId,
        workItemTypeId: reach === 'destination' ? seed.typeId : null,
        position: 10,
      },
      seed.stamp,
    ),
  ).toMatchObject({ ok: true });
  for (const row of [
    workItemRow({
      id: 'move-destination',
      workPackageId: seed.workPackageId,
      name: 'Destination',
      position: 10,
      readiness: 'ready',
      hold: 'on_hold',
    }),
    workItemRow({
      id: 'move-existing',
      workPackageId: seed.workPackageId,
      name: 'Existing work',
      position: 20,
    }),
    workItemRow({ id: 'move-sibling', workPackageId: seed.workPackageId, position: 30 }),
  ])
    await stores.workItems.insert(row, [], seed.stamp);
  if (reach === 'destination') {
    for (const [workItemId, typeId] of [
      ['move-destination', seed.typeId],
      ['move-existing', seed.secondTypeId],
    ] as const) {
      expect(
        await stores.workItems.patch(workItemId, { typeIds: [typeId] }, seed.stamp),
      ).toMatchObject({ ok: true });
    }
  }
  expect(await stores.demands.set('move-destination', 'move-resource', 2, seed.stamp)).toBe(
    'written',
  );
  const write = {
    workPackageId: seed.workPackageId,
    workItemId: 'move-existing',
    parentId: 'move-destination',
    position: 10,
    respaced: [],
  };
  return { source, stores, seed, write, stepId: 'owned-move-step' };
}

/** Registers actual Source operations; the adapter opener retains DB, migration and close ownership. */
export function registerMoveWriteCases(
  adapter: string,
  open: OpenMoveFixture<CloseMoveFixture>,
  openExternal: OpenMoveFixture,
): void {
  for (const kind of ['public', 'ordinary', 'repair', 'retained-plan'] as const) {
    test(adapter + ' work item port has no raw move in the ' + kind + ' scope', async () => {
      await withinMoveFixture(open, async ({ source, seed }) => {
        const expectNoMove = (workItems: WorkItemStore) => {
          expect('move' in workItems).toBe(false);
          expect(Reflect.get(workItems, 'move')).toBeUndefined();
        };
        if (kind === 'public') {
          expectNoMove(source.stores.workItems);
          return;
        }
        if (kind === 'ordinary' || kind === 'retained-plan') {
          await source.uow.run((scope) => {
            if (kind === 'ordinary') expectNoMove(scope.stores.workItems);
            else {
              const plan = createWorkingPlan(scope, seed.workPackageId);
              try {
                expectNoMove(plan.stores.workItems);
              } finally {
                plan.close();
              }
            }
            return Promise.resolve({ commit: false, value: undefined });
          });
          return;
        }
        let inspected = false;
        await source.uow.run<undefined>(() =>
          Promise.resolve({
            commit: false,
            value: undefined,
            afterRollback: ({ stores }) => {
              expectNoMove(stores.workItems);
              inspected = true;
              return Promise.resolve();
            },
          }),
        );
        expect(inspected).toBe(true);
      });
    });
  }
  for (const family of ['typed_dependency', 'external_dependency'] as const) {
    for (const predecessor of [true, false]) {
      test(
        adapter +
          ' owned move refuses ' +
          family +
          ' on the destination ' +
          (predecessor ? 'predecessor' : 'successor'),
        async () => {
          await withinMoveFixture(
            family === 'external_dependency' ? openExternal : open,
            async (fixture) => {
              const { source, stores, seed, write, stepId } = await seedMove(fixture);
              const protectedEnd = {
                workPackageId: seed.workPackageId,
                workItemId: 'move-destination',
                scope: 'node' as const,
                stepId,
              };
              const peer = {
                workPackageId:
                  family === 'external_dependency' ? seed.siblingWorkPackageId : seed.workPackageId,
                workItemId:
                  family === 'external_dependency' ? 'move-external-peer' : 'move-sibling',
                scope: 'whole' as const,
              };
              if (family === 'external_dependency')
                await stores.workItems.insert(
                  workItemRow({
                    id: peer.workItemId,
                    workPackageId: peer.workPackageId,
                  }),
                  [],
                  seed.stamp,
                );
              const successor = predecessor ? peer : protectedEnd;
              const edge = {
                id: 'move-edge',
                workPackageId: successor.workPackageId,
                predecessor: predecessor ? protectedEnd : peer,
                successor,
                type: 'FS' as const,
              };
              await stores.typedDependencies.add(edge, seed.stamp);
              expect(await stores.typedDependencies.listIncident([seed.workPackageId])).toEqual([
                edge,
              ]);
              if (family === 'external_dependency')
                expect(await stores.typedDependencies.listIncident([peer.workPackageId])).toEqual([
                  edge,
                ]);
              const before = fixture.readEvidence();
              expect(await source.stores.subtrees.writeMove(write, seed.stamp)).toEqual({
                kind: 'step_nodes_in_use',
                count: 1,
                pairs: [
                  {
                    id: 'move-destination',
                    name: 'Destination',
                    stepId,
                    workPackageId: seed.workPackageId,
                    facts: [family],
                  },
                ],
              });
              expect(fixture.readEvidence()).toEqual(before);
            },
          );
        },
      );
    }
  }
  for (const finalChild of [true, false]) {
    test(
      adapter +
        (finalChild
          ? ' owned move refuses to strand a subtree claim on a leaf'
          : ' owned move retains a subtree claim when its parent stays a parent'),
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { stores, seed, write } = await seedMove(fixture);
          expect(await stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
            kind: 'written',
          });
          const claim = {
            id: 'move-subtree-claim',
            workItemId: write.parentId,
            stepId: null,
            personId: MOVE_PERSON,
            runId: null,
            parentClaimId: null,
            accountId: seed.stamp.by,
          };
          expect(await stores.claims.add([claim], [], seed.stamp, [])).toBe('written');
          expect(await stores.claims.findById(seed.workPackageId, claim.id)).toEqual(claim);
          const before = fixture.readEvidence();
          if (finalChild) {
            expect(
              await stores.subtrees.writeMove({ ...write, parentId: null }, seed.stamp),
            ).toEqual({ kind: 'source_parent_claimed' });
            expect(fixture.readEvidence()).toEqual(before);
            // A deliberately cross-owner parent reference cannot count as a child in this package.
            await stores.workItems.insert(
              workItemRow({
                id: 'foreign-parent-reference',
                workPackageId: seed.foreignWorkPackageId,
                parentId: write.parentId,
              }),
              [],
              seed.stamp,
            );
            const corrupt = fixture.readEvidence();
            expect(
              await stores.subtrees.writeMove({ ...write, parentId: null }, seed.stamp),
            ).toEqual({ kind: 'source_parent_claimed' });
            expect(fixture.readEvidence()).toEqual(corrupt);
          } else {
            expect(
              await stores.subtrees.writeMove({ ...write, position: 30 }, seed.stamp),
            ).toMatchObject({ kind: 'written' });
            expect(
              await stores.subtrees.writeMove(
                { ...write, workItemId: 'move-sibling', position: 20 },
                seed.stamp,
              ),
            ).toMatchObject({ kind: 'written' });
            expect(await stores.workItems.findById('move-sibling')).toMatchObject({
              parentId: write.parentId,
            });
            expect(
              await stores.subtrees.writeMove({ ...write, parentId: null }, seed.stamp),
            ).toMatchObject({ kind: 'written' });
            expect(await stores.workItems.findById(write.workItemId)).toMatchObject({
              parentId: null,
            });
            expect(await stores.claims.listByWorkPackage(seed.workPackageId)).toEqual([claim]);
          }
        });
      },
    );
  }
  test(
    adapter + ' owned move preserves the destination allocator without copying it to existing work',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write, stepId } = await seedMove(fixture, 'destination');
        const allocator = { workItemId: 'move-destination', stepId, issued: 11 };
        const owners = [allocator.workItemId, write.workItemId];
        expect(await stores.estimates.readTarget(allocator.workItemId, stepId)).toMatchObject({
          kind: 'resolved',
        });
        expect(await stores.estimates.readTarget(write.workItemId, stepId)).not.toMatchObject({
          kind: 'resolved',
        });
        await stores.attempts.raiseIssued([allocator]);
        expect(await stores.attempts.listIssued(seed.workPackageId, owners)).toEqual([allocator]);
        expect(await source.stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
          kind: 'written',
        });
        expect(await stores.attempts.listIssued(seed.workPackageId, owners)).toEqual([allocator]);
        expect(await stores.workItems.findById(write.workItemId)).toMatchObject({
          parentId: allocator.workItemId,
        });
      });
    },
  );
  for (const kind of [
    'estimate',
    'actual',
    'progress',
    'measure',
    'measure_estimate',
    'attempt',
    'assignment',
    'claim',
    'blockage',
    'parallel',
  ] as const) {
    test(
      adapter +
        ' owned move refuses destination ' +
        kind +
        ' before statements, demand, positions or publication change',
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { source, stores, seed, write, stepId } = await seedMove(fixture);
          const address = { workItemId: 'move-destination', stepId };
          switch (kind) {
            case 'estimate':
              expect(
                await stores.estimates.set(
                  { ...address, optimistic: 1, realistic: 2, pessimistic: 3 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'actual':
              expect(
                await stores.actuals.set({ ...address, days: 2, recordedAt: 100 }, seed.stamp),
              ).toBe('written');
              break;
            case 'progress':
              expect(
                await stores.progress.set(
                  { ...address, state: 'in_progress', statedAt: 100 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'measure':
              expect(
                await stores.measures.set(
                  { ...address, metric: 'token_actual', value: 3, recordedAt: 100 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'measure_estimate':
              expect(
                await stores.measureEstimates.set(
                  {
                    ...address,
                    key: 'tokens',
                    optimistic: 1,
                    realistic: 2,
                    pessimistic: 3,
                    singlePoint: false,
                  },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'attempt':
              expect(
                await stores.attempts.start(
                  {
                    ...address,
                    startedAt: 100,
                    executorPersonId: null,
                    reference: null,
                    note: null,
                  },
                  seed.stamp,
                ),
              ).toMatchObject({ ok: true, attempt: { attemptNumber: 1 } });
              expect(
                await stores.attempts.listIssued(seed.workPackageId, [address.workItemId]),
              ).toEqual([{ ...address, issued: 1 }]);
              break;
            case 'assignment':
            case 'claim': {
              const personId = MOVE_PERSON;
              if (kind === 'assignment') {
                expect(
                  await stores.directory.assign(address.workItemId, stepId, personId, seed.stamp),
                ).toEqual({ ok: true });
              } else {
                expect(
                  await stores.claims.add(
                    [
                      {
                        ...address,
                        id: 'move-claim',
                        personId,
                        runId: null,
                        parentClaimId: null,
                        accountId: seed.stamp.by,
                      },
                    ],
                    [],
                    seed.stamp,
                    [],
                  ),
                ).toBe('written');
              }
              break;
            }
            case 'blockage':
              expect(await stores.blockages.set({ ...address, blockedAt: 100 }, seed.stamp)).toBe(
                'written',
              );
              break;
            case 'parallel':
              await stores.stepParallels.set({ ...address, maxParallel: 2 }, seed.stamp);
              expect(
                await stores.stepParallels.listByWorkItems(seed.workPackageId, [
                  address.workItemId,
                ]),
              ).toEqual([{ ...address, maxParallel: 2 }]);
              break;
          }
          const before = fixture.readEvidence();
          expect(await source.stores.subtrees.writeMove(write, seed.stamp)).toEqual({
            kind: 'step_nodes_in_use',
            count: 1,
            pairs: [
              {
                id: 'move-destination',
                name: 'Destination',
                stepId,
                workPackageId: seed.workPackageId,
                facts: [kind],
              },
            ],
          });
          expect(fixture.readEvidence()).toEqual(before);
        });
      },
    );
  }
  test(
    adapter +
      ' owned move commits an empty destination with its nonpoint clears and exact before-image',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write } = await seedMove(fixture);
        expect(await source.stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
          kind: 'written',
          record: {
            workPackageId: seed.workPackageId,
            workItemId: 'move-existing',
            fromParentId: null,
            fromPosition: 20,
            parentId: 'move-destination',
            position: 10,
            destinationStatements: {
              workItemId: 'move-destination',
              readiness: 'ready',
              hold: 'on_hold',
            },
            clearedDemands: [
              { workItemId: 'move-destination', resourceId: 'move-resource', units: 2 },
            ],
          },
        });
        expect(await stores.workItems.findById('move-existing')).toMatchObject({
          parentId: 'move-destination',
          position: 10,
        });
        expect(await stores.workItems.findById('move-destination')).toMatchObject({
          readiness: null,
          hold: null,
        });
        expect(await stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([]);
        expect(await stores.workItems.findById('move-sibling')).toMatchObject({
          parentId: null,
          position: 30,
        });
      });
    },
  );
  test(adapter + ' owned move refusal preserves unrelated writes in its actual loan', async () => {
    await withinMoveFixture(open, async (fixture) => {
      const { source, stores, seed, write, stepId } = await seedMove(fixture);
      expect(
        await stores.estimates.set(
          { workItemId: 'move-destination', stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
          seed.stamp,
        ),
      ).toBe('written');
      await source.uow.run(async ({ stores: borrowed }) => {
        expect(
          await borrowed.workItems.patch(
            'move-sibling',
            { name: 'Unrelated survives' },
            seed.stamp,
          ),
        ).toMatchObject({ ok: true });
        const before = await borrowed.workItems.listByWorkPackage(seed.workPackageId);
        expect(await borrowed.subtrees.writeMove(write, seed.stamp)).toMatchObject({
          kind: 'step_nodes_in_use',
          count: 1,
        });
        expect(await borrowed.workItems.listByWorkPackage(seed.workPackageId)).toEqual(before);
        return { commit: true, value: undefined };
      });
      expect(await stores.workItems.findById('move-sibling')).toMatchObject({
        name: 'Unrelated survives',
      });
      expect(await stores.workItems.findById('move-destination')).toMatchObject({
        readiness: 'ready',
        hold: 'on_hold',
      });
      expect(await stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([
        { workItemId: 'move-destination', resourceId: 'move-resource', units: 2 },
      ]);
    });
  });
  test(adapter + ' owned move refuses stale respacing before any structural change', async () => {
    await withinMoveFixture(open, async (fixture) => {
      const { source, seed, write } = await seedMove(fixture),
        before = fixture.readEvidence();
      expect(
        await source.stores.subtrees.writeMove(
          { ...write, respaced: [{ id: 'move-sibling', position: 99 }] },
          seed.stamp,
        ),
      ).toEqual({ kind: 'stale_transition' });
      expect(fixture.readEvidence()).toEqual(before);
    });
  });
  test(
    adapter + ' owned move keeps missing and foreign destinations opaque and unchanged',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write } = await seedMove(fixture);
        await stores.workItems.insert(
          workItemRow({ id: 'move-foreign-parent', workPackageId: seed.foreignWorkPackageId }),
          [],
          seed.stamp,
        );
        const before = fixture.readEvidence();
        for (const changed of [
          { ...write, workItemId: 'absent' },
          { ...write, parentId: 'absent' },
          { ...write, parentId: 'move-foreign-parent' },
        ]) {
          expect(await source.stores.subtrees.writeMove(changed, seed.stamp)).toEqual({
            kind: 'not_found',
          });
          expect(fixture.readEvidence()).toEqual(before);
        }
      });
    },
  );
  test(
    adapter + ' owned move rejects nonfinite positions and duplicate respacing without writes',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed, write } = await seedMove(fixture),
          before = fixture.readEvidence();
        for (const { changed, message } of [
          { changed: { ...write, position: NaN }, message: 'move position is not finite' },
          {
            changed: { ...write, respaced: [{ id: 'move-sibling', position: Infinity }] },
            message: 'move respaced position is not finite',
          },
          {
            changed: {
              ...write,
              respaced: [
                { id: 'move-sibling', position: 1 },
                { id: 'move-sibling', position: 2 },
              ],
            },
            message: 'move repeats a structural identity',
          },
          {
            changed: { ...write, respaced: [{ id: 'move-existing', position: 1 }] },
            message: 'move repeats a structural identity',
          },
        ]) {
          await expectMoveError(source.stores.subtrees.writeMove(changed, seed.stamp), message);
          expect(fixture.readEvidence()).toEqual(before);
        }
      });
    },
  );
  test(
    adapter + ' owned move refuses a candidate cycle before clearing its destination',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write } = await seedMove(fixture);
        await stores.workItems.insert(
          workItemRow({
            id: 'move-descendant',
            workPackageId: seed.workPackageId,
            parentId: 'move-existing',
          }),
          [],
          seed.stamp,
        );
        const before = fixture.readEvidence();
        await expectMoveError(
          source.stores.subtrees.writeMove({ ...write, parentId: 'move-descendant' }, seed.stamp),
          'work items unreachable from any root',
        );
        expect(fixture.readEvidence()).toEqual(before);
      });
    },
  );

  for (const kind of ['ordinary', 'repair'] as const) {
    test(
      adapter + ' Source close revokes a queued move and its live ' + kind + ' loan',
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { source, seed, write } = await seedMove(fixture);
          const before = fixture.readEvidence();
          const retained: { close?: Promise<void>; queued?: Promise<{ cause: unknown } | null> } =
            {};
          const closeWithLoan = async (subtrees: SubtreeStore) => {
            retained.queued = source.stores.subtrees.writeMove(write, seed.stamp).then(
              () => null,
              (cause: unknown) => ({ cause }),
            );
            // SQLite retires the native writer behind this admitted turn. Do not await close here.
            retained.close = source.close();
            await expectMoveError(subtrees.writeMove(write, seed.stamp), 'closed');
            expect(fixture.readEvidence()).toEqual(before);
          };
          const owner = source.uow.run<undefined>(async ({ stores }) => {
            if (kind === 'ordinary') {
              await closeWithLoan(stores.subtrees);
              return { commit: false, value: undefined };
            }
            return {
              commit: false,
              value: undefined,
              afterRollback: ({ stores: repair }) => closeWithLoan(repair.subtrees),
            };
          });
          let queued: { cause: unknown } | null | undefined;
          try {
            // Memory rechecks Source admission before settling its ordinary callback.
            if (adapter === 'memory' && kind === 'ordinary')
              await expectMoveError(owner, 'memory source is closed');
            else await owner;
          } finally {
            queued = await retained.queued;
          }
          if (retained.close === undefined || queued === undefined)
            throw new Error('Source close and queued writer were not both admitted');
          await retained.close;
          expect(queued?.cause).toBeInstanceOf(Error);
          if (!(queued?.cause instanceof Error)) throw Error('The queued move did not refuse');
          expect(queued.cause.message).toContain('closed');
          await expectMoveError(source.stores.subtrees.writeMove(write, seed.stamp), 'closed');
          expect(fixture.readCommittedEvidence()).toEqual(before);
        });
      },
    );
  }

  for (const kind of adapter === 'memory' ? (['ordinary', 'repair'] as const) : []) {
    test(
      adapter + ' cannot return an in-flight move refusal after its ' + kind + ' loan expires',
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { source, stores, seed, write, stepId } = await seedMove(fixture);
          expect(
            await stores.estimates.set(
              { workItemId: write.parentId, stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
              seed.stamp,
            ),
          ).toBe('written');
          const before = fixture.readEvidence();
          const retained: { move?: Promise<{ cause: unknown } | null> } = {};
          const start = (subtrees: SubtreeStore) => {
            retained.move = subtrees.writeMove(write, seed.stamp).then(
              () => null,
              (cause: unknown) => ({ cause }),
            );
          };
          let result: { cause: unknown } | null | undefined;
          try {
            await source.uow.run<undefined>(({ stores: admitted }) => {
              const rollback = { commit: false, value: undefined };
              if (kind === 'ordinary') {
                start(admitted.subtrees);
                return Promise.resolve(rollback);
              }
              return Promise.resolve({
                ...rollback,
                afterRollback: ({ stores: repair }) => {
                  start(repair.subtrees);
                  return Promise.resolve();
                },
              });
            });
          } finally {
            result = await retained.move;
          }
          expect(result?.cause).toBeInstanceOf(Error);
          if (!(result?.cause instanceof Error))
            throw Error('The in-flight move refusal escaped its loan');
          expect(result.cause.message).toContain('closed');
          expect(fixture.readEvidence()).toEqual(before);
        });
      },
    );
  }

  for (const kind of ['ordinary', 'repair'] as const) {
    test(adapter + ' owned move expires with its ' + kind + ' loan', async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed, write } = await seedMove(fixture);
        const retained: { store: SubtreeStore | undefined } = { store: undefined };
        if (kind === 'ordinary')
          await source.uow.run(({ stores }) => {
            retained.store = stores.subtrees;
            return Promise.resolve({ commit: false, value: undefined });
          });
        else
          await source.uow.run<undefined>(() =>
            Promise.resolve({
              commit: false,
              value: undefined,
              afterRollback: ({ stores }) => {
                retained.store = stores.subtrees;
                return Promise.resolve();
              },
            }),
          );
        const expired = retained.store;
        if (expired === undefined) throw Error('actual move loan absent');
        const before = fixture.readEvidence();
        await expectMoveError(expired.writeMove(write, seed.stamp), 'closed');
        expect(fixture.readEvidence()).toEqual(before);
        await source.uow.run(async ({ stores }) => {
          await expectMoveError(expired.writeMove(write, seed.stamp), 'closed');
          expect(await stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
            kind: 'written',
          });
          return { commit: false, value: undefined };
        });
        expect(fixture.readEvidence()).toEqual(before);
      });
    });
  }
  test(adapter + ' owned move remains within its outer rollback', async () => {
    await withinMoveFixture(open, async (fixture) => {
      const { source, seed, write } = await seedMove(fixture),
        before = fixture.readEvidence();
      await source.uow.run(async ({ stores }) => {
        expect(await stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
          kind: 'written',
        });
        expect(await stores.workItems.findById(write.workItemId)).toMatchObject({
          parentId: write.parentId,
        });
        return { commit: false, value: undefined };
      });
      expect(fixture.readEvidence()).toEqual(before);
    });
  });
  for (const kind of ['retained-input', 'latest-facts'] as const) {
    test(adapter + ' owned public move queues with ' + kind, async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed, write, stepId } = await seedMove(fixture);
        const address = { ...write, respaced: [] as { id: string; position: number }[] };
        const pending: {
          value: Promise<Awaited<ReturnType<SubtreeStore['writeMove']>>> | undefined;
        } = { value: undefined };
        await source.uow.run(async ({ stores }) => {
          if (kind === 'latest-facts')
            expect(
              await stores.estimates.set(
                { workItemId: write.parentId, stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
                seed.stamp,
              ),
            ).toBe('written');
          pending.value = source.stores.subtrees.writeMove(address, seed.stamp);
          address.workItemId = 'move-sibling';
          address.parentId = 'absent';
          address.position = 999;
          address.respaced.push({ id: 'move-existing', position: 777 });
          return { commit: kind === 'latest-facts', value: undefined };
        });
        const queued = pending.value;
        if (queued === undefined) throw Error('actual public move did not queue');
        const written = await queued;
        expect(written).toMatchObject({
          kind: kind === 'latest-facts' ? 'step_nodes_in_use' : 'written',
        });
        expect(await source.stores.workItems.findById('move-existing')).toMatchObject(
          kind === 'latest-facts'
            ? { parentId: null, position: 20 }
            : { parentId: 'move-destination', position: 10 },
        );
        expect(await source.stores.workItems.findById('move-sibling')).toMatchObject({
          parentId: null,
          position: 30,
        });
        if (kind === 'latest-facts')
          expect(written).toMatchObject({
            count: 1,
            pairs: [{ id: 'move-destination', stepId, facts: ['estimate'] }],
          });
      });
    });
  }
  test(
    adapter + ' owned move refuses a fact whose Step belongs to a different organization',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write, stepId } = await seedMove(fixture);
        const foreignStep = 'foreign-move-step';
        expect(
          await stores.stepCatalogue.defineAndBindStep(
            seed.foreignOrganizationId,
            {
              id: foreignStep,
              code: foreignStep,
              name: 'Foreign Step',
              position: 10,
              defaultEstimateUnit: 'workdays',
              defaultAllowancePercent: 0,
            },
            {
              bindingId: 'foreign-move-binding',
              scopeKind: 'organization',
              scopeId: seed.foreignOrganizationId,
              workItemTypeId: null,
              position: 10,
            },
            seed.stamp,
          ),
        ).toMatchObject({ ok: true });
        const actual = { workItemId: write.parentId, stepId, days: 3, recordedAt: 100 };
        expect(await stores.actuals.set(actual, seed.stamp)).toBe('written');
        const healthy = fixture.readEvidence();
        const restore = fixture.corruptStepFact({
          kind: 'actual_step',
          workItemId: write.parentId,
          stepId,
          value: foreignStep,
        });
        try {
          const corrupt = fixture.readEvidence();
          expect(corrupt.actuals).toContainEqual({ ...actual, stepId: foreignStep });
          await expectMoveError(
            source.stores.subtrees.writeMove(write, seed.stamp),
            'step usage fact definition/package link is absent or foreign',
          );
          expect(fixture.readEvidence()).toEqual(corrupt);
        } finally {
          restore();
        }
        expect(fixture.readEvidence()).toEqual(healthy);
        expect(await source.stores.subtrees.writeMove(write, seed.stamp)).toMatchObject({
          kind: 'step_nodes_in_use',
          count: 1,
          pairs: [{ id: write.parentId, stepId, facts: ['actual'] }],
        });
        expect(fixture.readEvidence()).toEqual(healthy);
      });
    },
  );

  test(
    adapter + ' owned move cannot interpret a claim whose holder has no organization mapping',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, stores, seed, write, stepId } = await seedMove(fixture);
        const personId = 'move-unmapped-claimant';
        // The raw fixture writer stores the holder beside a missing directory ownership row.
        expect(
          await stores.directory.addPerson(
            { id: personId, name: 'Unmapped fixture claimant' },
            [],
            seed.stamp,
          ),
        ).toMatchObject({ ok: true });
        const claim = {
          id: 'move-unmapped-claim',
          workItemId: write.parentId,
          stepId,
          personId,
          runId: null,
          parentClaimId: null,
          accountId: seed.stamp.by,
        };
        expect(await stores.claims.add([claim], [], seed.stamp, [])).toBe('written');
        const corrupt = fixture.readEvidence();
        await expectMoveError(
          source.stores.subtrees.writeMove(write, seed.stamp),
          'step usage claim holder/account is absent or foreign',
        );
        expect(fixture.readEvidence()).toEqual(corrupt);
      });
    },
  );

  for (const first of ['binding', 'estimate'] as const) {
    test(
      adapter + ' queues independent Step writers and move with ' + first + ' first',
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { source, stores, seed, write, stepId } = await seedMove(fixture);
          const author = { ...seed.stamp, by: 'competing-estimator' };
          expect(
            await stores.users.create(
              { id: author.by, username: author.by, passwordHash: 'fixture', createdAt: author.at },
              seed.stamp,
            ),
          ).toMatchObject({ id: author.by });
          const estimate = {
            workItemId: write.parentId,
            stepId,
            optimistic: 1,
            realistic: 2,
            pessimistic: 3,
          };
          const removeBinding = () =>
            stores.stepCatalogue.unbindStep(
              seed.organizationId,
              'owned-move-binding',
              { dryRun: false },
              seed.stamp,
            );
          const setEstimate = () => stores.estimates.set(estimate, author);
          const before = fixture.readEvidence();
          const catalogueBefore = await stores.stepCatalogue.readCatalogue(seed.organizationId);
          expect(catalogueBefore?.bindings).toMatchObject([{ bindingId: 'owned-move-binding' }]);
          const submit = () => {
            const calls =
              first === 'binding'
                ? ([removeBinding(), setEstimate()] as const)
                : ([setEstimate(), removeBinding()] as const);
            return Promise.allSettled([
              calls[0],
              calls[1],
              stores.subtrees.writeMove(write, seed.stamp),
            ]);
          };
          let queued: ReturnType<typeof submit> | undefined;
          let settled: Awaited<ReturnType<typeof submit>> | undefined;
          try {
            await source.uow.run(() => {
              queued = submit();
              expect(fixture.readEvidence()).toEqual(before);
              return Promise.resolve({ commit: false, value: undefined });
            });
          } finally {
            settled = await queued;
          }
          if (settled === undefined) throw Error('Independent writers were not queued');
          const [opening, closing, moved] = settled;
          const catalogueAfter = await stores.stepCatalogue.readCatalogue(seed.organizationId);
          if (first === 'binding') {
            expect(opening).toMatchObject({ status: 'fulfilled', value: { kind: 'unbound' } });
            expect(closing).toEqual({ status: 'fulfilled', value: 'step_not_resolved' });
            expect(moved).toMatchObject({ status: 'fulfilled', value: { kind: 'written' } });
            expect(catalogueAfter?.bindings).toEqual([]);
            expect(await stores.estimates.listByWorkPackage(seed.workPackageId)).toEqual([]);
            expect(await stores.workItems.findById(write.workItemId)).toMatchObject({
              parentId: write.parentId,
            });
          } else {
            const refusal = {
              kind: 'step_nodes_in_use',
              count: 1,
              pairs: [
                {
                  id: write.parentId,
                  name: 'Destination',
                  stepId,
                  workPackageId: seed.workPackageId,
                  facts: ['estimate'],
                },
              ],
            } as const;
            expect(opening).toEqual({ status: 'fulfilled', value: 'written' });
            expect(closing).toEqual({ status: 'fulfilled', value: refusal });
            expect(moved).toEqual({ status: 'fulfilled', value: refusal });
            expect(catalogueAfter).toEqual(catalogueBefore);
            expect(await stores.estimates.listByWorkPackage(seed.workPackageId)).toEqual([
              estimate,
            ]);
            expect(await stores.workItems.findById(write.workItemId)).toMatchObject({
              parentId: null,
              position: 20,
            });
          }
        });
      },
    );
  }

  test(adapter + ' owned move rejects a candidate that strands a descendant endpoint', async () => {
    await withinMoveFixture(open, async (fixture) => {
      const { source, stores, seed, write, stepId } = await seedMove(fixture);
      await stores.workItems.insert(
        workItemRow({ id: 'move-old-parent', workPackageId: seed.workPackageId, position: 40 }),
        [],
        seed.stamp,
      );
      expect(
        await stores.subtrees.writeMove({ ...write, parentId: 'move-old-parent' }, seed.stamp),
      ).toMatchObject({ kind: 'written' });
      await stores.typedDependencies.add(
        {
          id: 'move-descendant-edge',
          workPackageId: seed.workPackageId,
          predecessor: {
            workPackageId: seed.workPackageId,
            workItemId: 'move-old-parent',
            scope: 'descendant-step',
            stepId,
          },
          successor: {
            workPackageId: seed.workPackageId,
            workItemId: 'move-sibling',
            scope: 'whole',
          },
          type: 'FS',
        },
        seed.stamp,
      );
      expect(await stores.typedDependencies.listByWorkPackage(seed.workPackageId)).toHaveLength(1);
      const before = fixture.readEvidence();
      await expectMoveError(
        source.stores.subtrees.writeMove(write, seed.stamp),
        'descendant step names a leaf',
      );
      expect(fixture.readEvidence()).toEqual(before);
    });
  });
}

/** Real application graph and real Source stores, under the explicit legacy edit policy; no mounted organization permission certificate is claimed. */
export function registerMoveServiceCases(adapter: string, open: OpenMoveFixture): void {
  for (const kind of ['estimate', 'actual', 'progress', 'measure', 'blockage'] as const) {
    test(
      adapter +
        ' move service refuses protected ' +
        kind +
        ' before clears, journal or announcement',
      async () => {
        await withinMoveFixture(open, async (fixture) => {
          const { source, stores, seed, stepId } = await seedMove(fixture);
          const address = { workItemId: 'move-destination', stepId };
          switch (kind) {
            case 'estimate':
              expect(
                await stores.estimates.set(
                  { ...address, optimistic: 1, realistic: 2, pessimistic: 3 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'actual':
              expect(
                await stores.actuals.set({ ...address, days: 2, recordedAt: 100 }, seed.stamp),
              ).toBe('written');
              break;
            case 'progress':
              expect(
                await stores.progress.set(
                  { ...address, state: 'in_progress', statedAt: 100 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'measure':
              expect(
                await stores.measures.set(
                  { ...address, metric: 'token_actual', value: 3, recordedAt: 100 },
                  seed.stamp,
                ),
              ).toBe('written');
              break;
            case 'blockage':
              expect(await stores.blockages.set({ ...address, blockedAt: 100 }, seed.stamp)).toBe(
                'written',
              );
              break;
          }
          const broadcast = recordingBroadcaster();
          const services = servicesOver(source.stores, {
            admission: LEGACY_EDIT_ADMISSION,
            dependencyContext: createLocalDependencyContext(source.stores),
            clock: testClock,
            broadcast,
            scheduler: fastScheduler,
          });
          const before = fixture.readEvidence();
          expect(
            await services.workItems.move(
              'move-existing',
              seed.stamp.by,
              { parentId: 'move-destination', afterId: null },
              { kind: 'legacy' },
            ),
          ).toEqual({
            ok: false,
            reason: 'step_nodes_in_use',
            count: 1,
            pairs: [
              {
                id: 'move-destination',
                name: 'Destination',
                workPackageId: seed.workPackageId,
                stepId,
                facts: [kind],
              },
            ],
          });
          expect(fixture.readEvidence()).toEqual(before);
          expect(broadcast.published).toEqual([]);
        });
      },
    );
  }
  test(
    adapter +
      ' move service preserves an actual late admitted progress fact without clears or publication',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed, stepId } = await seedMove(fixture);
        const original = source.stores.subtrees;
        let admitted = false;
        const capture: { before: ReturnType<StepCatalogueFixture['readEvidence']> | undefined } = {
          before: undefined,
        };
        const stores = {
          ...source.stores,
          subtrees: {
            ...original,
            async writeMove(
              write: Parameters<SubtreeStore['writeMove']>[0],
              stamp: Parameters<SubtreeStore['writeMove']>[1],
            ) {
              expect(
                await source.stores.progress.set(
                  { workItemId: 'move-destination', stepId, state: 'in_progress', statedAt: 101 },
                  seed.stamp,
                ),
              ).toBe('written');
              admitted = true;
              capture.before = fixture.readEvidence();
              return await original.writeMove(write, stamp);
            },
          },
        };
        const broadcast = recordingBroadcaster();
        const services = servicesOver(stores, {
          admission: LEGACY_EDIT_ADMISSION,
          dependencyContext: createLocalDependencyContext(stores),
          clock: testClock,
          broadcast,
          scheduler: fastScheduler,
        });
        expect(
          await services.workItems.move(
            'move-existing',
            seed.stamp.by,
            { parentId: 'move-destination', afterId: null },
            { kind: 'legacy' },
          ),
        ).toEqual({
          ok: false,
          reason: 'step_nodes_in_use',
          count: 1,
          pairs: [
            {
              id: 'move-destination',
              name: 'Destination',
              workPackageId: seed.workPackageId,
              stepId,
              facts: ['progress'],
            },
          ],
        });
        expect(admitted).toBe(true);
        if (capture.before === undefined) throw Error('actual late writer was not reached');
        expect(fixture.readEvidence()).toEqual(capture.before);
        expect(broadcast.published).toEqual([]);
      });
    },
  );
  test(
    adapter + ' move service journals an atomic move with exact nonpoint undo and redo',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed } = await seedMove(fixture),
          broadcast = recordingBroadcaster();
        const services = servicesOver(source.stores, {
          admission: LEGACY_EDIT_ADMISSION,
          dependencyContext: createLocalDependencyContext(source.stores),
          clock: testClock,
          broadcast,
          scheduler: fastScheduler,
        });
        expect(
          await services.workItems.move(
            'move-existing',
            seed.stamp.by,
            { parentId: 'move-destination', afterId: null },
            { kind: 'legacy' },
          ),
        ).toEqual({ ok: true, value: null });
        expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
          readiness: null,
          hold: null,
        });
        expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([]);
        const entries = await source.stores.journal.entriesFor({
          workPackageId: seed.workPackageId,
          userId: seed.stamp.by,
          personId: null,
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.payload).toMatchObject({
          forward: {
            do: 'batch',
            steps: [
              {
                do: 'move',
                workItemId: 'move-existing',
                parentId: 'move-destination',
                afterId: null,
              },
            ],
          },
        });
        expect(await services.workItems.undo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: true,
        });
        expect(await source.stores.workItems.findById('move-existing')).toMatchObject({
          parentId: null,
          position: 20,
        });
        expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
          readiness: 'ready',
          hold: 'on_hold',
        });
        expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([
          { workItemId: 'move-destination', resourceId: 'move-resource', units: 2 },
        ]);
        expect(await services.workItems.redo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: true,
        });
        expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
          readiness: null,
          hold: null,
        });
        expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([]);
      });
    },
  );
  test(
    adapter +
      ' atomic move replay watches the destination after undo even without a nonpoint inverse',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed } = await seedMove(fixture);
        expect(
          await source.stores.workItems.patch(
            'move-destination',
            { readiness: null, hold: null },
            seed.stamp,
          ),
        ).toMatchObject({ ok: true });
        expect(
          await source.stores.demands.set('move-destination', 'move-resource', null, seed.stamp),
        ).toBe('written');
        const broadcast = recordingBroadcaster();
        const services = servicesOver(source.stores, {
          admission: LEGACY_EDIT_ADMISSION,
          dependencyContext: createLocalDependencyContext(source.stores),
          clock: testClock,
          broadcast,
          scheduler: fastScheduler,
        });
        expect(
          await services.workItems.move(
            'move-existing',
            seed.stamp.by,
            { parentId: 'move-destination', afterId: null },
            { kind: 'legacy' },
          ),
        ).toEqual({ ok: true, value: null });
        expect(await services.workItems.undo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: true,
        });
        expect(
          await source.stores.subtrees.writeMove(
            {
              workPackageId: seed.workPackageId,
              workItemId: 'move-sibling',
              parentId: 'move-destination',
              position: 30,
              respaced: [],
            },
            seed.stamp,
          ),
        ).toMatchObject({ kind: 'written' });
        const before = await source.stores.workItems.listByWorkPackage(seed.workPackageId),
          published = broadcast.published.length;
        expect(await services.workItems.redo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: false,
          reason: 'stale_undo',
        });
        expect(await source.stores.workItems.listByWorkPackage(seed.workPackageId)).toEqual(before);
        expect(broadcast.published).toHaveLength(published);
      });
    },
  );
  test(
    adapter + ' atomic move replay retains the journal and precise pairs for a late protected fact',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed, stepId } = await seedMove(fixture),
          original = source.stores.subtrees;
        let calls = 0;
        const capture: { before: ReturnType<StepCatalogueFixture['readEvidence']> | undefined } = {
          before: undefined,
        };
        const stores = {
          ...source.stores,
          subtrees: {
            ...original,
            async writeMove(
              write: Parameters<SubtreeStore['writeMove']>[0],
              stamp: Parameters<SubtreeStore['writeMove']>[1],
            ) {
              calls++;
              if (calls === 3) {
                expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
                  readiness: 'ready',
                  hold: 'on_hold',
                });
                expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([
                  { workItemId: 'move-destination', resourceId: 'move-resource', units: 2 },
                ]);
                expect(
                  await source.stores.progress.set(
                    { workItemId: 'move-destination', stepId, state: 'in_progress', statedAt: 101 },
                    seed.stamp,
                  ),
                ).toBe('written');
                capture.before = fixture.readEvidence();
              }
              return await original.writeMove(write, stamp);
            },
          },
        };
        const broadcast = recordingBroadcaster();
        const services = servicesOver(stores, {
          admission: LEGACY_EDIT_ADMISSION,
          dependencyContext: createLocalDependencyContext(stores),
          clock: testClock,
          broadcast,
          scheduler: fastScheduler,
        });
        expect(
          await services.workItems.move(
            'move-existing',
            seed.stamp.by,
            { parentId: 'move-destination', afterId: null },
            { kind: 'legacy' },
          ),
        ).toEqual({ ok: true, value: null });
        expect(await services.workItems.undo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: true,
        });
        const published = broadcast.published.length;
        expect(await services.workItems.redo(seed.workPackageId, seed.stamp.by)).toEqual({
          ok: false,
          reason: 'step_nodes_in_use',
          detail: null,
          count: 1,
          pairs: [
            {
              id: 'move-destination',
              name: 'Destination',
              workPackageId: seed.workPackageId,
              stepId,
              facts: ['progress'],
            },
          ],
        });
        expect(calls).toBe(3);
        if (capture.before === undefined) throw Error('actual replay writer was not reached');
        expect(fixture.readEvidence()).toEqual(capture.before);
        expect(broadcast.published).toHaveLength(published);
      });
    },
  );
  test(
    adapter +
      ' move service restores the actual writer nonpoint before-image after concurrent admission',
    async () => {
      await withinMoveFixture(open, async (fixture) => {
        const { source, seed } = await seedMove(fixture),
          original = source.stores.subtrees;
        let admitted = false;
        const stores = {
          ...source.stores,
          subtrees: {
            ...original,
            async writeMove(
              write: Parameters<SubtreeStore['writeMove']>[0],
              stamp: Parameters<SubtreeStore['writeMove']>[1],
            ) {
              if (!admitted) {
                admitted = true;
                expect(
                  await source.stores.workItems.patch(
                    'move-destination',
                    { readiness: 'draft', hold: 'on_hold' },
                    seed.stamp,
                  ),
                ).toMatchObject({ ok: true });
                expect(
                  await source.stores.demands.set(
                    'move-destination',
                    'move-resource',
                    5,
                    seed.stamp,
                  ),
                ).toBe('written');
              }
              return await original.writeMove(write, stamp);
            },
          },
        };
        const broadcast = recordingBroadcaster();
        const services = servicesOver(stores, {
          admission: LEGACY_EDIT_ADMISSION,
          dependencyContext: createLocalDependencyContext(stores),
          clock: testClock,
          broadcast,
          scheduler: fastScheduler,
        });
        expect(
          await services.workItems.move(
            'move-existing',
            seed.stamp.by,
            { parentId: 'move-destination', afterId: null },
            { kind: 'legacy' },
          ),
        ).toEqual({ ok: true, value: null });
        expect(await services.workItems.undo(seed.workPackageId, seed.stamp.by)).toMatchObject({
          ok: true,
        });
        expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
          readiness: 'draft',
          hold: 'on_hold',
        });
        expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([
          { workItemId: 'move-destination', resourceId: 'move-resource', units: 5 },
        ]);
      });
    },
  );
}
