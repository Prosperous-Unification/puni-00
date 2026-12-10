## Local verification

- The affected policy smoke target passed the Nx projection checks, independent
  priority/smoke controls, and host-gate shell fixtures. The latest run took
  about 20 seconds.
- The pinned gate fixture failed before installation when the comparison
  was missing. The retired Remote override and a pre-policy revision both
  exited 64. The negative controls failed against the old gate.
- An isolated two-project Nx fixture ran `bun run test:final` with an untracked
  change. Only the changed project's complete test target ran. The fixture
  also set `NX_HEAD` to prove the working-tree command clears it.
- OpenSpec strict validation and ShellCheck passed for the changed artifacts.
- `bun run test:smoke` selected only the affected policy target for an untracked
  shell input and passed in 25 seconds.
- The existing affected Chromium smoke target passed all three cases in about
  two minutes when run outside the restricted sandbox.
- The direct legacy Remote payload request exited 64 before looking up a gate
  tree. No live host qualification or repository-wide suite was started.
- The direct Dash admission regression failed against the old API because it
  read host dependencies. It passed after the API refused the retired flag
  before any host dependency access.
