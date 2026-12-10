# Seven historical packet readers

The seven remaining entries in the [reader inventory](plan-frontend-patch-readers.tsv) now load their positional inputs from adjacent archives. All 448 Markdown headings have the same text, depth and order. Eight frontend code references in seven files cite the packets' model or lifecycle descriptions. Their text remains at the same locations by heading.

| Packet   | Numbered patches | Mutations | Editors | Markdown bytes removed | Archive bytes |
| -------- | ---------------: | --------: | ------: | ---------------------: | ------------: |
| 050.7e2a |                6 |         0 |       0 |                 30,719 |         8,996 |
| 050.7f1  |               17 |         0 |       0 |                105,529 |        27,352 |
| 050.7j   |                9 |        23 |       2 |                122,384 |        30,720 |
| 050.7k   |                6 |        13 |       0 |                 68,185 |        16,966 |
| 050.7l   |               11 |        33 |       0 |                107,193 |        21,901 |
| 050.7m   |                6 |        13 |       0 |                 77,354 |        20,345 |
| 140.1–2  |                5 |        13 |       0 |                 48,741 |        13,976 |

The packet Markdown shrank by 560,105 bytes. The archives add 140,256 bytes and the shared reader grew by 966, saving 418,883 bytes outside this study. They contain 555,006 bytes of original machine inputs. Each [member](plan-remaining-patch-members.tsv.gz) identifies its Git blob, half-open byte interval, path, length and SHA-256.

Run `python3 experiments/instruction-audit/plan-remaining-patch-fixtures.py` from the repository root. It compares 25 original AWK sites with the documented replacements on first and repeated reads. Five packets appended duplicate diffs on retry. The native doubled first patch failed Git's applicability check on each historical preimage. All seven now restore the original bytes. Packets m and 140 and the two TypeScript editors already behaved that way. Each corrupted archive was rejected before overwriting an existing patch. The old and revised proof-record readers emitted identical records, including 35 for l and 11 for 140. Named mutation files and test-filter records have distinct cardinalities.

Six packets have initialization blocks in addition to §9.1. Executing their complete original and revised blocks produced identical stdout and files, including e2a's flat layout and j's 42- and 87-line editors. Packet f1 takes its input from §9.1 and renames the test between patches 09 and 10.

Run `python3 experiments/instruction-audit/plan-remaining-patch-rehearsal.py` with the historical Git objects, Bun on PATH and the workspace dependencies present. It replays the [reviewed shell blocks](plan-remaining-patch-rehearsals.tsv) in temporary repositories and compares stdout and changed-file hashes across all 16 modes. Packet j uses the two editors and the local Prettier. Packet f1's historical HEAD is its recorded slice-1 start. Packet k uses its planner's recorded real-base mode. Packets l, m and 140 use the recorded executor slice-1 starts in their verification journals. Packet l's earlier planning object `fbbe5eee4` was unavailable. Packet 140's negative base `f784dab3c~1` failed at Git application as recorded. These are application and final-tree rehearsals. The original product suites, network services and deployment gates were outside this replay.
