# Repository

Use Bun and Nx for workspace commands.

During development, run `bun run test:smoke` to run affected smoke-tagged tests.
Run `bun run test:final` once for the complete test targets of affected projects.
Keep the Nx cache enabled. Do not start workspace-wide test runs or full
h2puni qualification runs.
