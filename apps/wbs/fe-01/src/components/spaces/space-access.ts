import type { StepNodesInUseDetails } from '@wbs/contracts';

import { type CredentialRefusal } from '@/components/organization/organization-access';
import { unreachable } from '@/lib/http';

/** Every refusal word a space route answers, as `@wbs/contracts` declares them. */
export type SpaceRefusalCode =
  | 'unauthenticated'
  | 'organization_context_changed'
  | 'no_active_organization'
  | 'not_a_member'
  | 'organization_required'
  | 'forbidden'
  | 'not_found'
  | 'name_taken'
  | 'already_in_space'
  | 'virtual_space'
  | 'malformed'
  | 'insufficient_scope'
  | 'invalid_origin'
  | 'invalid_query'
  | 'invalid_body'
  | 'invalid_json'
  | 'invalid_params';

/** A space refusal retains required project-conflict and credential context. */
export type SpaceRefusal =
  | { error: SpaceRefusalCode }
  | { error: 'project_in_other_space'; spaceId: string }
  | ({ error: 'step_nodes_in_use' } & StepNodesInUseDetails)
  | CredentialRefusal;

/**
 * What a spaces page does with one refusal: replace the page with a state
 * (the page can show nothing of this organization) — a sentence, or a refused
 * credential's sign-in state — or say a sentence in place and keep what it shows.
 */
export type SpaceRefusalOutcome =
  | { kind: 'page'; text: string; detail: string }
  | { kind: 'credential'; refusal: CredentialRefusal }
  | { kind: 'message'; text: string };

/** The copy and the reach of each space refusal. */
export function spaceRefusal(refusal: SpaceRefusal): SpaceRefusalOutcome {
  switch (refusal.error) {
    case 'unauthenticated':
      return {
        kind: 'page',
        text: 'Your session ended. Sign in again.',
        detail: 'Opening the plan asks you to sign in.',
      };
    // Proof: removing this arm failed the rendered spaces withdrawal test
    // in spaces-page.test.tsx; watched 2026-10-13.
    case 'organization_context_changed':
      return {
        kind: 'page',
        text: 'Your organization changed. Reload before making another change.',
        detail: 'Reload to see the spaces in your selected organization.',
      };
    case 'no_active_organization':
      return {
        kind: 'page',
        text: 'This session has no organization.',
        detail:
          'Spaces hold an organization’s projects. This workspace has no organization, so its projects appear in All projects.',
      };
    case 'not_a_member':
      return {
        kind: 'page',
        text: 'You no longer have access to this organization.',
        detail: 'An administrator of the organization can invite you again.',
      };
    // Proof: 2026-10-12, answering the headline as page text failed `gives the
    // page up to the company sign-in when enforced SSO refuses it` and `gives
    // the space up to a fresh sign-in when the session policy refuses it`.
    case 'sso_required':
    case 'reauthentication_required':
      return { kind: 'credential', refusal };
    case 'organization_required':
      return {
        kind: 'page',
        text: 'Spaces need an organization.',
        // F-014 (UI review 2026-10-13): this said "Until this deployment has
        // one", which is an operator's word for what a reader sees as the app.
        detail:
          'Spaces hold an organization’s projects. This workspace has no organization, so its projects appear in All projects.',
      };
    case 'not_found':
      return { kind: 'message', text: 'That space or work package no longer exists.' };
    case 'forbidden':
      return { kind: 'message', text: 'Your role can read spaces but not change them.' };
    case 'name_taken':
      return { kind: 'message', text: 'Another space already has that name.' };
    case 'already_in_space':
      return { kind: 'message', text: 'That work package is already in this space.' };
    // Proof: the missing arm made "keeps the space visible and explains a project
    // already assigned elsewhere" (space-page.test.tsx) reach unreachable after409;
    // later page-retention assertions were unreached (2026-11-15).
    case 'project_in_other_space':
      return {
        kind: 'message',
        text: 'That project already belongs to another space. Remove it there before adding it here.',
      };
    // Proof: without this case SpacePage entered its error boundary. The previous Project-only wording failed the SpacesPage deletion notice.
    case 'step_nodes_in_use': {
      const examples = refusal.pairs
        .slice(0, 1)
        .map(({ name, stepId }) => ` For example, “${name}” (Step ${stepId}).`);
      return {
        kind: 'message',
        text: `This change would make ${String(refusal.count)} Step ${refusal.count === 1 ? 'node' : 'nodes'} with protected data unavailable.${examples.join('')}`,
      };
    }
    case 'virtual_space':
      return { kind: 'message', text: 'All projects cannot be changed.' };
    case 'malformed':
      return { kind: 'message', text: 'A space name needs 1 to 120 characters.' };
    case 'insufficient_scope':
      return {
        kind: 'message',
        text: 'This sign-in is read-only here. Sign in to WBS again to make changes.',
      };
    case 'invalid_origin':
    case 'invalid_query':
    case 'invalid_body':
    case 'invalid_json':
    case 'invalid_params':
      return {
        kind: 'message',
        text: 'The request could not be understood. Reload and try again.',
      };
    default:
      return unreachable(refusal);
  }
}

/** What a page shows once a refusal ends or interrupts its read. */
export type RefusedView =
  | { kind: 'refused'; message: string; detail: string }
  | { kind: 'credential'; refusal: CredentialRefusal }
  | { kind: 'failure'; message: string };

/** The view a refusal leaves: the page given up, or a sentence where the content would be. */
export function refusedView(outcome: SpaceRefusalOutcome): RefusedView {
  switch (outcome.kind) {
    case 'page':
      return { kind: 'refused', message: outcome.text, detail: outcome.detail };
    case 'credential':
      return { kind: 'credential', refusal: outcome.refusal };
    case 'message':
      return { kind: 'failure', message: outcome.text };
    default:
      return unreachable(outcome);
  }
}
