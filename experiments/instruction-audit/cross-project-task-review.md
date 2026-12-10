# Cross-project dependency task review

The review resolves 280 of 2,045 originally unknown spans in the largest active task file. Of those, 94 contain only a checkbox and task key, 42 state a parent’s tracked status, and 73 point to evidence. The other 71 cover grammar, storage, capture contracts, proof requirements, ownership and approval. Each ledger row records its original bytes and evidence limit. Deployment, independent reviews and historical execution remain unverified. [Whole claims](cross-project-task-claims.tsv.gz)

The first edit removed 289 bytes and preserved every original task line. Its replay compared the complete OpenSpec apply output, cleared a grammar checkbox and restored it. Five independent parser faults each failed a named test. Ordinary validation exited 0 and strict validation exited 1 with the baseline diagnostics. [Original edit](cross-project-task-edits.patch.gz) · [Replay](cross-project-task-replay.py)

The current task list links to the address grammar, relationship store, capture and graph types, and core derivation. Its earlier two-argument sketch of `deriveConnectedPlan` omitted the required schedule function. The live replay checks all 488 descriptions, IDs and completion flags, and resolves every reported line to its checkbox. Of these, 350 are checked and 138 are open.

The allocation design now links to the domain and mounted API tests. Reversing the suffix order passed both original suites. With two available codes left, the mounted regression observed the API choose `PUNBA` before `PUNAZ`. The domain test also rejected a truncated alphabet and duplicate candidates. The production generator yields 678 distinct codes because the five-letter recommendation also occurs among the 676 suffixes. A separate frozen v10 test caught both requiring an abbreviation in a historical file and accepting malformed captured values. [Original claim readings](project-address-readings.tsv)

Run `python3 experiments/instruction-audit/cross-project-task-replay.py --bun /path/to/bun --check-live` with Bun 1.4.4 and installed OpenSpec 1.14.3. Omit `--check-live` to replay the reviewed patch independently of the working files.
