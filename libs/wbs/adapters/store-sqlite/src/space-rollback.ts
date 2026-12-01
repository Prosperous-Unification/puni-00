import { compareStepUsageIds, projectSpaceRemovalUsage, type StepNodesInUse } from '@wbs/core';
import { STEP_RETIREMENT_MIGRATION } from '@wbs/core/step-catalogue/step-retirement';
import { and, asc, eq, sql } from 'drizzle-orm';

import type { Drizzle } from './db';
import { organization, project, space, users } from './schema';
import { captureCatalogueBindingsIn, captureCatalogueChainsIn } from './step-catalogue';
import { readStepStorageEpoch } from './step-identity';
import { captureSqliteStepUsage } from './step-usage';

type Reader = Pick<Drizzle, 'select'>;

/** One saved actual project assignment; historical package-pair audit is never relabeled as its editor. */
export interface SavedSpaceMember {
  projectId: string;
  position: number;
}

/** One saved space: every `space` column and its members in display order. */
export interface SavedSpace {
  id: string;
  organizationId: string;
  name: string;
  revision: number;
  createdAt: number;
  updatedAt: number | null;
  createdBy: string;
  members: SavedSpaceMember[];
}

/**
 * Current project-assignment save format. Historical package-pair version1 is
 * deliberately refused instead of being reinterpreted as projects. This file
 * does not bypass the guarded settings/space transition downs.
 */
