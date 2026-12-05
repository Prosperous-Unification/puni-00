import type { Clock } from '../ports/clock';
import type { CommandAccess, CommandCaller } from '../ports/command-access';
import type { CommittedFanoutDelivery, CommittedWorkPackageEvent } from '../ports/committed-fanout';
import type { RefusedOrganizationAccess } from '../ports/organization-access';
import { retainSettingStamp, type SettingWrite, type SettingWritten } from '../ports/setting-store';
import type { UnitOfWork } from '../ports/unit-of-work';
import { subscriptionFor } from '../ports/work-package-event';
import { type Authorization, authorizePackageAt } from './authorize';
import { recordCommittedFanout } from './committed-fanout';
import {
  captureResolvedSettings,
  type ResolvedSettings,
  type ScopedMarkerEdit,
  stampMarkerEdit,
} from './resolved-settings';

type Caller = Extract<CommandCaller, { readonly kind: 'human' }>;

export interface WorkPackageSettingsEdit {
  readonly nearest: readonly SettingWrite[];
  readonly calendarMarkers?: ScopedMarkerEdit;
}

export type WorkPackageSettingsReadOutcome =
  | { readonly ok: true; readonly settings: ResolvedSettings }
  | RefusedOrganizationAccess
  | Extract<Authorization, { readonly ok: false }>;

export type WorkPackageSettingsOutcome =
  | WorkPackageSettingsReadOutcome
  | Extract<SettingWritten, { readonly reason: 'invalid_value' }>
  | (Extract<SettingWritten, { readonly reason: 'not_overridable_here' }> & {
      readonly level: 'work_package';
    })
  | { readonly ok: false; readonly reason: 'insufficient_scope' | 'taken' };

export interface WorkPackageSettingsOptions {
  readonly uow: UnitOfWork;
  readonly commandAccess: CommandAccess;
  readonly clock: Clock;
  readonly delivery: CommittedFanoutDelivery;
}

/** Uses the current Work Package owner for provenance and commits selected edits together. */
export class WorkPackageSettingsPurpose {
  constructor(private readonly options: WorkPackageSettingsOptions) {}

  apply(caller: Caller, workPackageId: string): Promise<WorkPackageSettingsReadOutcome>;
  apply(
    caller: Caller,
    workPackageId: string,
    edit: WorkPackageSettingsEdit,
  ): Promise<WorkPackageSettingsOutcome>;
  async apply(
    caller: Caller,
    workPackageId: string,
    edit?: WorkPackageSettingsEdit,
  ): Promise<WorkPackageSettingsOutcome> {
    caller = structuredClone(caller);
    edit = structuredClone(edit);
    if (edit !== undefined && !caller.principal.scopes.includes('write'))
      return { ok: false, reason: 'insufficient_scope' };
    const events: CommittedWorkPackageEvent[] = [];
    const outcome = await this.options.uow.run<WorkPackageSettingsOutcome>(
      async ({ stores, fanoutCapture }) => {
        const resolved = await this.options.commandAccess.resolve(caller);
        if (!resolved.ok) return { commit: false, value: resolved };
        if (resolved.access.kind === 'legacy')
          return { commit: false, value: { ok: false, refusal: 'no_active_organization' } };
        const target = await stores.settings.readTarget(
          { level: 'work_package', id: workPackageId },
          resolved.access.scope.organizationId,
        );
        if (target === null) return { commit: false, value: { ok: false, reason: 'not_found' } };
        const visible = await authorizePackageAt(
          stores.accessDecisions,
          resolved.access,
          target,
          caller.principal.id,
          'package.read',
        );
        if (!visible.ok) return { commit: false, value: visible };
        if (edit === undefined) {
          const settings = await captureResolvedSettings(stores.settings, target);
          return { commit: false, value: { ok: true, settings } };
        }
        const permitted = await authorizePackageAt(
          stores.accessDecisions,
          resolved.access,
          target,
          caller.principal.id,
          'package.manage_settings',
        );
        if (!permitted.ok) return { commit: false, value: permitted };
        const stamp = retainSettingStamp(
          this.options.clock.stampFor(caller.principal.id),
          caller.principal.id,
        );
        const affectsSchedule = edit.nearest.some(
          ({ key }) => key === 'timezone' || key === 'pertWeights',
        );
        if (affectsSchedule && fanoutCapture === undefined && stores.livePlans !== undefined)
          throw new Error('Work Package settings fan-out capture is missing');
        const organizationId = target.chain.organizationId;
        // Proof: skipping capture left the downstream shared-booking package
        // without its replayable refresh after a mounted PERT settings change.
        const before = affectsSchedule ? await fanoutCapture?.capture(organizationId) : undefined;
        for (const change of edit.nearest) {
          const written = await stores.settings.write(target, change, stamp);
          if (!written.ok)
            return {
              commit: false,
              value:
                written.reason === 'not_overridable_here'
                  ? { ...written, level: target.chain.level }
                  : written,
            };
        }
        if (edit.calendarMarkers !== undefined) {
          const written = await stores.calendarMarkers.editScope(
            { level: 'work_package', id: target.chain.workPackageId },
            stampMarkerEdit(edit.calendarMarkers, this.options.clock, stamp),
          );
          if (!written.ok) return { commit: false, value: written };
        }
        const settings = await captureResolvedSettings(stores.settings, target);
        for (const { workPackageId, event } of await stores.settings.touchPackages(target, stamp)) {
          // Proof: moving the append outside this turn let a rejected SQLite
          // event leave committed settings and a bumped package revision.
          const recorded = await stores.eventLog.recordEvent(
            subscriptionFor(workPackageId),
            event,
            this.options.delivery.now(),
          );
          events.push({ workPackageId, event, recorded });
        }
        if (
          fanoutCapture !== undefined &&
          before !== undefined &&
          (before.observation.mode === 'shared' || before.dependency !== null)
        ) {
          const after = await fanoutCapture.capture(organizationId);
          events.push(
            ...(await recordCommittedFanout(stores.eventLog, before, after, () =>
              this.options.delivery.now(),
            )),
          );
        }
        return { commit: true, value: { ok: true, settings } };
      },
    );
    if (events.length > 0) await this.options.delivery.deliverCommitted(events);
    return outcome;
  }
}
