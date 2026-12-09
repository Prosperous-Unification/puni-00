import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type } from 'arktype';
import { expect, test } from 'bun:test';

import { openDatabase } from './db';
import { runMigrations } from './migrate';
import { isSqliteCleanupUnknown } from './sqlite-cleanup';
import { migrateEmptyCatalogueFixture } from './testing/catalogue-database';

const migrations = new URL('../../../../../apps/wbs/be-01/drizzle', import.meta.url).pathname;

const ownerPolicy = new URL(
  '../../../../../docs/code-organization/wbs-table-ownership.json',
  import.meta.url,
);
const modules = new URL('../../../application/core/src/module/', import.meta.url).pathname;
const ownerClaims = type({
  '+': 'reject',
  module: /^[a-z][a-z0-9-]*$/,
  tables: type(/^[a-z][a-z0-9_]*$/)
    .array()
    .atLeastLength(1),
})
  .array()
  .atLeastLength(1);
const owners = ownerClaims.assert(await Bun.file(ownerPolicy).json());

/**
 * Unassigned tables inherited from the original audited schema and the upstream
 * integration base (6790f4a85). Renamed tables retain their recorded debt;
 * migration evidence and cross-module tables remain here until a resource adopts them.
 */
const legacyUnassigned = new Set([
  'access_grant',
  'access_group',
  'access_group_member',
  'access_role',
  'access_role_permission',
  'actual',
  'agent_pool',
  'assignment',
  'browser_auth_association',
  'browser_auth_lifecycle',
  'browser_credential_revocations',
  'claim',
  'claim_occupancy',
  'command_journal',
  'compute_provider',
  'cross_work_package_dependency_activation',
  'cross_work_package_dependency_activation_receipt',
  'delegation_use',
  'dependency',
  'email_challenge',
  'estimate',
  'examples',
  'external_dependency',
  'external_identity',
  'external_system',
  'external_system_organization',
  'machine_credential',
  'machine_credential_secret',
  'measure',
  'measure_estimate',
  'optimization_boundary_certificate',
  'optimization_generation',
  'optimized_schedule_cache',
  'organization',
  'organization_activation',
  'organization_audit',
  'organization_audit_extension',
  'organization_audit_vocabulary',
  'organization_domain_claim',
  'organization_invitation',
  'organization_join_request',
  'organization_limits',
  'organization_membership',
  'organization_scim_token',
  'organization_scim_user',
  'organization_session_policy',
  'organization_sso_connection',
  'organization_trusted_issuer',
  'person_organization',
  'project',
  'resource',
  'resource_authority',
  'resource_capacity_report',
  'resource_cleanup_request',
  'resource_directory_capacity',
  'resource_host_job',
  'resource_organization',
  'resource_runtime_event',
  'resource_runtime_use',
  'resource_use',
  'resource_use_event',
  'resource_use_location',
  'runtime_authority',
  'runtime_claim_binding',
  'runtime_command_receipt',
  'runtime_ledger',
  'service',
  'service_organization',
  'service_team_organization',
  'setting_value',
  'setting_value_lift_source',
  'shared_people_audit',
  'shared_people_restore_approval',
  'shared_people_restore_consumption',
  'shared_people_restore_operation',
  'shared_people_restore_receipt',
  'solver_queue',
  'solver_slot',
  'space',
  'space_person',
  'space_project_dropped',
  'space_team',
  'step_blockage',
  'step_blockage_activation',
  'step_blockage_activation_receipt',
  'step_identity_history',
  'step_measure',
  'step_migration_report',
  'step_node_attempt',
  'step_node_attempt_issued',
  'step_parallel',
  'step_progress',
  'step_retirement',
  'tag',
  'tag_organization',
  'team_service',
  'typed_dependency',
  'work_item_budget',
  'work_item_external_ref',
  'work_item_resource_demand',
  'work_item_service',
  'work_item_tag',
  'work_item_team',
  'work_item_type',
  'work_item_type_organization',
  'work_item_work_item_type',
  'work_package_access',
  'work_package_organization',
  'work_package_rank',
  'work_package_solution',
]);

