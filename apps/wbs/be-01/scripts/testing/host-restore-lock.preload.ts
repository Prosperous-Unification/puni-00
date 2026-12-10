import * as filesystem from 'node:fs';

import { mock } from 'bun:test';

const { openSync } = filesystem;

// The bundled CLI uses its production lock path. Redirect that one open into the isolated working directory.
await mock.module('fs', () => ({
  ...filesystem,
  openSync(path: string, flags: number, mode?: number) {
    if (path !== '/home/puni1/wbs/state/deploy.lock')
      throw new Error('Unexpected host path: ' + path);
    return openSync('fixture.lock', flags, mode);
  },
}));
