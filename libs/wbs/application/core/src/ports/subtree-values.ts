import type { StepWriteOutcome } from './estimate-store';
import type { StepFactKind } from './step-catalogue';

/** Subtree refusals return only after every method-local change is rolled back. */
export type SubtreeWriteOutcome =
  | 'written'
  | {
      readonly kind: 'type_not_allowed_in_project';
      readonly workItemIds: string[];
      readonly typeIds: string[];
    }
  | {
      readonly kind: 'estimate_refused';
      readonly workItemId: string;
      readonly stepId: string;
      readonly reason: Exclude<StepWriteOutcome, 'written'>;
    }
  | {
      readonly kind: 'point_refused';
      readonly fact: Extract<StepFactKind, 'actual' | 'progress' | 'measure'>;
      readonly workItemId: string;
      readonly stepId: string;
      readonly reason: Exclude<StepWriteOutcome, 'written'>;
    };
