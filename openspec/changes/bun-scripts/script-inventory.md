# First-party executable inventory seed

Read the 302 candidates from the 2026-11-09 scan as JSON. The reader checks the original seed digest and confirms every candidate path existed at the scanned revision.

```sh
bun tools/tool-devsync/src/scripts/historical-seed.ts
```

The seed records filename, shebang and main-entry observations. Task 1.1 owns the complete inventory of consumers, embedded bodies, command owners, replacements and verification. [Task list](tasks.md)
