## Commands

Run on the Linux laptop, on `fix/wbs-local-activated-org`, every Bun test with
`env -u CLAUDECODE`, one heavy target at a time. Second round after the Fable review of #716.

[Completed command results (7)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/wbs-oidc-issuer-boot-check/verify.md?plain=1#L6-L14)

The first round's full be-01 run (3440 pass, 1 fail, the old-order assertion in `boot.db.test.ts`)
is superseded by the run above.

**The dev server, run.** `ss -ltn` lists it on `127.0.0.1:<port>`; `localhost` still reaches it
from curl and Bun (both fall back from `::1`). The first round's end-to-end run (agent key 200,
malformed key 401, gw-01 WebSocket opened by the native cookie) is unchanged by this round; the
smoke test now logs in, selects `org-local` and reads `/api/people` on every run.

**Dev keeps booting.** On h2puni, a command printing only the scheme of
`AUTH_ISSUER_DISCOVERY_URL` in `/home/puni1/wbs-dev/oidc-dev.env` and in the `wbs-dev-src`
container's environment printed `https` for both.

### Not run, and why

- `bin/h2puni-gate.sh`: the brief asks for a PR; CI runs the full gate.
- fe-01 tests and the browser flow: fe-01 is unchanged.
- Prod's issuer scheme: `/home/puni1/wbs/oidc.env` was not readable over the `h2puni` alias.

## R5 proofs

[Recorded fault injections (10)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/wbs-oidc-issuer-boot-check/verify.md?plain=1#L40-L51)

The credential-evidence change cannot widen who authenticates: `first_party` is set only by
`nativeSessionUser` (HS256 on the JWT key), the OIDC verifier accepts RS256 only, and the skip
can only replace upstream evidence with `verifyNative`, which re-verifies and binds the token or
answers null.
