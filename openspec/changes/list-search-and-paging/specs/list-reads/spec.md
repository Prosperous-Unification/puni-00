## ADDED Requirements

### Requirement: The list query grammar is closed and refuses what it cannot read

A paged `GET /api/projects` or `GET /api/projects/:id/work-item-rows` SHALL reject invalid,
repeated or undeclared parameters with `400 { error: 'invalid_query' }` before paging-related
store reads. `updatedSince` is decimal epoch milliseconds. Match non-null update instants at
or after that value.

#### Scenario: a limit above the cap

The decimal limit is 1–200 and defaults to 25. Refuse `limit=201` before organization lookup.

#### Scenario: a limit of zero and a limit that is not a number

Refuse `limit=0` and `limit=ten`.

#### Scenario: a malformed cursor

Clients resume with the same endpoint's opaque `nextCursor`. Accept 1–512 base64url
characters encoding a version-1 JSON object with exactly that endpoint's keys and types.
Refuse malformed JSON, JSON null, wrong versions and missing, extra or mistyped keys.

#### Scenario: an empty search

After trimming, `q` must contain 1–200 characters. Compare the lowercased substring against
lowercased names only. Refuse `q=%20%20`.

#### Scenario: a repeated parameter

Refuse `limit=5&limit=6`.

### Requirement: Paging happens after access filtering

A paged read SHALL restrict rows to the caller's access before filtering, ordering, cutting
a page or issuing its cursor. Adding unreadable rows leaves page contents, size and continuation
unchanged. Replaying another caller's cursor still uses the current caller's access.

#### Scenario: a foreign organization's projects do not shorten a page

Among three readable projects and 30 newer foreign projects, `limit=2` returns two, then one,
then a null cursor.

### Requirement: The project list pages newest update first

Paged `GET /api/projects` SHALL return `{ projects, nextCursor }` in descending update order,
nulls last, then descending project ID. Both list modes include `updatedAt`. An issued cursor
carries the last entry's `[updatedAt, id]`. Resume strictly after it under the same filters.
Return a null cursor exactly when no matching readable project remains.

#### Scenario: the parameterless list is unchanged

Without paging parameters, return all readable projects in the account's most-recently-opened
order, then never-opened projects newest-created first. Set `nextCursor` to null.

#### Scenario: an edited work item moves its project first

Use the maximum of the project and work-item update stamps and plan-event creation stamps,
ignoring nulls. All-null yields null. Calendar marker edits do not advance it. Renaming a work
item of P after Q's update makes P first at `limit=1`.

#### Scenario: a tie is broken by id and a null instant sorts last

Given tied projects `a` and `b` and undated `c`, single-entry pages yield `b`, `a`, then
`c` with a null cursor.

#### Scenario: updatedSince is inclusive and never matches null

`updatedSince=1000` includes stamp 1000 and excludes 999 and null. Neither time nor name
filters change the cursor key.

#### Scenario: a project not yet answered is edited mid-walk

After reading stamp 3, a project moving from 1 ahead of 3 is missed. The next page returns
stamp 2 and ends. An already returned project moving ahead does not repeat. If retention
prunes its newest event, its stamp can fall behind the cursor and it can repeat. To enumerate
once, use the parameterless list or restart after edits settle.

#### Scenario: search by name

`q=ROOF` matches `Roof Repair` and `roofline`, and excludes `Garden`.

### Requirement: Work-item rows page in tree order with filters and field groups

`GET /api/projects/:id/work-item-rows` SHALL return `{ rows, nextCursor, projectRevision }`.
An absent or foreign project yields `404 { error: 'not_found' }`. Compute tree order, number,
status, dates and schedule over the whole project before filtering. At a fixed revision they
match the whole-tree read. Apply all filters with AND and preserve tree order.

#### Scenario: the outline by default

Return the first 25 rows with `WORK_ITEM_OUTLINE` and `updatedAt`. A row's update instant
is its own last write, including sibling respacing. Re-derived fields do not advance it.

#### Scenario: a walk partitions the tree once across a re-derived read

Seven items across three levels, read at `limit=3` without writes, yield every item once in
whole-tree order with matching numbers and dates. Each page resumes after the last returned
ID in the current tree, skipping rows outside the filters.

#### Scenario: a status filter with an unknown name

Accept comma-separated derived statuses. Refuse `status=in_progress,finished` with 400.

#### Scenario: a subtree to one level

`parentId` selects descendants only. For `010` at `depth=1`, return `010.1` and `010.2`,
excluding the parent and `010.1.1`.

#### Scenario: an unknown parent

A parent absent from this project yields `404 { error: 'unknown_parent' }`.

#### Scenario: a depth out of range

A decimal depth of 1–64 bounds levels below the parent, or from the top (roots at 1).
Omission is unbounded. Refuse 0 and 65 with 400.

#### Scenario: an unknown field group

Refuse `fields=notes,cost` with 400.

#### Scenario: a named group is added

Add only the comma-separated groups named from `WORK_ITEM_FIELD_GROUPS`. Every tree field
belongs to exactly one group or the outline. `fields=notes,slices` adds notes and that
item's ordered slices, leaving out schedule.

#### Scenario: siblings inserted across a page boundary

After a three-row page, insert siblings on either side of the boundary. Continue with each
later row once, including the later insertion. Skip the earlier insertion. Moving an existing
row can cause omissions or repeats. A caller needing one snapshot restarts on revision change.

#### Scenario: a stale cursor

A cursor anchored to a deleted work item yields `409 { error: 'stale_cursor' }`.

### Requirement: One work item reads in full

`GET /api/projects/:id/work-items/:workItemId` SHALL return `{ workItem, projectRevision }`.
Include every whole-tree field of the item, its own slices and `updatedAt`.

#### Scenario: one work item

The readable item matches its entry in the whole-tree read, with its own slices.

#### Scenario: a foreign project's work item

A foreign or absent project and an absent item yield the same `404 { error: 'not_found' }`.

### Requirement: The whole-tree read is unchanged and steers to the pages

`GET /api/projects/:id/work-items` SHALL preserve the whole-tree response and accept only an
optional `full=true`. Its published MCP descriptor directs callers to the page and single-item reads.

#### Scenario: the whole-tree read is unchanged

A parameterless request returns the existing whole-tree response.

#### Scenario: full=true is the same dump

The body for `full=true` matches the parameterless response byte for byte.

#### Scenario: any other query is refused

`full=false`, `full=1`, `limit=5` and repeated `full` yield `400 { error: 'invalid_query' }`.

#### Scenario: the MCP lists the two new reads

The generated whole-tree description names both tools. Each name resolves to its endpoint.
