## ADDED Requirements

### Requirement: A claimed step shows its holder beside its assignee

For each visible step claim, fe-01 SHALL show the holder's chip beside the folded assignee slot
or after the unfolded picker in the by column. Shape and colour distinguish it from the
assignee. The chip has no action or tab stop. Only columns with a drawn claim reserve space.

#### Scenario: A claimed step beside an assignee

- **WHEN** `ada` is assigned `Impl` of `080.25` and `codex` holds a claim on it
- **THEN** the folded `Impl` cell shows `ada`'s assignee initials and a claim chip with
  `codex`'s initials

#### Scenario: An unclaimed plan is unchanged

- **WHEN** no claim is held in the project
- **THEN** no step cell reserves a claim slot and the table's column widths equal today's

### Requirement: A claim's card and accessible name say it in full

The hover card and chip's accessible name SHALL identify the holder, claim instant, run if
present, delegated parent holder and number, and lease state.

#### Scenario: Holder and run in the card

- **WHEN** `codex` holds `Impl` of `080.25` under run `r-7`
- **THEN** the `Impl` card names `codex`, the run `r-7` and the claim instant

#### Scenario: A delegated claim names its parent

- **WHEN** `claire` holds a subtree claim on `080` and her subagent holds `Impl` of `080.25`
  under it
- **THEN** the `Impl` card says the claim is under `claire`'s claim on `080`

### Requirement: A subtree claim shows on its own row

A subtree claim SHALL appear after the name on its own row. Hidden claims and descendants'
inherited scope add no chip.

#### Scenario: A superagent's subtree

- **WHEN** `claire` holds a subtree claim on `080`
- **THEN** the `080` row's Name cell shows `claire`'s chip and `080.25` shows none for it

### Requirement: A lease's remaining time is counted on the server's clock

Lease displays SHALL use server `readAt` plus elapsed monotonic time since installation.
The unfolded chip, Name chip, card and Claims sheet show whole minutes rounded down, with a
distinct under-one-minute state (`<1m` on chips). Unleased claims show no time.

#### Scenario: Remaining minutes from the server's clock

- **WHEN** a claims read says `readAt` T and a lease ending at T + 14.5 min, and the browser's
  clock is an hour ahead
- **THEN** the chip reads `14m`, and two minutes later `12m`

#### Scenario: A renewal moves the display

- **WHEN** the chip reads `3m` and `claims_changed` arrives after a heartbeat
- **THEN** after the covering claims read installs the chip reads `14m`

#### Scenario: A human claim shows no time

- **WHEN** the claim's `leaseExpiresAt` is null
- **THEN** the chip and card show no lease text

### Requirement: An ended lease reads releasing

Expired and revoked claims SHALL read **releasing** until absent from the claims read.
The card distinguishes expiry from credential revocation.

#### Scenario: An expired lease reads releasing

- **WHEN** the installed read's lease end passes before the sweep's announcement arrives
- **THEN** the chip reads releasing and its card says the lease expired

#### Scenario: A revoked credential reads releasing

- **WHEN** the installed read lists a claim with `leaseRevokedAt` set
- **THEN** the chip reads releasing and its card says the credential was revoked

### Requirement: Lease text advances without a timer per chip

While visible, the plan SHALL advance all drawn live leases on one timer. Stop it when
hidden or when no live lease is drawn.

#### Scenario: No leased claim, no timer

- **WHEN** the only drawn claims carry no lease
- **THEN** no lease timer is running

### Requirement: Claims and tree may disagree for one read

The table SHALL omit claims whose work item or step is absent from its tree. The sheet lists
them by the claims read's number and name.

#### Scenario: A claim arrives before its row

- **WHEN** the claims read lists a claim on a work item the installed tree does not hold yet
- **THEN** the table draws nothing for it and the Claims sheet lists it

### Requirement: A failed claims read is visible and harmless

