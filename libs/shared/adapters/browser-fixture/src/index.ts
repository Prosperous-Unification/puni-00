import { constants } from 'node:fs';
import { type FileHandle, lstat, mkdtemp, open, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export interface OrdinaryFixture {
  readonly database: string;
  readonly release: () => Promise<void>;
  /** Close the identity handle while leaving the namespace in place when child custody is unknown. */
  readonly retain: () => Promise<void>;
}

/** Own a private ordinary Browser DB namespace until its settled caller observes released state. */
export async function createOrdinaryFixture(): Promise<OrdinaryFixture> {
  const directory = await mkdtemp(join(resolve(tmpdir()), 'puni-ordinary-fixture-'));
  let owner: FileHandle;
  try {
    // Proof: lstat-only identity let an immediate rmdir/mkdir reuse the original inode in index.test.ts.
    owner = await open(
      directory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
  } catch (cause) {
    throw new Error('Cannot acquire ordinary Browser fixture custody; retained ' + directory, {
      cause,
    });
  }
  const database = join(directory, 'browser.db');

  async function assertDirectory(): Promise<void> {
    const identity = await owner.stat({ bigint: true });
    const current = await lstat(directory, { bigint: true });
    // Proof: ignoring the captured device and inode admitted a replacement in index.test.ts.
    if (!current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino) {
      throw new Error('Ordinary Browser fixture directory was replaced');
    }
  }

  return {
    database,
    retain: () => owner.close(),
    async release() {
      let failure: { cause: unknown } | undefined;
      try {
        await assertDirectory();
        for (const suffix of ['', '-wal', '-shm', '.ordinary']) {
          const path = database + suffix;
          try {
            // Proof: following the final link lost the dangling SHM path refusal in index.test.ts.
            await lstat(path);
          } catch (cause) {
            // Proof: accepting EACCES as absence removed an unreadable root in index.test.ts.
            if (cause instanceof Error && Reflect.get(cause, 'code') === 'ENOENT') continue;
            throw cause;
          }
          throw new Error('Ordinary Browser fixture path remains: ' + path);
        }
        await assertDirectory();
        // Proof: recursive removal erased the unexpected sibling in index.test.ts.
        await rmdir(directory);
      } catch (cause) {
        failure = { cause };
      }
      try {
        await owner.close();
      } catch (cause) {
        if (failure === undefined) throw cause;
        throw new AggregateError(
          [failure.cause, cause],
          'Ordinary Browser fixture custody and identity close failed; retained ' + directory,
          { cause },
        );
      }
      if (failure !== undefined) {
        throw new Error('Ordinary Browser fixture custody is unconfirmed; retained ' + directory, {
          cause: failure.cause,
        });
      }
    },
  };
}
