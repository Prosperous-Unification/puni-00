import { defineConfig, type ViteUserConfig } from 'vitest/config';

import baseConfig from './vitest.config';

/** The two root bundler suites each select their own Node environment. */
const base: ViteUserConfig = baseConfig;

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['browser-packages.test.ts', 'vite-config.test.ts'],
  },
});
