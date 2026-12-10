## Boundary

A rerun must compare the same revisions as the original pull request run. GitHub's event payload can name an older base, and a branch can advance after the synthetic merge. Use the checked-out merge's first parent. [Resolver and identity checks](/tools/tool-git-hooks/src/hooks/pr-merge-base.ts)

## Consumers

[CI scope and runtime jobs](/.github/workflows/ci.yml) · [Corpus comparison boundary](/tools/tool-git-hooks/src/hooks/corpus-version-base.ts)

## Proof strategy

[Real Git histories and extracted workflow steps](/tools/tool-git-hooks/src/hooks/pr-merge-base.test.ts) · [Browser aggregate](/tools/tool-git-hooks/src/hooks/pixels-workflow.test.ts) · [Non-PR events](/tools/tool-git-hooks/src/hooks/corpus-version-base.test.ts)
