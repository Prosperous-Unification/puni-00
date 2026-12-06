/** Names emitted by the trusted main CI workflow for complete p30 validation. */
export const FULL_VALIDATION_CHECK = 'p30 full evidence';

export function isFullValidationRun(event: string, title: string | null | undefined): boolean {
  return (
    (event === 'schedule' || event === 'workflow_dispatch') && title === 'PUNI p30 full validation'
  );
}
