# Validate Fleet SSH inputs through one descriptor

## Why

Issue #661 identifies gaps in Fleet SSH transport loading. Mode was checked by path after reading and ownership was not checked. The jump SSH process also inherited the operator's SSH configuration. A checked path could describe a different file from the bytes parsed.

## What Changes

Validate each transport JSON and known_hosts input as a regular, current-user-owned, owner-only file before reading it through the same opened descriptor. Refuse final-component symlinks and preserve the existing typed refusal API for unreadable inputs. Close the descriptor on every success or failure. Render the inner SSH invocation with explicit -F none alongside its existing strict host-key options.

## Impact

The existing Fleet SSH transport helper and its callers retain their signatures. Symlinks and files owned by another user now refuse even if their contents are valid. Local synthetic-file and argv tests cover this behavior without a network SSH connection.

## Non-goals and Constraints

No key handling, SSH authentication, parser vocabulary, deployment or Nx target changes. The descriptor contract covers loading only; SSH subsequently reopens known_hosts by path. Parent-directory custody and later same-owner file changes are outside this slice. Reuse Dash's descriptor-opening pattern without introducing a dependency from Fleet to Dash or copying its unrelated file-size policy.
