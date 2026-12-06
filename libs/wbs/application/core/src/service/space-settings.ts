import { may } from '@wbs/domain';

import type { Clock } from '../ports/clock';
import type { CommandAccess, CommandCaller } from '../ports/command-access';
import type { CommittedFanoutDelivery, CommittedWorkPackageEvent } from '../ports/committed-fanout';
import type { RefusedOrganizationAccess } from '../ports/organization-access';
import type { SettingTarget } from '../ports/setting-store';
import type { PlanTransactionalStores } from '../ports/stores';
import type { UnitOfWork } from '../ports/unit-of-work';
import { type Authorization, authorize } from './authorize';
import { captureResolvedSettings, type ResolvedSettings } from './resolved-settings';
import {
  type AncestorSettingsEdit,
  type ScopedSettingsRefusal,
  writeScopedSettings,
} from './write-scoped-settings';

type Caller = Extract<CommandCaller, { readonly kind: 'human' }>;
type SpaceTarget = Extract<SettingTarget, { kind: 'space' }>;

type SpaceSettingsReadOutcome =
  | { readonly ok: true; readonly settings: ResolvedSettings }
  | RefusedOrganizationAccess
  | Extract<Authorization, { readonly ok: false }>;

type SpaceSettingsOutcome =
  | SpaceSettingsReadOutcome
  | ScopedSettingsRefusal<'space'>
  | { readonly ok: false; readonly reason: 'insufficient_scope' };

interface SpaceSettingsOptions {
  readonly uow: UnitOfWork;
  readonly commandAccess: CommandAccess;
  readonly clock: Clock;
  readonly delivery: CommittedFanoutDelivery;
}

const absent = { ok: false, reason: 'not_found' } as const;

/** Space read and edit decisions run on the writer that owns current placement and scope evidence. */
export class SpaceSettingsPurpose {
  constructor(private readonly options: SpaceSettingsOptions) {}

  apply(caller: Caller, spaceId: string): Promise<SpaceSettingsReadOutcome>;
  apply(caller: Caller, spaceId: string, edit: AncestorSettingsEdit): Promise<SpaceSettingsOutcome>;
  async apply(
    caller: Caller,
    spaceId: string,
    edit?: AncestorSettingsEdit,
  ): Promise<SpaceSettingsOutcome> {
    caller = structuredClone(caller);
    edit = structuredClone(edit);
    if (edit !== undefined && !caller.principal.scopes.includes('write'))
      return { ok: false, reason: 'insufficient_scope' };
    const events: CommittedWorkPackageEvent[] = [];
    const outcome = await this.options.uow.run<SpaceSettingsOutcome>(async (scope) => {
      const { stores } = scope;
      const resolved = await this.options.commandAccess.resolve(caller);
      if (!resolved.ok) return { commit: false, value: resolved };
      if (resolved.access.kind === 'legacy')
        return { commit: false, value: { ok: false, refusal: 'no_active_organization' } };
      const { organizationId } = resolved.access.scope;
      const principal = resolved.access.principal;
      const org = { kind: 'organization', organizationId } as const;
      const authorized = await authorize(
        stores.accessDecisions,
        principal,
        org,
        edit === undefined ? 'organization.navigate' : 'organization.manage_spaces',
      );
      if (!authorized.ok) return { commit: false, value: edit === undefined ? absent : authorized };
      const target = await stores.settings.readTarget(
        { level: 'space', id: spaceId },
        organizationId,
      );
      if (target === null) return { commit: false, value: absent };
      if (edit !== undefined)
        return await writeScopedSettings(
          scope,
          target,
          edit,
          caller.principal.id,
          this.options,
          events,
        );
      // Proof: removing the manager alternative returned 404 for the empty
      // Space in the mounted manager test. Bypassing Project visibility exposed
      // a package-only shell and admitted a queued read after its Project moved.
      if (
        !may(authorized.effective, 'organization.manage_spaces') &&
        !(await this.hasReadableProject(stores, target, principal))
      )
        return { commit: false, value: absent };
      return {
        commit: false,
        value: { ok: true, settings: await captureResolvedSettings(stores.settings, target) },
      };
    });
    if (events.length > 0) await this.options.delivery.deliverCommitted(events);
    return outcome;
  }

  private async hasReadableProject(
    stores: PlanTransactionalStores,
    { chain }: SpaceTarget,
    principal: Parameters<typeof authorize>[1],
  ): Promise<boolean> {
    if (stores.spaces === undefined)
      throw new Error('Space settings reader lacks membership storage');
    const { organizationId, spaceId } = chain;
    for (const projectId of await stores.spaces.projectIdsFor(chain)) {
      const project = await stores.settings.readTarget(
        { level: 'project', id: projectId },
        organizationId,
      );
      if (project?.chain.spaceId !== spaceId) continue;
      if ((await authorize(stores.accessDecisions, principal, project, 'project.read')).ok)
        return true;
    }
    return false;
  }
}
