import {
  chmod,
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { expect, test } from 'bun:test';

import { createOrdinaryFixture } from './index';

async function refusal(pending: Promise<unknown>): Promise<Error> {
  const [observed] = await Promise.allSettled([pending]);
  if (observed.status !== 'rejected' || !(observed.reason instanceof Error))
    throw new Error('Expected native refusal');
  return observed.reason;
}

test('releases an empty owned fixture directory', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  try {
    await fixture.release();
    expect(await refusal(lstat(root))).toHaveProperty('code', 'ENOENT');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('keeps a dangling fixture link even when all other fixture names are absent', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  const link = fixture.database + '-shm';
  try {
    await symlink('absent', link);
    const reported = await refusal(fixture.release());
    expect(reported.message).toContain('retained ' + root);
    expect(reported.cause).toHaveProperty(
      'message',
      'Ordinary Browser fixture path remains: ' + link,
    );
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('keeps an unexpected sibling without examining or deleting it', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  const sentinel = join(root, 'sentinel');
  try {
    await writeFile(sentinel, 'unrelated synthetic fixture');
    expect((await refusal(fixture.release())).message).toContain('retained ' + root);
    expect(await readFile(sentinel, 'utf8')).toBe('unrelated synthetic fixture');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('refuses a missing fixture root', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  await rmdir(root);
  expect((await refusal(fixture.release())).message).toContain('retained ' + root);
});

test('refuses an unreadable fixture root even when the visible path names are empty', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  let released = false;
  try {
    await chmod(root, 0o000);
    const observed = await refusal(lstat(fixture.database));
    // Root can traverse directories despite their permission bits. In that case the actual
    // native absence is still authoritative and release must succeed.
    if (process.getuid?.() === 0 && Reflect.get(observed, 'code') === 'ENOENT') {
      await fixture.release();
      released = true;
      expect(await refusal(lstat(root))).toHaveProperty('code', 'ENOENT');
    } else {
      expect(observed).toHaveProperty('code', 'EACCES');
      expect((await refusal(fixture.release())).message).toContain('retained ' + root);
    }
  } finally {
    if (!released) {
      await chmod(root, 0o700);
      await rm(root, { recursive: true });
    }
  }
});

test('refuses a replacement of the fixture root', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  const old = root + '-old';
  let moved = false;
  try {
    await rename(root, old);
    moved = true;
    await mkdir(root, { mode: 0o700 });
    expect((await refusal(fixture.release())).message).toContain('retained ' + root);
    expect((await lstat(root)).isDirectory()).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
    if (moved) await rm(old, { recursive: true });
  }
});

test('refuses an immediate replacement after the original directory is removed', async () => {
  const fixture = await createOrdinaryFixture();
  const root = dirname(fixture.database);
  try {
    await rmdir(root);
    await mkdir(root, { mode: 0o700 });
    expect((await refusal(fixture.release())).message).toContain('retained ' + root);
    expect((await lstat(root)).isDirectory()).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
