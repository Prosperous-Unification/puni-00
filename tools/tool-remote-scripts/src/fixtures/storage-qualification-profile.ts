export const storageQualificationTrial = 'storage-qualification-trial-v1';

const ordinary = { operationMs: 180_000, testMs: 180_000 } as const;
const trial = { operationMs: 420_000, testMs: 450_000 } as const;

/** Select the fixture budget for a Storage success case. The trial applies only to both environments. */
export function storageFixtureTiming(selection: string | undefined, environments: 1 | 2) {
  // Proof: removing validation let malformed selectors reach the timing assertion.
  if (selection !== undefined && selection !== storageQualificationTrial)
    throw new Error('Unknown Storage test profile');
  return selection === storageQualificationTrial && environments === 2 ? trial : ordinary;
}
