import type { CommittedFanoutDelivery } from '@wbs/core/ports/committed-fanout';
import type { UnitOfWork } from '@wbs/core/ports/unit-of-work';
import type { SqliteSource } from '@wbs/store-sqlite/source';

import type { OptimizationRepository } from '../module/optimization/contract';
import { authorizeRetryIn, retryMutationIn, retryPreflightIn } from '../repository/optimization';
import {
  recordReservationFanout,
  requireReservationCapture,
} from './optimization-reservation-fanout';

/** Owns eligible Retry, global reclaim, accepted audit and fan-out in one source writer turn. */
export function createRetryReservationOwner(
  db: SqliteSource['db'],
  uow: UnitOfWork,
  delivery: CommittedFanoutDelivery,
): OptimizationRepository['admitRetry'] {
  return (incoming) => {
    const ask = {
      ...incoming,
      key: structuredClone(incoming.key),
      ...(incoming.scoped === undefined ? {} : { scoped: structuredClone(incoming.scoped) }),
    };
    return uow.run(async (scope) => {
      // Proof: moving capture ahead of this preflight made a foreign mounted
      // Retry invoke capture once despite its typed not_found refusal.
      const authority = await authorizeRetryIn(db, ask);
      const preflight = db.transaction((tx) => retryPreflightIn(tx, ask, authority));
      if (preflight.kind === 'refused')
        return { commit: true, value: { decision: preflight.decision, envelopes: [] } };

      const capture = scope.fanoutCapture;
      requireReservationCapture(capture, 'Retry');
      const value = await recordReservationFanout(
        db,
        scope.stores.eventLog,
        capture,
        () => delivery.now(),
        (onFinished) => db.transaction((tx) => retryMutationIn(tx, ask, preflight, onFinished)),
      );
      // Proof: dropping envelopes for closed Retry still committed B's event
      // but lost its installed gateway delivery after A was reclaimed.
      return { commit: true, value };
    });
  };
}
