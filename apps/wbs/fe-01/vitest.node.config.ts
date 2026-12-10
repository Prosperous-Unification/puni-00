import { defineConfig, type ViteUserConfig } from 'vitest/config';

import baseConfig from './vitest.config';
import { NODE_SUITES } from './vitest.node-suites';

// Replacing include and setupFiles keeps the browser suite and its globals out of this tier.
const base: ViteUserConfig = baseConfig;

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    environment: 'node',
    // Cold backend-config imports in the origin probe compete with every worker.
    // Proof: removing this bound made configured test:unit fail that probe with
    // ETIMEDOUT before its first import completed; four workers passed all
    // 82 files / 1012 tests with the same 20-second probe bound (2026-10-23).
    maxWorkers: 4,
    include: [...NODE_SUITES],
    setupFiles: [],
  },
});
