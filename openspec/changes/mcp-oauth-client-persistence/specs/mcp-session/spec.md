## ADDED Requirements

### Requirement: Registered MCP clients survive a restart

mcp-01 SHALL keep every registered MCP client in the durable MCP store with its
exact redirect URIs, forwarding source, proven state and lifetimes, so a client
registered before mcp-01 restarts can authorize and exchange a code afterwards
without registering again. Lifetimes, the global and per-source registration
caps and promotion to proven SHALL hold across the restart exactly as within one
process. A malformed stored client SHALL fail the request rather than be read
as an absent client.

#### Scenario: Client registered before a deploy authorizes after it

- **GIVEN** a client registered with mcp-01 and still within its lifetime
- **WHEN** mcp-01 restarts on the same store and the client starts authorization with its `client_id`
- **THEN** authorization redirects to the provider and the resulting code exchanges for tokens

#### Scenario: Caps count clients registered before the restart

- **GIVEN** the global or per-source registration cap is reached by clients registered before a restart
- **WHEN** another client from the same source registers after the restart
- **THEN** registration answers 429 `temporarily_unavailable`, while another source can still register when the global cap allows

#### Scenario: Lifetimes continue across the restart

- **GIVEN** an unproven client whose lifetime an authorization extended before a restart, and a proven client
- **WHEN** time passes beyond the unproven absolute cap but within the proven lifetime
- **THEN** the unproven client is unknown and the proven client still authorizes

### Requirement: An unknown client is told to register again

Authorization with a `client_id` that is not registered or whose lifetime has
ended SHALL answer `400` with `error` `invalid_client` and an
`error_description` saying the client must register again, without redirecting.
Every other malformed authorization request, including a redirect URI the known
client did not register, SHALL keep answering `invalid_request`. A stored
client's redirect URI SHALL also be admissible under the current redirect
allowlist at every authorization, so a callback removed from the allowlist stops
authorizing once the release without it starts.

#### Scenario: Unknown client_id

- **GIVEN** a `client_id` this mcp-01 store never registered
- **WHEN** a well-formed authorization request names it
- **THEN** the response is 400 `invalid_client` with a re-registration `error_description` and no `Location`

#### Scenario: Unregistered redirect of a known client

- **GIVEN** a registered client
- **WHEN** authorization names a redirect URI it did not register
- **THEN** the response stays 400 `invalid_request`

#### Scenario: Stored redirect removed from the allowlist

- **GIVEN** a stored client whose registered redirect URIs include one no longer on the allowlist
- **WHEN** authorization names that redirect URI
- **THEN** the response is 400 `invalid_request`, while its still-listed redirect authorizes

### Requirement: Successful refresh renews a live proven client

When a refresh succeeds, mcp-01 SHALL extend the family's live, proven registration to at least 30 days from the refresh and SHALL preserve a later existing expiry. The token rotation, new access session and client renewal SHALL commit atomically. The family SHALL retain its existing absolute expiry. A refused refresh SHALL leave the registration's expiry unchanged.

#### Scenario: A client reauthorizes after the refresh family expires

- **GIVEN** a proven client exchanges its code on day 0 and refreshes on days 13 and 26, across a server restart
- **WHEN** the client starts interactive authorization on day 50
- **THEN** its stored registration still authorizes it through day 50, even though the original family reached its absolute expiry on day 30

#### Scenario: A storage fault prevents client renewal

- **WHEN** the store refuses the client expiry update during an otherwise valid refresh
- **THEN** the refresh fails and the original token remains usable after the fault clears

#### Scenario: A refresh request is refused

- **WHEN** a refresh token is unknown, belongs to a different client, or belongs to a revoked or expired family
- **THEN** neither the requesting client's expiry nor the family's client's expiry advances

#### Scenario: The registration has expired, disappeared or been re-admitted

- **GIVEN** an existing refresh family whose original registration has expired or been swept
- **WHEN** its client presents the refresh token
- **THEN** the refresh SHALL neither revive the expired registration nor recreate the missing row
- **AND** a public family can still refresh if otherwise eligible, while a confidential family with no live registered authentication method is refused
- **AND** if the same client identifier has since been re-admitted as an unproven registration, refreshing the old family SHALL leave that registration's expiry and proven state unchanged
