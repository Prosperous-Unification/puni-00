# Exact-set migration rollback

All five requirements and 18 scenarios in the applied-migration-set rollback delta were reviewed. The original 81 spans comprise 53 checked claims, one clarified claim, three partial claims and 24 headings. The partial claims concern compatibility with every historical identity, both deploy commands' final process status and manual completion, and all possible automatic recovery boundaries. The spec retains every heading and uses 259 fewer bytes. Strict OpenSpec validation changed from one overlength warning and exit 1 to zero issues and exit 0. [Range decisions](migration-protocol-claims.tsv.gz) · [Typed owners, test entrypoints and observation levels](migration-protocol-owners.tsv)

A file-open trace resolved the “single observation” wording. In the generated Kubernetes program, the capability child never opened the source database. Each of the two product preflights opened it read-only. The Job then opened the source once, read the ledger and created the snapshot, which it reopened for integrity and hashing. A new manifest assertion read the candidate digest from the generated Job. Substituting a different image failed that assertion.

The new backend CLI regression changes the last surviving baseline hash in a real SQLite trigger after the candidate ledger deletions. All original migration names remain. Comparing names alone made the CLI exit zero. Restoring the name/hash comparison produced the expected refusal. Compose tests dispatch backend CLIs against temporary SQLite and record Docker commands. Kubernetes cases execute the generated Job against SQLite, exercise the release coordinator with recorded effects and pass manual shell arguments to recording kubectl. Container startup, remote writes and cluster-side completion were outside this run.

On Linux with Bun 1.4.4 on PATH, run the following from the repository root. The 147 focused cases passed with 1,047 expectations. Both mutation controls failed at the affected assertion and passed after restoration. The separate schema Job memory check passed when the sandbox allowed its nested stdout pipe. The cases and trace block non-Unix sockets in every child and require libseccomp. The trace also requires strace and local tracing permission.

```sh
python3 experiments/instruction-audit/migration-protocol-replay.py verify
python3 experiments/instruction-audit/migration-protocol-replay.py cases
python3 experiments/instruction-audit/migration-protocol-replay.py trace
```
