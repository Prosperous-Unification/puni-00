import type { CommittedFanoutDelivery } from '@wbs/core/ports/committed-fanout';
import type { UnitOfWork } from '@wbs/core/ports/unit-of-work';
import { reserveSolverSlot } from '@wbs/store-sqlite/optimization-admission';
import type { SqliteSource } from '@wbs/store-sqlite/source';

import type { OptimizationRepository } from '../module/optimization/contract';
import { connectedReservationIsTerminal, reservationOf } from '../repository/optimization';
import {
  recordReservationFanout,
  requireReservationCapture,
} from './optimization-reservation-fanout';

/** Owns initial admission's global reclaim, victim comparison and event rows in one writer turn. */
export function createInitialReservationOwner(
  db: SqliteSource['db'],
  uow: UnitOfWork,
  delivery: CommittedFanoutDelivery,
): OptimizationRepository['reserveSlot'] {
  return (request) =>
    uow.run(async (scope) => {
      const capture = scope.fanoutCapture;
      requireReservationCapture(capture, 'initial');

      if (connectedReservationIsTerminal(db, request))
        return { commit: true, value: { decision: { kind: 'closed' as const }, envelopes: [] } };

      const { decision: admission, envelopes } = await recordReservationFanout(
        db,
        scope.stores.eventLog,
        capture,
        () => delivery.now(),
        (onFinished) => reserveSolverSlot(db, request, onFinished),
      );
      return {
        // Proof: returning commit:false left A's expired slot intact and
        // discarded the new reservation and event rows together.
        commit: true,
        // Proof: dropping envelopes only for a closed admission preserved B's
        // event row but lost its installed gateway delivery.
        value: { decision: reservationOf(admission, request.budgetMs), envelopes },
      };
    });
}
