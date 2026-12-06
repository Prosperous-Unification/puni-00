import type {
  OptimizedScheduleAdapter,
  OptimizedScheduleAsk,
  OptimizedScheduleRead,
} from '@wbs/core';
import { projectScheduleStepIdentity, type Schedule } from '@wbs/domain';

import type { Drizzle } from './db';
import { readGeneration } from './optimization-generation';
import {
  optimizationVariantState,
  type OptimizedCacheKey,
  type OptimizedPair,
  optimizedVariantIsLive,
  readOptimizedPair,
} from './optimized-schedule-cache';
import { scheduleInputHash } from './schedule-input-hash';
import type { SolverObjectiveName } from './schema';
import { readStepIdentityIn } from './step-identity';

export interface CapturedOptimizationReaderOptions {
  readonly contractVersion: string;
  readonly budgetMs: number;
  readonly now: () => number;
}

/**
 * Builds the read-only optimized view for a detached captured input.
 *
 * The lookup reads the exact hash/version/budget key and current liveness. It
 * never allocates a generation, reserves capacity, queues work or starts a
 * solver, so a save cannot change runtime scheduling state. Successful schedules
 * use the Step identity evidence from the same snapshot as the cache entry.
 * @throws if the selected historical identity evidence cannot be projected.
 */
export function capturedOptimizationReaderOf(
  db: Drizzle,
  options: CapturedOptimizationReaderOptions,
): OptimizedScheduleAdapter['readCaptured'] {
  // Proof: without this transaction, a rival alias deletion replaced the selected schedule’s Step identity.
  return (ask) => db.transaction((snapshot) => readCapturedOptimization(snapshot, options, ask));
}

function readCapturedOptimization(
  db: Drizzle,
  options: CapturedOptimizationReaderOptions,
  ask: OptimizedScheduleAsk,
): OptimizedScheduleRead {
  const key: OptimizedCacheKey = {
    workPackageId: ask.workPackageId,
    inputHash: scheduleInputHash(ask.input),
    contractVersion: options.contractVersion,
    budgetMs: options.budgetMs,
  };
  const generation =
    readGeneration(db, ask.workPackageId, options.contractVersion)?.generation ?? null;
  const pair = readOptimizedPair(db, key);
  const schedules = { pri: scheduleOf(pair, 'pri'), time: scheduleOf(pair, 'time') };
  // Proof: skipping projection returned a retired Step in both genuine optimizer archives.
  if (schedules.pri !== null || schedules.time !== null) {
    const identity = readStepIdentityIn(db, ask.workPackageId);
    if (schedules.pri !== null)
      schedules.pri = projectScheduleStepIdentity(schedules.pri, identity);
    if (schedules.time !== null)
      schedules.time = projectScheduleStepIdentity(schedules.time, identity);
  }
  const now = options.now();
  const live = (objective: SolverObjectiveName): boolean =>
    generation !== null && optimizedVariantIsLive(db, key, generation, objective, now);

  return {
    ...key,
    generation,
    variants: {
      pri: optimizationVariantState(pair.pri, live('pri')),
      time: optimizationVariantState(pair.time, live('time')),
    },
    schedules,
  };
}

function scheduleOf(pair: OptimizedPair, objective: SolverObjectiveName): Schedule | null {
  const outcome = pair[objective];
  return outcome.kind === 'ok' ? outcome.result.schedule : null;
}