export interface SavedSpaces {
  format: 'space-save';
  version: 2;
  spaces: SavedSpace[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isString = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isInteger = (value: unknown): value is number => Number.isSafeInteger(value);
const isInstantOrNull = (value: unknown): value is number | null =>
  value === null || isInteger(value);

function invalid(): never {
  throw new Error('invalid space save');
}

function readMember(candidate: unknown): SavedSpaceMember {
  if (!isRecord(candidate) || Object.keys(candidate).length !== 2) invalid();
  const { projectId, position } = candidate;
  if (!isString(projectId) || !isInteger(position)) invalid();
  return { projectId, position };
}

function readSpace(candidate: unknown): SavedSpace {
  if (!isRecord(candidate) || Object.keys(candidate).length !== 8) invalid();
  const { id, organizationId, name, revision, createdAt, updatedAt, createdBy, members } =
    candidate;
  if (
    !isString(id) ||
    !isString(organizationId) ||
    !isString(name) ||
    !isInteger(revision) ||
    !isInteger(createdAt) ||
    !isInstantOrNull(updatedAt) ||
    !isString(createdBy) ||
    !Array.isArray(members)
  ) {
    invalid();
  }
  return {
    id,
    organizationId,
    name,
    revision,
    createdAt,
    updatedAt,
    createdBy,
    members: members.map(readMember),
  };
}

/** Validates the versioned file at the CLI boundary, before any transaction. */
function readSavedSpaces(saved: unknown): SavedSpaces {
  if (
    !isRecord(saved) ||
    saved['format'] !== 'space-save' ||
    saved['version'] !== 2 ||
    Object.keys(saved).length !== 3 ||
    !Array.isArray(saved['spaces'])
  ) {
    invalid();
  }
  const spaces = saved['spaces'].map(readSpace);
  const spaceIds = new Set(spaces.map(({ id }) => id));
  const projectIds = spaces.flatMap(({ members }) => members.map(({ projectId }) => projectId));
  // Proof: omitting either uniqueness check independently failed the duplicate Space and Project archive test.
  if (spaceIds.size !== spaces.length || new Set(projectIds).size !== projectIds.length) invalid();
  return { format: 'space-save', version: 2, spaces };
}

/**
 * Historical version1 proof; current format retains this account check for the space author only.
 * Proof, observed 2026-09-29: answering true here made `refuses the whole
 * restore, naming it, when an author is no longer a user` receive drizzle's
 * `Failed query: insert into "space"` instead of the named refusal.
 */
function isUser(db: Reader, userId: string): boolean {
  return db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get() !== undefined;
}

function currentSpaces(db: Reader): SavedSpace[] {
  return db
    .select({
      id: space.id,
      organizationId: space.organizationId,
      name: space.name,
      revision: space.revision,
      createdAt: space.createdAt,
      updatedAt: space.updatedAt,
      createdBy: space.createdBy,
    })
    .from(space)
    .orderBy(asc(space.id))
    .all()
    .map((row) => ({
      ...row,
      members: db
        .select({
          projectId: project.id,
          position: project.spacePosition,
          organizationId: project.organizationId,
        })
        .from(project)
        .where(eq(project.spaceId, row.id))
        .orderBy(asc(project.spacePosition), asc(project.id))
        .all()
        .map((member) => {
          // Proof: removing this check admitted the physically foreign Project into the saved header.
          if (member.organizationId !== row.organizationId)
            throw new Error('saved Project assignment belongs to another organization');
          if (member.position === null || !Number.isSafeInteger(member.position))
            throw new Error('saved project assignment has malformed position');
          return { projectId: member.projectId, position: member.position };
        }),
    }));
}

const isSameMember = (left: SavedSpaceMember, right: SavedSpaceMember): boolean =>
  left.projectId === right.projectId && left.position === right.position;

function isSameSpace(left: SavedSpace, right: SavedSpace | undefined): boolean {
  if (right === undefined) return false;
  return (
    left.organizationId === right.organizationId &&
    left.name === right.name &&
    left.revision === right.revision &&
    left.createdAt === right.createdAt &&
    left.updatedAt === right.updatedAt &&
    left.createdBy === right.createdBy &&
    left.members.length === right.members.length &&
    left.members.every((member, index) => isSameMember(member, right.members[index]))
  );
}

class ProtectedSpaceRollback extends Error implements StepNodesInUse {
  readonly reason = 'step_nodes_in_use';
  readonly count: number;
  readonly pairs: StepNodesInUse['pairs'];

  constructor({ count, pairs }: StepNodesInUse) {
    super(
      'step_nodes_in_use ' +
        JSON.stringify({ count, pairs }) +
        '. Use a verified SQLite snapshot for Space rollback',
    );
    this.count = count;
    this.pairs = pairs;
  }
}

const addressesOf = (spaces: readonly SavedSpace[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(spaces.map(({ id }) => id))}))`;

function unsupported(kind: string, id: string): never {
  throw new Error(
    `Space ${kind} in ${id} is outside v2. Use a verified SQLite snapshot for Space rollback`,
  );
}

/**
 * Older applied catalogue profiles can identify owned bindings, but only current
 * retirement-aware storage can project exact protected pairs. Either physical or
 * ledger evidence on its own must enter the strict current reader and fail visibly.
 */
function hasRetirementProfile(db: Drizzle): boolean {
  // Proof: considering only the relation misclassified a physically missing but recorded retirement table as historical.
  return (
    db.all(sql`
    SELECT name FROM sqlite_master WHERE name='step_retirement'
    UNION ALL
    SELECT name FROM __drizzle_migrations WHERE name=${STEP_RETIREMENT_MIGRATION}
    LIMIT 1
  `).length !== 0
  );
}

function protectedRemoval(
  tx: Drizzle,
  spaces: readonly SavedSpace[],
  bound: ReadonlySet<string>,
): StepNodesInUse {
  let count = 0;
  const pairs: StepNodesInUse['pairs'][number][] = [];
  for (const { id, organizationId } of spaces) {
    if (!bound.has(id)) continue;
    const chains = captureCatalogueChainsIn(tx, organizationId, {
      scopeKind: 'space',
      scopeId: id,
    });
    const { bindings, identities } = captureCatalogueBindingsIn(tx, organizationId, {
      level: 'space',
      organizationId,
      spaceId: id,
    });
    const captured = captureSqliteStepUsage(tx, organizationId, chains, identities, 'incident');
    const usage = projectSpaceRemovalUsage({ ...captured, bindings }, id);
    count += usage.count;
    pairs.push(...usage.pairs);
  }
  // A package belongs to only one Space. Stable sorting preserves its local
  // rank and Step order; no local pair after 200 can be in the combined first 200.
  // Proof: UTF-16 ordering displaced the earliest package from the exact 201-pair cross-Space prefix.
  pairs.sort((left, right) => compareStepUsageIds(left.workPackageId, right.workPackageId));
  return { count, pairs: pairs.slice(0, 200) };
}

/** A v2 save carries only the header and Project assignment rows. */
function assertRepresentable(
  tx: Drizzle,
  spaces: readonly SavedSpace[],
  phase: 'removal' | 'restore',
): void {
  const ids = addressesOf(spaces);
  // Proof: a table-only check removed Spaces when the catalogue ledger still claimed a missing binding table.
  if (readStepStorageEpoch(tx) === 'catalogue') {
    const bound = tx.all<{ spaceId: string }>(sql`
      SELECT DISTINCT scope_id AS "spaceId" FROM step_binding
      WHERE scope_kind='space' AND scope_id IN ${ids} ORDER BY scope_id COLLATE BINARY
    `);
    const first = bound.at(0);
    if (first !== undefined) {
      if (phase === 'removal' && hasRetirementProfile(tx)) {
        const usage = protectedRemoval(tx, spaces, new Set(bound.map(({ spaceId }) => spaceId)));
        // Proof: skipping this decision lost the actual estimate pair written after the matching archive.
        if (usage.count > 0) throw new ProtectedSpaceRollback(usage);
      }
      // Proof: omitting this refusal accepted an unused binding that v2 cannot put back.
      unsupported('Step binding', first.spaceId);
    }
  }
  // Proof: omitting each census branch independently missed its actual engagement, setting or calendar marker.
  const unarchived = tx
    .all<{ kind: string; spaceId: string }>(
      sql`
    SELECT 'person engagement' AS kind,space_id AS "spaceId" FROM space_person WHERE space_id IN ${ids}
    UNION ALL SELECT 'team engagement',space_id FROM space_team WHERE space_id IN ${ids}
    UNION ALL SELECT 'setting',scope_id FROM setting_value WHERE scope_kind='space' AND scope_id IN ${ids}
    UNION ALL SELECT 'calendar marker',scope_id FROM calendar_marker WHERE scope_kind='space' AND scope_id IN ${ids}
    ORDER BY "spaceId",kind LIMIT 1
  `,
    )
    .at(0);
  if (unarchived !== undefined) unsupported(unarchived.kind, unarchived.spaceId);
}

/** Captures a coherent v2 save of every representable Space and member in display order. */
export function saveSpaces(db: Drizzle): SavedSpaces {
  // Proof: removing the read transaction combined the old Space name with a concurrently committed Project position.
  return db.transaction((tx) => {
    // Proof: skipping stored header decoding made the CLI reach the file writer instead of reporting the fractional revision.
    const saved = readSavedSpaces({ format: 'space-save', version: 2, spaces: currentSpaces(tx) });
    assertRepresentable(tx, saved.spaces, 'removal');
    return saved;
  });
}

/**
 * Deletes exactly the saved spaces and their members in one transaction,
 * refusing unless the save still equals everything stored: a space or member
 * written after the save would otherwise be dropped with no copy anywhere.
 * Answers the number of spaces removed.
 */
export function removeSavedSpaces(db: Drizzle, saved: unknown): number {
  const { spaces } = readSavedSpaces(saved);
  return db.transaction(
    (tx) => {
      const current = currentSpaces(tx);
      // Proof: matching positional arrays sorted in UTF-16 rejected a legitimate native-collation archive.
      const expected = new Map(spaces.map((row) => [row.id, row]));
      // Proof, observed 2026-09-29: reduced to comparing the number of
      // spaces, `refuses to remove a save that no longer matches, deleting
      // nothing` failed because the remove deleted both spaces; with
      // `isSameMember` answering true, `refuses to remove a save whose one
      // field differs` failed the same way.
      if (
        current.length !== expected.size ||
        current.some((row) => !isSameSpace(row, expected.get(row.id)))
      ) {
        throw new Error('space save does not match the stored spaces; save again first');
      }
      assertRepresentable(tx, current, 'removal');
      const ids = addressesOf(current);
      const detached = tx
        .update(project)
        .set({ spaceId: null, spacePosition: null })
        .where(sql`${project.spaceId} IN ${ids}`)
        .run().changes;
      // Proof: suppressing a late Project detach then removing this receipt let the delete trigger hide the skipped write.
      if (detached !== current.reduce((count, { members }) => count + members.length, 0))
        throw new Error('space rollback did not detach every saved Project');
      const removed = tx
        .delete(space)
        .where(sql`${space.id} IN ${ids}`)
        .run().changes;
      // Proof: suppressing the second Space delete returned success and retained half the archive when this receipt was omitted.
      if (removed !== current.length)
        throw new Error('space rollback did not remove every saved Space');
      return current.length;
    },
    { behavior: 'immediate' },
  );
}

