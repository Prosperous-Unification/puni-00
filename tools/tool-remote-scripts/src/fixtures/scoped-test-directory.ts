import { AsyncLocalStorage } from 'node:async_hooks';
import { rm } from 'node:fs/promises';

import { scratchSync } from '@tools/test-scratch';
import { test as bunTest } from 'bun:test';

export function scopedTestDirectory(prefix: string) {
  const directory = new AsyncLocalStorage<string>();

  async function run(body: () => void | Promise<void>): Promise<void> {
    const root = scratchSync(prefix);
    try {
      await directory.run(root, body);
    } finally {
      // Proof: omitting removal failed the remote fixture lifetime regression.
      await rm(root, { recursive: true, force: true });
    }
  }

  function current(): string {
    const root = directory.getStore();
    if (root === undefined) throw new Error('Fixture directory has no active test owner');
    return root;
  }

  function test(name: string, body: () => void | Promise<void>, timeout?: number): void {
    bunTest(name, () => run(body), timeout);
  }

  return { current, run, test };
}
