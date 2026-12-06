import { settingCatalogue, type SettingLevel, settingScopes } from '@wbs/domain';

import type { Clock } from '../ports/clock';
import type { CommittedFanoutDelivery, CommittedWorkPackageEvent } from '../ports/committed-fanout';
import {
  retainSettingStamp,
  type SettingTarget,
  type SettingWrite,
  type SettingWritten,
} from '../ports/setting-store';
import type { Decision, Scope } from '../ports/unit-of-work';
import { subscriptionFor } from '../ports/work-package-event';
import { recordCommittedFanout } from './committed-fanout';
import {
  captureResolvedSettings,
  type ResolvedSettings,
  type ScopedMarkerEdit,
  stampMarkerEdit,
} from './resolved-settings';

export interface ScopedSettingsEdit {
  readonly nearest: readonly SettingWrite[];
  readonly calendarMarkers?: ScopedMarkerEdit;
}

export interface AncestorSettingsEdit {
  readonly nearest: readonly Exclude<SettingWrite, { readonly key: 'allowedWorkItemTypes' }>[];
  readonly calendarMarkers?: ScopedMarkerEdit;
}

export type ScopedSettingsRefusal<L extends SettingLevel> =
  | Extract<SettingWritten, { readonly reason: 'invalid_value' }>
  | (Extract<SettingWritten, { readonly reason: 'not_overridable_here' }> & {
      readonly level: L;
    })
  | { readonly ok: false; readonly reason: 'not_found' }
  | { readonly ok: false; readonly reason: 'taken' };

/** Applies an admitted catalogue edit and records all refreshes in its writer. */
export async function writeScopedSettings<T extends SettingTarget>(
  { stores, fanoutCapture }: Scope,
  target: T,
  edit: ScopedSettingsEdit,
  actorId: string,
  { clock, delivery }: { readonly clock: Clock; readonly delivery: CommittedFanoutDelivery },
  events: CommittedWorkPackageEvent[],
): Promise<
  Decision<
    { readonly ok: true; readonly settings: ResolvedSettings } | ScopedSettingsRefusal<T['kind']>
  >
> {
  const stamp = retainSettingStamp(clock.stampFor(actorId), actorId);
  // Proof: allowing an unsupported Organization PERT edit into capture let
  // the capture fault replace the catalogue's typed 409.
  const affectsSchedule =
    edit.nearest.every(({ key }) => {
      const entry = settingCatalogue[key];
      return entry.definedAt === target.kind || entry.overridableAt.has(target.kind);
    }) && edit.nearest.some(({ key }) => key === 'timezone' || key === 'pertWeights');
  if (affectsSchedule && fanoutCapture === undefined && stores.livePlans !== undefined)
    throw new Error('settings fan-out capture is missing');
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
          written.reason === 'not_overridable_here' ? { ...written, level: target.kind } : written,
      };
  }
  if (edit.calendarMarkers !== undefined) {
    const [own] = settingScopes(target.chain);
    const written = await stores.calendarMarkers.editScope(
      own,
      stampMarkerEdit(edit.calendarMarkers, clock, stamp),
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
      delivery.now(),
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
      ...(await recordCommittedFanout(stores.eventLog, before, after, () => delivery.now())),
    );
  }
  return { commit: true, value: { ok: true, settings } };
}
