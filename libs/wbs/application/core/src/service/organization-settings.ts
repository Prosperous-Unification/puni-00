import type { Clock } from '../ports/clock';
import type { CommandAccess, CommandCaller } from '../ports/command-access';
import type { CommittedFanoutDelivery, CommittedWorkPackageEvent } from '../ports/committed-fanout';
import type { RefusedOrganizationAccess } from '../ports/organization-access';
import type { SettingWrite } from '../ports/setting-store';
import type { UnitOfWork } from '../ports/unit-of-work';
import { type Authorization, authorize } from './authorize';
import {
  captureResolvedSettings,
  type ResolvedSettings,
  type ScopedMarkerEdit,
} from './resolved-settings';
import { type ScopedSettingsRefusal, writeScopedSettings } from './write-scoped-settings';

type Caller = Extract<CommandCaller, { readonly kind: 'human' }>;

export interface OrganizationSettingsEdit {
  readonly nearest: readonly Exclude<SettingWrite, { readonly key: 'allowedWorkItemTypes' }>[];
  readonly calendarMarkers?: ScopedMarkerEdit;
}

export type OrganizationSettingsReadOutcome =
  | { readonly ok: true; readonly settings: ResolvedSettings }
  | RefusedOrganizationAccess
  | Extract<Authorization, { readonly ok: false }>;

export type OrganizationSettingsOutcome =
  | OrganizationSettingsReadOutcome
  | ScopedSettingsRefusal<'organization'>
  | { readonly ok: false; readonly reason: 'insufficient_scope' };

interface OrganizationSettingsOptions {
  readonly uow: UnitOfWork;
  readonly commandAccess: CommandAccess;
  readonly clock: Clock;
  readonly delivery: CommittedFanoutDelivery;
}

/** Resolves and edits only the active Organization from fresh request evidence on the admitted Source. */
export class OrganizationSettingsPurpose {
  constructor(private readonly options: OrganizationSettingsOptions) {}

  apply(caller: Caller): Promise<OrganizationSettingsReadOutcome>;
  apply(caller: Caller, edit: OrganizationSettingsEdit): Promise<OrganizationSettingsOutcome>;
  async apply(
    caller: Caller,
    edit?: OrganizationSettingsEdit,
  ): Promise<OrganizationSettingsOutcome> {
    caller = structuredClone(caller);
    edit = structuredClone(edit);
    if (edit !== undefined && !caller.principal.scopes.includes('write'))
      return { ok: false, reason: 'insufficient_scope' };
    const events: CommittedWorkPackageEvent[] = [];
    const outcome = await this.options.uow.run<OrganizationSettingsOutcome>(async (scope) => {
      const { stores } = scope;
      // Proof: trusting the queued request context committed the marker after the active organization changed.
      const resolved = await this.options.commandAccess.resolve(caller);
      if (!resolved.ok) return { commit: false, value: resolved };
      if (resolved.access.kind === 'legacy')
        return { commit: false, value: { ok: false, refusal: 'no_active_organization' } };
      const { organizationId } = resolved.access.scope;
      const access = { kind: 'organization', organizationId } as const;
      // Proof: requiring organization.read on PATCH refused the manager-only
      // custom grant in the mounted exact-operation permission case.
      const allowed = await authorize(
        stores.accessDecisions,
        caller.principal,
        access,
        edit === undefined ? 'organization.read' : 'organization.manage_settings',
      );
      if (!allowed.ok) return { commit: false, value: allowed };
      const target = await stores.settings.readTarget(
        { level: 'organization', id: organizationId },
        organizationId,
      );
      if (target === null) return { commit: false, value: { ok: false, reason: 'not_found' } };
      if (edit === undefined) {
        const settings = await captureResolvedSettings(stores.settings, target);
        return { commit: false, value: { ok: true, settings } };
      }
      return await writeScopedSettings(
        scope,
        target,
        edit,
        caller.principal.id,
        this.options,
        events,
      );
    });
    if (events.length > 0) await this.options.delivery.deliverCommitted(events);
    return outcome;
  }
}
