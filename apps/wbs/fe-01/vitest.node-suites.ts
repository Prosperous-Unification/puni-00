import manifest from './vitest.node-suites.json';

/** Paths relative to fe-01, verified against the files by src/test-tiers.test.ts. */
export const NODE_SUITES: readonly string[] = manifest.suites.map(({ file }) => file);
