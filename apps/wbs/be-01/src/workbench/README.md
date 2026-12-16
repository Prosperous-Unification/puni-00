# Workbench decisions API

Point `WBS_WORKBENCH_RECORDS_DIR` at an isolated, writable bare Git repository with
an existing branch. `WBS_WORKBENCH_RECORDS_BRANCH` defaults to `main`. Start be-01
with Git available on its PATH and use an activated WBS organization. Workflow
producers publish to this same repository and branch. The mounted contract is
available at `/api/openapi.json`.

| Operation                                          | Request                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| List my pending decisions                          | `GET /api/workbench/decisions`                                              |
| Read a pending or answered decision                | `GET /api/workbench/decisions/{id}`                                         |
| Read an artifact for the reviewed decision version | `GET /api/workbench/decisions/{id}/{requestVersion}/artifacts/{artifactId}` |
| Answer a decision                                  | `POST /api/workbench/decisions/{id}/answer`                                 |

Use the WBS session for the selected organization. The recorded assignee is the
only member who can answer, using a credential with write scope. Send the usual
WBS organization expectation with `requestVersion` from the decision read, a
client-generated `submissionId`, the chosen `optionId), and `rationale`. Preserve
the same submission fields across a retry. A 409 means the request changed or
another answer won. Fetch the decision again before taking further action.

A producer files `dash/workbench/requests/{id}.json` on the configured branch.
The request's `organizationId` and `assigneeId` refer to the WBS organization and
account. The request controls which artifacts the assignee can open. Publishers
share only artifacts that the assignee may read. Each artifact references a
regular UTF-8 file up to 4 MiB in an ancestor commit on this branch. A workflow can file a
diff or a check report as a text artifact in Git before requesting a decision.
The API returns its text for rendering inside PUNI.

```json
{
  "version": 1,
  "id": "import-scope",
  "organizationId": "wbs-organization-id",
  "assigneeId": "wbs-account-id",
  "title": "Choose import scope",
  "whyNow": "The build is waiting on scope.",
  "impact": "Two implementation Steps depend on this choice.",
  "options": [
    { "id": "all", "label": "All records" },
    { "id": "recent", "label": "Recent records" }
  ],
  "artifacts": [
    {
      "id": "plan",
      "title": "Import plan",
      "commit": "1111111111111111111111111111111111111111",
      "path": "nav/plans/030-in-progress/import.md",
      "format": "markdown"
    }
  ]
}
```

The API commits an accepted answer at `dash/workbench/answers/{id}.json`, with the
authenticated author and request blob ID in the record. A runner can read both
files from one branch snapshot and use the decision ID and request blob ID to
identify the accepted answer. Update a pending request to make older submissions
stale. File a new decision ID for a new candidate after an answer.