A failed claims read SHALL retain the last claims, or draw none on first failure. The table's
“Claims could not be read.” notice retries claims alone. The sheet renders the failure locally.
The plan remains editable, with its stale alert, optimization cue and Error Boundary unaffected.

#### Scenario: An older be-01 mid-swap

- **WHEN** the claims route answers 404 and no claims were installed
- **THEN** the table renders with no chips, the claims notice and no plan stale alert, and the
  plan stays editable

#### Scenario: The optimizer's suggestion survives a claims failure

- **GIVEN** the plan read carries an optimization whose variant would finish earlier
- **WHEN** the claims read fails
- **THEN** the cue still suggests that variant, the claims notice shows, and no plan stale alert
  shows

#### Scenario: Retrying claims reads claims alone

- **WHEN** the reader presses the claims notice's retry and the claims read succeeds
- **THEN** only the claims read runs and the notice clears

### Requirement: The Claims sheet lists who holds what

The toolbar SHALL offer the Claims sheet once a claim has appeared in this project or while
the sheet is open. Show the count only above zero. Phone users open it from Plan actions.
Group by holder, then run; show number, name, step or subtree, lease and claim instant.
The sheet offers no claim or release action.

#### Scenario: A swarm at a glance

- **WHEN** `codex` holds two steps under run `r-7` and `ada` holds one step
- **THEN** the sheet lists `ada` with one claim and `codex` with run `r-7` and two claims, and
  the toolbar button reads 3

#### Scenario: An unclaimed plan offers no Claims button

- **WHEN** no claims read has listed a claim since the project was opened
- **THEN** the toolbar draws no Claims button

#### Scenario: The last claim goes while the sheet is open

- **WHEN** the sheet is open and a claims read lists no claim
- **THEN** the sheet stays open, says no claims are held, and its button shows no number
- **AND** closing the sheet puts the focus back on its button

#### Scenario: The last claim is reaped while the sheet is closed

- **WHEN** the sweep releases the only claim held while the sheet is closed
- **THEN** the button stays with no number, and the sheet's history names the release and its
  reason

### Requirement: The Claims sheet says why claims went

The sheet SHALL read history on open and on tree changes while open. Heartbeats do not
refresh it. Show newest first with holders, items and reason. For a sweep, attribute the
release to lease expiry or credential revocation: the affected claims can have different holders.

#### Scenario: A reaped claim says why

- **WHEN** the sweep releases `codex`'s claim on `080.25` while the sheet is open
- **THEN** the claim leaves the held list and the history's newest row reads
  `A lease expired: released 1 item of codex` over `080.25`, never `codex released`

#### Scenario: A reaped subtree claim blames no delegated holder

- **WHEN** the sweep releases `lead`'s expired subtree claim on `020` with `w1`'s and `w3`'s
  claims delegated under it
- **THEN** the history's newest row reads
  `A lease expired: released 3 items of lead, w1 and w3`, and says of no holder that their
  lease expired

#### Scenario: The history cannot be read

- **WHEN** the claim history read fails
- **THEN** the held list still renders and the history section shows that it could not be read

### Requirement: Phone cards carry the same chips

Phone cards SHALL show step chips beside their assignees and subtree chips in the header,
with the table's text rules.

#### Scenario: A claimed step on a phone

- **WHEN** the plan renders as cards and `codex` holds `Impl` of `080.25`
- **THEN** `080.25`'s card shows `codex`'s chip beside the `Impl` assignee

### Requirement: Every person the plan prints reads differently

Folded assignees and claim holders SHALL have distinct marks of at most two characters per
distinct name on this plan. Preserve uncontested initials. The shortest colliding name keeps
its initials. People outside the plan do not affect its marks.

#### Scenario: Two agents of one swarm

- **WHEN** `claude-code` and `claude-code-worker` each hold a step of `020`
- **THEN** their chips read `CC` and `CW`, and `claude-code-worker` assigned to `020` reads
  `· CW`

