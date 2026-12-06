import {
  type PertWeights,
  type ResolvedSetting,
  type ResolvedSettingMarker,
  resolveSetting,
} from '@wbs/domain';

import type { CalendarMarker, CalendarMarkerEdit } from '../ports/calendar-marker-store';
import type { Clock } from '../ports/clock';
import type { SettingStore, SettingTarget } from '../ports/setting-store';
import type { WriteStamp } from '../ports/write-stamp';

/** Detached catalogue values with provenance from the same admitted target. */
export interface ResolvedSettings {
  readonly timezone: ResolvedSetting<string>;
  readonly pertWeights: ResolvedSetting<PertWeights>;
  readonly allowedWorkItemTypes: ResolvedSetting<string[]>;
  readonly budgetFactor: ResolvedSetting<number>;
  readonly calendarMarkers: readonly ResolvedSettingMarker[];
}

export async function captureResolvedSettings(
  store: SettingStore,
  target: SettingTarget,
): Promise<ResolvedSettings> {
  const snapshot = await store.capture(target);
  return {
    timezone: resolveSetting(target.chain, 'timezone', snapshot),
    pertWeights: resolveSetting(target.chain, 'pertWeights', snapshot),
    allowedWorkItemTypes: resolveSetting(target.chain, 'allowedWorkItemTypes', snapshot),
    budgetFactor: resolveSetting(target.chain, 'budgetFactor', snapshot),
    calendarMarkers: resolveSetting(target.chain, 'calendarMarkers', snapshot),
  };
}

export type ScopedMarkerEdit = {
  readonly add: readonly {
    readonly markerId?: string;
    readonly date: CalendarMarker['date'];
    readonly name: string;
    readonly color?: string | null;
  }[];
  readonly remove: readonly string[];
} | null;

/** Stamps validated point edits only after the scope has been admitted. */
export function stampMarkerEdit(
  edit: ScopedMarkerEdit,
  clock: Pick<Clock, 'newId'>,
  stamp: WriteStamp,
): CalendarMarkerEdit {
  if (edit === null) return null;
  return {
    add: edit.add.map(({ markerId, date, name, color }) => ({
      id: markerId ?? clock.newId(),
      date,
      name,
      color: color ?? null,
      createdAt: stamp.at,
    })),
    remove: edit.remove,
  };
}
