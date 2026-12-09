#!/usr/bin/env bun
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

const ROOT = resolve(import.meta.dir, '..', '..');
const APPS: readonly string[] = ['be-01', 'gw-01', 'fe-01', 'mcp-01'];

/** Thrown when a committed `.env.example` is absent, meaning a broken checkout. */
export class MissingEnvExampleError extends Error {
  constructor(readonly app: string) {
    super(
      `apps/wbs/${app}/.env.example is missing. It is committed, so this checkout is ` +
        `incomplete or the app was renamed. Dev cannot be seeded — fix the checkout ` +
        `rather than running without an .env.`,
    );
    this.name = 'MissingEnvExampleError';
  }
}

export type SeedOutcome = 'wrote' | 'already-present';

/** A same-filesystem hard link publishes a complete file only if the destination is absent. */
async function publishEnv(app: string, example: string, target: string): Promise<SeedOutcome> {
  const directory = await fs.mkdtemp(join(dirname(target), '.dev-setup-'));
  const staged = join(directory, '.env');
  try {
    if (app === 'mcp-01') {
      const signingKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { format: 'der', type: 'pkcs8' },
        publicKeyEncoding: { format: 'der', type: 'spki' },
      }).privateKey.toString('base64');
      const contents = (await fs.readFile(example, 'utf8'))
        .replace('replace-with-base64-pkcs8', signingKey)
        .replace('replace-with-32-byte-base64', randomBytes(32).toString('base64'));
      await fs.writeFile(staged, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    } else {
      await fs.copyFile(example, staged);
    }
    // Proof: copying directly to the target replaced a concurrent developer configuration.
    // Writing MCP keys there exposed a partial key in the interrupted-write test.
    try {
      await fs.link(staged, target);
      return 'wrote';
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
        return 'already-present';
      }
      throw error;
    }
  } finally {
    // Proof: omitting cleanup left a staging directory after the injected short write.
    await fs.rm(directory, { recursive: true });
  }
}

export async function seedApp(app: string, root: string = ROOT): Promise<SeedOutcome> {
  const example = resolve(root, 'apps', 'wbs', app, '.env.example');
  const target = resolve(root, 'apps', 'wbs', app, '.env');
  // Proof: a missing committed example throws MissingEnvExampleError in setup.test.ts.
  if (!existsSync(example)) throw new MissingEnvExampleError(app);
  if (!existsSync(target) && (await publishEnv(app, example, target)) === 'wrote') {
    return 'wrote';
  }
  if (app === 'be-01') {
    // Proof: swallowing readFile failure makes the unreadable-environment
    // setup.test.ts case resolve instead of reject.
    const environment = parseEnv(await fs.readFile(target, 'utf8'));
    // Proof: removing this check makes the missing-origin setup.test.ts
    // case resolve, preserving an unusable local configuration.
    if (environment['AUTH_MODE'] === 'local' && !environment['APP_ORIGIN']) {
      throw new Error(
        'apps/wbs/be-01/.env requires APP_ORIGIN=http://localhost:4200 for local mode. Add the origin of your browser frontend; existing configuration was left unchanged.',
      );
    }
    // be-01 refuses to boot without a solver supervisor caller id (F-001,
    // UI review 2026-10-13). A `.env` seeded before `.env.example` carried
    // one is diagnosed here rather than at `bun run dev`.
    // Proof: removing this check makes the missing-caller setup.test.ts
    // case resolve 'already-present'.
    if (environment['AUTH_MODE'] === 'local' && !environment['HOSTNAME']) {
      throw new Error(
        'apps/wbs/be-01/.env requires HOSTNAME=000000000000 for local mode: be-01 names itself to the solver supervisor by it (see docs/local-dev.md). Add the line; existing configuration was left unchanged.',
      );
    }
  }
  return 'already-present';
}

export async function seedApps(
  apps: readonly string[] = APPS,
  root: string = ROOT,
): Promise<Record<string, SeedOutcome>> {
  const outcomes: Record<string, SeedOutcome> = {};
  for (const app of apps) outcomes[app] = await seedApp(app, root);
  return outcomes;
}

async function main(): Promise<void> {
  console.log('[dev:setup] seeding local .env files (non-destructive)');
  const outcomes = await seedApps();
  for (const [app, outcome] of Object.entries(outcomes)) {
    console.log(
      outcome === 'wrote'
        ? `[dev:setup] ${app}: wrote apps/wbs/${app}/.env`
        : `[dev:setup] ${app}: .env already exists — left alone`,
    );
  }
  console.log('[dev:setup] done. run `bun run dev` to start the local stack.');
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error('[dev:setup] failed:', e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