#### Scenario: A namesake elsewhere changes nothing

- **WHEN** `Walter White` is the only `WW` this plan prints and the organization's directory holds
  other `WW`s
- **THEN** the plan prints `Walter White` as `WW`

#### Scenario: Nobody collides

- **WHEN** the plan's people are `vadym`, `Kat Nowak` and `codex`
- **THEN** they read `VA`, `KN` and `CO`, as before

### Requirement: A signed-in person claims and releases from the row menu

After the status entries, table and phone row menus SHALL offer Claim to an account bound to
exactly one human, or Release my claim when that person holds a drawn step or subtree.
Send `claimWorkItem` with person and item only, or `releaseWorkItem` for that person. Reread
tree and claims on success.

#### Scenario: A human claims an unclaimed row

- **WHEN** `dany` is bound to the signed-in account and chooses Claim on unclaimed leaf `010`
- **THEN** `claimWorkItem { workItemId: 010's id, personId: dany }` is sent, and after the
  reread `010`'s steps show `DA` chips with no lease text

#### Scenario: Releasing a subtree claim names what goes with it

- **WHEN** `dany` holds a subtree claim on `010` with two claims delegated under it
- **THEN** the menu offers `Release my claim and 2 under it`, and after it lands the toast reads
  `Released your claim and 2 under it.`

#### Scenario: A human releases their own claim

- **WHEN** `dany` holds `010` and chooses Release my claim
- **THEN** `releaseWorkItem` for `dany` is sent and `010` shows no chip

#### Scenario: An agent bound to the account is not the account

- **WHEN** `dany` and the agent `claude-code` are both bound to the signed-in account
- **THEN** Claim names `dany`

### Requirement: A refused claim names who holds what

Refusal toasts SHALL name holders and runs for `already_claimed`, `inside_subtree_claim`
and `overlaps_subtree_claim`. For exhausted resources, name each resource, units asked and free,
and holders. Explain every other claim refusal in words.

#### Scenario: Somebody else holds the row

- **WHEN** `eve` holds `020` under run `r-9` and `dany` chooses Claim
- **THEN** the toast reads `Already claimed by eve (run r-9). Nothing was changed.`

#### Scenario: A resource is short

- **WHEN** be-01 refuses `resources_exhausted` for `res-gpu`, asked 1, free 0, held by
  `claude-code-worker` under run `r-2`
- **THEN** the toast names `res-gpu`, 1 asked, 0 free and `claude-code-worker (run r-2)`

### Requirement: A Claim that cannot be taken says why

Claim SHALL stay visible but disabled on a done row or when human binding is absent, ambiguous
or unknown. Explain the reason and direct binding issues to an organization admin in the Directory.
A table without an account has no claim action.

#### Scenario: An unbound account

- **WHEN** no person is bound to the signed-in account
- **THEN** Claim is `aria-disabled` and reads `Your account is not bound to a person — an
organization admin binds it in the Directory before you can claim`, and choosing it sends
  nothing

### Requirement: An organization admin binds a person to an account in the Directory

The Directory SHALL display each person's account binding. Admins and super-admins may choose
a member or Not bound and submit a changed value via `patchPerson { accountId }` (null clears).
Members and viewers read the binding. Explain refusals.

#### Scenario: An admin binds a person

- **WHEN** an admin chooses `eve-account` for `finn` and chooses Bind
- **THEN** `patchPerson { accountId: eve's account }` is sent and the row reads `Bound to
eve-account`

#### Scenario: A member reads the binding

- **WHEN** a member opens the Directory
- **THEN** a person bound to them reads `Bound to your account`, another bound person `Bound to
another account`, and no picker is drawn

#### Scenario: The account left the organization

- **WHEN** be-01 refuses the binding `unknown_account`
- **THEN** the Directory says `That account is no longer a member of this organization. Nothing
was bound.`