function checkOwnership(db: ReturnType<typeof openDatabase>, claims: typeof owners) {
  const live = new Set(
    db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name <> '__drizzle_migrations' ORDER BY name",
      )
      .all()
      .map(({ name }) => name),
  );
  const claimed = new Map<string, string>();
  for (const { module, tables } of claims) {
    const path = join(modules, module);
    // Proof: skipping the resource-source check accepted the plan-history directory.
    if (
      !existsSync(join(path, 'module.ts')) ||
      [...new Bun.Glob('*.resource.ts').scanSync({ cwd: path })].length === 0
    )
      throw new Error(`${module}: expected a WBS core resource module`);
    for (const table of tables) {
      // Proof: bypassing this check admitted retired_probe as a current claim.
      if (!live.has(table))
        throw new Error(`${table}: declared by ${module} but absent from the migrated schema`);
      const previous = claimed.get(table);
      // Proof: bypassing this check let a second module overwrite the saved-plan owner.
      if (previous !== undefined)
        throw new Error(`${table}: duplicate owners ${previous}, ${module}`);
      claimed.set(table, module);
    }
  }
  const pending = [...live].filter((table) => !claimed.has(table));
  const missing = pending.filter((table) => !legacyUnassigned.has(table));
  // Proof: removing this refusal let the ownership_probe migration pass.
  if (missing.length > 0)
    throw new Error(missing.map((table) => `${table}: missing resource owner`).join('\n'));
  return { claimed: claimed.size, pending };
}

function withMigratedDatabase(
  verify: (db: ReturnType<typeof openDatabase>) => void,
  folder = migrations,
): void {
  const dir = mkdtempSync(join(tmpdir(), 'wbs-table-ownership-'));
  const path = join(dir, 'ownership.db');
  const custody = { hasUnknownOwner: false };
  try {
    // Proof: the ordinary migrator refused catalogue migration 117 before any
    // ownership assertions. The fixture uses its real report/backup/apply owner.
    migrateEmptyCatalogueFixture({ path, directory: dir, reportedAt: 1 }, custody);
    // Reuse the real ordinary owner for any migrations added after catalogue
    // admission, including the unowned-table probe.
    runMigrations(path, folder);
    custody.hasUnknownOwner = true;
    const db = openDatabase(path);
    try {
      verify(db);
    } finally {
      db.close(true);
      custody.hasUnknownOwner = false;
    }
  } catch (cause: unknown) {
    if (isSqliteCleanupUnknown(cause)) custody.hasUnknownOwner = true;
    throw cause;
  } finally {
    if (!custody.hasUnknownOwner) rmSync(dir, { recursive: true, force: true });
  }
}

test('WBS migrated tables have one declared owner or recorded historical debt', () => {
  withMigratedDatabase((db) => {
    // Proof: removing saved-plans from the actual declaration file failed on saved_plan.
    const report = checkOwnership(db, owners);
    expect(report.claimed).toBeGreaterThan(0);
    expect(report.pending).not.toContain('saved_plan');
    expect(report.pending).not.toContain('work_package');
    expect(report.pending).not.toContain('step_definition');
    expect(report.pending).toContain('project');
    expect(report.pending).toContain('organization');
  });
});

test('[SERVICE-TAXONOMY-021] a migrated table cannot have two resource owners', () => {
  withMigratedDatabase((db) => {
    expect(() =>
      checkOwnership(db, [...owners, { module: 'plan-event', tables: ['saved_plan'] }]),
    ).toThrow('saved_plan: duplicate owners saved-plans, plan-event');
  });
});

test('[SERVICE-TAXONOMY-022] a new migration needs a table owner', () => {
  const folder = mkdtempSync(join(tmpdir(), 'wbs-ownership-migrations-'));
  try {
    cpSync(migrations, folder, { recursive: true });
    const migration = join(folder, '20991231000000_ownership_probe');
    mkdirSync(migration);
    writeFileSync(
      join(migration, 'migration.sql'),
      'CREATE TABLE ownership_probe (id INTEGER PRIMARY KEY);\n',
    );
    withMigratedDatabase((db) => {
      expect(() => checkOwnership(db, owners)).toThrow('ownership_probe: missing resource owner');
    }, folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('omitting a declared owner does not turn the table into historical debt', () => {
  withMigratedDatabase((db) => {
    expect(() =>
      checkOwnership(
        db,
        owners.filter(({ module }) => module !== 'saved-plans'),
      ),
    ).toThrow('saved_plan: missing resource owner');
  });
});

test('an owner must be a real resource module and its table must exist', () => {
  withMigratedDatabase((db) => {
    expect(() => checkOwnership(db, [{ module: 'plan-history', tables: ['plan_event'] }])).toThrow(
      'plan-history: expected a WBS core resource module',
    );
    expect(() => checkOwnership(db, [{ module: 'plan-event', tables: ['retired_probe'] }])).toThrow(
      'retired_probe: declared by plan-event but absent from the migrated schema',
    );
  });
});

test('a historically unowned table can gain a declared owner', () => {
  withMigratedDatabase((db) => {
    const adopted = owners.map((claim) =>
      claim.module === 'work-package'
        ? { ...claim, tables: [...claim.tables, 'work_package_rank'] }
        : claim,
    );
    const before = checkOwnership(db, owners);
    const after = checkOwnership(db, adopted);
    expect(before.pending).toContain('work_package_rank');
    expect(after.pending).not.toContain('work_package_rank');
    expect(after.claimed).toBe(before.claimed + 1);
  });
});
