# Scoped Claude repair sessions

Use the opt-in launcher for a repair confined to one of the two studied implementation/test pairs. It runs the installed Claude Code client and writes a unified diff to standard output. The working checkout receives no edits.

```sh
bin/claude-repair.sh calendar-date 'Describe the date-arithmetic defect and expected result.' > /tmp/calendar.patch
bin/claude-repair.sh skill-links 'Describe the local-reference defect and expected result.' > /tmp/skill-links.patch
```

`calendar-date` exposes the current working copies of `libs/wbs/domain/domain/src/workday{,.test}.ts`. `skill-links` exposes `tools/tool-devsync/src/current-documents{,.test}.ts`. The caller can review and apply the emitted patch and run the owning suite. Each invocation reads the named files anew, gives the session its own temporary working directory, and validates its output with `git apply --check`. An empty patch, failed client, invalid family or patch that no longer applies exits nonzero. The parser accepts exactly one family and one request. Use an ordinary Claude session for explicit skills or work that needs more files. [Launcher](../../../bin/claude-repair.sh)

## Observed native inventory

Claude Code 2.1.345 started ordinary sessions with 208 bytes of root instructions and zero repository catalog entries. Re-enabling discovery in the same fixture advertised 13 entries in 970 bytes. All ten `opsx:` commands, their ten long-form counterparts and four named skills loaded their expected bodies on explicit invocation. The two repair profiles still received 53 bytes and zero catalog entries. The loopback fixture measured prompt delivery and patch handling. [Manual catalog receipt](manual-catalog.json)

### Earlier native inventory

Claude Code 2.1.339 ran with an empty personal home, repository settings, sources and commands. A local endpoint captured the first native request inside a loopback-only namespace. The receipt contains names, counts and hashes. [Observed inventory](native-inventory.json)

| Native request                       | Root bytes | Repository catalog entries | Catalog bullet bytes |
| ------------------------------------ | ---------: | -------------------------: | -------------------: |
| Duplicate workflow discovery control |         53 |                         23 |                1,702 |
| Original two descriptions            |         53 |                         13 |                1,189 |
| Ordinary session                     |         53 |                         13 |                  970 |
| Calendar repair                      |         53 |                          0 |                    0 |
| Skill-link repair                    |         53 |                          0 |                    0 |
| Ordinary session after all fixtures  |         53 |                         13 |                  970 |

At the time of this measurement, the ordinary root had fallen from 1,498 bytes to 53. In a disposable checkout, a unique line added to the root appeared in the ordinary request. Both scoped requests received the 53-byte instruction and excluded that line. The routine workspace root now also includes the repository validation instructions.

Earlier catalogs with the same 13 names measured 1,524, 1,362 and 1,189 bytes. Shortening the domain-modeling and grilling descriptions brought the catalog to 970 bytes. Restoring the original descriptions in the same client returned to 1,189 bytes. The other eleven catalog lines matched by SHA-256. Ordinary requests contained both descriptions and neither complete body. Each explicit slash invocation delivered the corresponding body in a user-role text block. The architecture skill continues to deliver 1,737 bytes on invocation. [Earlier architecture measurement](architecture-invocation.json) · [Earlier requests](native-inventory.json)

Across each repair's three native requests, the implementation marker first appeared in the Read result and persisted there. The regression-file marker and the marked checkout root were absent throughout. The observer checks tool definitions, message roles and tool arguments. A late tool-schema marker and a marker in an assistant tool argument were missed by the old text-only observer and caught by the new checks. The local replay measures delivery. Task performance was measured separately in the blinded trials.

Each ordinary request advertised three skills and ten `opsx:` commands. The control restored automatic discovery of the ten long-form Claude aliases in a disposable checkout. Explicitly invoking each long name delivered its complete installed body. The explicit `/grill-me` and `/opsx:sync` calls also delivered their expected content. Catalog bytes count the rendered repository bullet lines, including line endings. The blinded A arm used the original 36 descriptions. Each scoped call performed native Read and Edit and produced an applicable patch.

The installed launcher uses `--safe-mode`, `--restricted`, `--strict-mcp-config` and `--disable-slash-commands` per invocation. It retains normal authentication. Bare mode skips OAuth and permits explicit skills. Client versions and managed settings can affect initialization. Client permissions and the two-file view do not provide OS isolation for ordinary sessions. [Provider-free CI regression](ci-regression.md)

The ACP example supplies synthetic permissions. The historical workers used a controller-built catalog and JSON edit envelopes. Neither exercised the native client’s default discovery. [ACP example](../../../tools/harness-example/src/acp.ts) · [Study worker](../skill-links-trial/worker.mjs)

Run `experiments/instruction-audit/repair-profile/replay.sh` on Linux with Claude, Python 3, Git and Bubblewrap. The loopback fixture uses a dummy key and deterministic replies. It measures prompt composition, file access and patch handling. With personal permission grants for five harmless stand-in programs, the control session executes all eight requested Bash commands. Restoring the project rules permits only the Bun command. Both sessions observe actual process execution. Authentication, managed policy and repair quality require a separate test. [Offline replay](replay.sh) · [Native fixture](replay.py)