/**
 * Writes the saved spaces and members back after a later forward migration,
 * all or none. A saved organization that is gone, or a saved project its
 * organization no longer owns, refuses the whole restore naming it; the
 * ownership relation would refuse it too, but without saying which.
 */
export function restoreSpaces(db: Drizzle, saved: unknown): number {
  const { spaces } = readSavedSpaces(saved);
  return db.transaction(
    (tx) => {
      // Proof: skipping representability adopted a binding left by the old operator removal.
      assertRepresentable(tx, spaces, 'restore');
      const dangling = tx.get<{ spaceId: string; projectId: string } | undefined>(sql`
        SELECT p.space_id AS "spaceId",p.id AS "projectId"
        FROM project p LEFT JOIN space s ON s.id=p.space_id
        WHERE p.space_id IN ${addressesOf(spaces)} AND s.id IS NULL
        ORDER BY p.id COLLATE BINARY LIMIT 1
      `);
      // Proof: skipping this receipt adopted an unarchived foreign Project into a saved empty Space.
      if (dangling !== undefined)
        throw new Error(
          `saved Space ${dangling.spaceId} has dangling Project ${dangling.projectId}`,
        );
      for (const saved of spaces) {
        const owner = tx
          .select({ id: organization.id })
          .from(organization)
          .where(eq(organization.id, saved.organizationId))
          .get();
        if (owner === undefined) {
          throw new Error(
            `saved space ${saved.id} names organization ${saved.organizationId}, which is gone`,
          );
        }
        // Proof, observed 2026-09-29: with this read skipped, `refuses the
        // whole restore, naming it, over a name now taken` received drizzle's
        // `Failed query: insert into "space"` instead of the named refusal.
        const clash = tx
          .select({ id: space.id })
          .from(space)
          .where(and(eq(space.organizationId, saved.organizationId), eq(space.name, saved.name)))
          .get();
        if (clash !== undefined) {
          throw new Error(
            `saved space ${saved.id} is named ${saved.name}, which organization ${saved.organizationId} already holds`,
          );
        }
        if (!isUser(tx, saved.createdBy)) {
          throw new Error(
            `saved space ${saved.id} was created by ${saved.createdBy}, who is no longer a user`,
          );
        }
        const inserted = tx
          .insert(space)
          .values({
            id: saved.id,
            organizationId: saved.organizationId,
            name: saved.name,
            revision: saved.revision,
            createdAt: saved.createdAt,
            updatedAt: saved.updatedAt,
            createdBy: saved.createdBy,
          })
          .run().changes;
        // Proof: omitting the receipt hid the native suppression behind the next dependent write's foreign-key failure.
        if (inserted !== 1)
          throw new Error(`space rollback did not restore saved Space ${saved.id}`);
        for (const member of saved.members) {
          const owned = tx
            .select({ id: project.id, spaceId: project.spaceId })
            .from(project)
            .where(
              and(
                eq(project.id, member.projectId),
                eq(project.organizationId, saved.organizationId),
              ),
            )
            .get();
          if (owned === undefined)
            throw new Error(
              `saved space ${saved.id} holds project ${member.projectId}, which organization ${saved.organizationId} no longer owns`,
            );
          if (owned.spaceId !== null && owned.spaceId !== saved.id)
            throw new Error(
              `saved project ${member.projectId} already belongs to space ${owned.spaceId}`,
            );
          const placed = tx
            .update(project)
            .set({ spaceId: saved.id, spacePosition: member.position })
            .where(eq(project.id, member.projectId))
            .run().changes;
          // Proof: suppressing the later Project update returned success on an incomplete restore without this receipt.
          if (placed !== 1)
            throw new Error(`space rollback did not restore saved Project ${member.projectId}`);
        }
      }
      return spaces.length;
    },
    { behavior: 'immediate' },
  );
}
