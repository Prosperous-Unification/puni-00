import type { Clock } from '../ports/clock';
import type { CommandAccess, CommandCaller } from '../ports/command-access';
import type { CommittedFanoutDelivery, CommittedWorkPackageEvent } from '../ports/committed-fanout';
import type { RefusedOrganizationAccess } from '../ports/organization-access';
import type { UnitOfWork } from '../ports/unit-of-work';
import { type Authorization, authorizePackageAt } from './authorize';
import { captureResolvedSettings, type ResolvedSettings } from './resolved-settings';
import {
  type ScopedSettingsEdit,
  type ScopedSettingsRefusal,
  writeScopedSettings,
} from './write-scoped-settings';

type Caller = Extract<CommandCaller, { readonly kind: 'human' }>;

export type WorkPackageSettingsReadOutcome =
  | { readonly ok: true; readonly settings: ResolvedSettings }
  | RefusedOrganizationAccess
  | Extract<Authorization, { readonly ok: false }>;

export type WorkPackageSettingsOutcome =
  | WorkPackageSettingsReadOutcome
  | ScopedSettingsRefusal<'work_package'>
  | { readonly ok: false; readonly reason: 'insufficient_scope' };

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
    edit: ScopedSettingsEdit,
  ): Promise<WorkPackageSettingsOutcome>;
  async apply(
    caller: Caller,
    workPackageId: string,
    edit?: ScopedSettingsEdit,
  ): Promise<WorkPackageSettingsOutcome> {
    caller = structuredClone(caller);
    edit = structuredClone(edit);
    if (edit !== undefined && !caller.principal.scopes.includes('write'))
      return { ok: false, reason: 'insufficient_scope' };
    const events: CommittedWorkPackageEvent[] = [];
    const outcome = await this.options.uow.run<WorkPackageSettingsOutcome>(async (scope) => {
      const { stores } = scope;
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
