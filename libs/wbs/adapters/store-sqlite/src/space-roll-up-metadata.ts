import { deserialize, serialize } from 'node:v8';

import { readLiveMetadataIn } from './chain-snapshot';
import { captureReadEpoch, type Drizzle, type ReadEpoch } from './db';
import type { ReadSnapshotLifetime } from './read-snapshot-lifetime';
import { fingerprintEvidence } from './snapshot-fingerprint';

type LiveMetadata = Awaited<ReturnType<typeof readLiveMetadataIn>>;
type AvailableEpoch = Extract<ReadEpoch, { kind: 'available' }>;

interface Metadata {
  readonly value: LiveMetadata;
  readonly fingerprint: string;
}

interface RetainedMetadata {
  readonly bytes: Buffer;
  readonly fingerprint: string;
}

interface RetainedEpoch {
  readonly key: string;
  readonly packages: Map<string, RetainedMetadata>;
  size: number;
}

/** Reuses complete detached metadata on the same readonly SQLite owner and native snapshot. */
export class SpaceRollUpMetadataMemo {
  private readonly epochs = new WeakMap<object, RetainedEpoch>();

  /**
   * The buffer stores only serialized values. Each restored value belongs to its caller.
   * Native observations with attachments, TEMP objects or unsupported owners always read fresh.
   */
  async read(
    db: Drizzle,
    workPackageId: string,
    lifetime: ReadSnapshotLifetime,
  ): Promise<Metadata> {
    // Proof: a closed lifetime must refuse before the native epoch queries.
    lifetime.assertOpen();
    const before = reusableEpoch(db);
    const retained = before === undefined ? undefined : this.epochOf(before);
    const held = retained?.packages.get(workPackageId);
    // Proof: bypassing the hit made the warmed request read four trees instead of two.
    if (held !== undefined) {
      // Boundary: only the serializer of a typed LiveMetadata value can insert these private bytes.
      const value = deserialize(held.bytes) as LiveMetadata;
      return { value, fingerprint: held.fingerprint };
    }

    const value = await readLiveMetadataIn(db, workPackageId, lifetime);
    // Proof: expiring the loan on its final sequence read otherwise admitted publication.
    lifetime.assertOpen();
    const bytes = serialize(value);
    // Proof: replacing this digest with a constant hid a broadcast cursor change at the same revision.
    const fingerprint = fingerprintEvidence(value);
    if (before !== undefined && retained !== undefined) {
      const after = reusableEpoch(db);
      // Proof: removing the publication check admitted an injected TEMP view instead of rolling back.
      if (after?.owner !== before.owner || keyOf(after) !== retained.key)
        throw new Error('Space roll-up metadata snapshot changed during capture');
      this.remember(retained, workPackageId, { bytes, fingerprint });
    }
    return { value, fingerprint };
  }

  private epochOf(epoch: AvailableEpoch): RetainedEpoch {
    const key = keyOf(epoch);
    const held = this.epochs.get(epoch.owner);
    if (held?.key === key) return held;
    const retained = { key, packages: new Map<string, RetainedMetadata>(), size: 0 };
    this.epochs.set(epoch.owner, retained);
    return retained;
  }

  private remember(retained: RetainedEpoch, workPackageId: string, stored: RetainedMetadata): void {
    const maxBytes = 8 * 1024 * 1024;
    // Proof: retaining the 9 MB fixture evicted an otherwise reusable package.
    if (stored.bytes.length > maxBytes) return;
    const preceding = retained.packages.get(workPackageId);
    if (preceding !== undefined) retained.size -= preceding.bytes.length;
    retained.packages.set(workPackageId, stored);
    retained.size += stored.bytes.length;
    for (const [oldest, evicted] of retained.packages) {
      // Proof: omitting either bound made the 33rd package or over-budget pair stay reusable.
      if (retained.size <= maxBytes && retained.packages.size <= 32) break;
      // eslint-disable-next-line drizzle/enforce-delete-with-where -- this is a bounded in-memory Map.
      retained.packages.delete(oldest);
      retained.size -= evicted.bytes.length;
    }
  }
}

/** A TEMP shadow can change without advancing the numeric epoch on rollback. */
function reusableEpoch(db: Drizzle): AvailableEpoch | undefined {
  const epoch = captureReadEpoch(db);
  if (epoch.kind !== 'available') return undefined;
  // Proof: allowing a TEMP table into reuse returned cursor 40 after rollback restored cursor 0.
  if (db.get('SELECT 1 FROM temp.sqlite_schema LIMIT 1') !== undefined) return undefined;
  return epoch;
}

// Proof: omitting the data version kept the old event cursor after a real rival commit.
function keyOf(epoch: AvailableEpoch): string {
  return JSON.stringify([epoch.version, epoch.schema, epoch.tempSchema, epoch.changes]);
}
