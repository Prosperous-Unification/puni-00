import { patchSpaceSettings, readSpaceSettings } from '@wbs/contracts';

import type { OrganizationAccess } from '../ports/organization-access';
import type { SpaceSettingsPurpose } from '../service/space-settings';
import { checkMarkerEdit, markerBodyRefusal } from './calendar-marker.routes';
import { bind, type HttpReply } from './endpoint';
import { organizationRefusal } from './organization-refusal';
import {
  ancestorSettingsWrites,
  classifySettingsRequest,
  replySettingsRead,
  replySettingsWrite,
  resolveSettingsCaller,
} from './scoped-settings';

/** Requests use the addressed Space and the caller's current Organization authority. */
export function spaceSettingsRoutes(
  settings: SpaceSettingsPurpose,
  organizations: OrganizationAccess,
) {
  return [
    bind(readSpaceSettings, async ({ principal, params }) => {
      const caller = await resolveSettingsCaller(organizations, principal);
      if (!caller.ok) return organizationRefusal(caller);
      return replySettingsRead(await settings.apply(caller.caller, params.id));
    }),
    bind(
      patchSpaceSettings,
      async ({ principal, params, body }): Promise<HttpReply<typeof patchSpaceSettings>> => {
        const caller = await resolveSettingsCaller(organizations, principal);
        if (!caller.ok) return organizationRefusal(caller);
        const markers = checkMarkerEdit(body.calendarMarkers);
        if (markers != null && 'reason' in markers) return markerBodyRefusal(markers);
        const edited = await settings.apply(caller.caller, params.id, {
          nearest: ancestorSettingsWrites(body),
          ...(markers === undefined ? {} : { calendarMarkers: markers }),
        });
        return replySettingsWrite(edited);
      },
      { classifyRequestFailure: classifySettingsRequest },
    ),
  ];
}
