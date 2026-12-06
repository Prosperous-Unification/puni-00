import type { AuthenticatedUser } from '@wbs/contracts';
import type { SettingLevel } from '@wbs/domain';
import type { PertWeights } from '@wbs/domain';

import type { OrganizationAccess, RefusedOrganizationAccess } from '../ports/organization-access';
import type { Authorization } from '../service/authorize';
import type { ResolvedSettings } from '../service/resolved-settings';
import type { AncestorSettingsEdit, ScopedSettingsRefusal } from '../service/write-scoped-settings';
import type { RequestFailure } from './endpoint';
import { organizationRefusal } from './organization-refusal';

type ReadOutcome =
  | { readonly ok: true; readonly settings: ResolvedSettings }
  | RefusedOrganizationAccess
  | Extract<Authorization, { readonly ok: false }>;

export async function resolveSettingsCaller(
  organizations: OrganizationAccess,
  principal: AuthenticatedUser,
) {
  principal = structuredClone(principal);
  const resolved = await organizations.resolve(principal);
  if (!resolved.ok) return resolved;
  return {
    ok: true,
    caller: { kind: 'human', principal, expectedAccess: resolved.access },
  } as const;
}

export function replySettingsRead(observed: ReadOutcome) {
  if (observed.ok) {
    const { calendarMarkers, ...nearest } = observed.settings;
    const settings = { ...nearest, calendarMarkers: [...calendarMarkers] };
    return { ok: true, status: 200, body: { settings } } as const;
  }
  if ('refusal' in observed) return organizationRefusal(observed);
  return observed.reason === 'not_found'
    ? ({ ok: false, status: 404, body: { error: 'not_found' } } as const)
    : ({
        ok: false,
        status: 403,
        body: { error: 'forbidden', permission: observed.permission },
      } as const);
}

export function replySettingsWrite<L extends SettingLevel>(
  edited:
    | ReadOutcome
    | ScopedSettingsRefusal<L>
    | { readonly ok: false; readonly reason: 'insufficient_scope' },
) {
  if (edited.ok || 'refusal' in edited) return replySettingsRead(edited);
  switch (edited.reason) {
    case 'invalid_value':
      return { ok: false, status: 422, body: { error: edited.reason, key: edited.key } } as const;
    case 'not_overridable_here':
      return {
        ok: false,
        status: 409,
        body: { error: edited.reason, key: edited.key, level: edited.level },
      } as const;
    case 'insufficient_scope':
      return { ok: false, status: 403, body: { error: edited.reason } } as const;
    case 'taken':
      return { ok: false, status: 409, body: { error: edited.reason } } as const;
    default:
      return replySettingsRead(edited);
  }
}

export function classifySettingsRequest({ code }: RequestFailure) {
  switch (code) {
    case 'invalid_body':
      return { ok: false, status: 422, body: { error: code } } as const;
    case 'invalid_json':
      return { ok: false, status: 400, body: { error: code } } as const;
    default:
      return { ok: false, status: 400, body: { error: code } } as const;
  }
}

export function ancestorSettingsWrites(body: {
  readonly timezone?: string | null;
  readonly pertWeights?: PertWeights | null;
  readonly budgetFactor?: number | null;
}): AncestorSettingsEdit['nearest'] {
  const nearest: AncestorSettingsEdit['nearest'][number][] = [];
  if (body.timezone !== undefined) nearest.push({ key: 'timezone', value: body.timezone });
  if (body.pertWeights !== undefined) nearest.push({ key: 'pertWeights', value: body.pertWeights });
  if (body.budgetFactor !== undefined)
    nearest.push({ key: 'budgetFactor', value: body.budgetFactor });
  return nearest;
}
