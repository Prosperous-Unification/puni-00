import { parseArgs } from 'node:util';

const targetSeconds = [10, 30, 60];
const caseSeconds = [20, 30, 45, 60, 90, 120, 180, 240, 420];

type Timing = { idle: number; loaded: number } | { idle: number; expired: number };

/** The minimum listed budget in seconds. A timed-out sample supplies the expired allowance. */
export function chooseTestBudget(timing: Timing): number {
  const expired = 'expired' in timing;
  const second = expired ? timing.expired : timing.loaded;
  if (!Number.isFinite(timing.idle) || timing.idle < 0 || !Number.isFinite(second) || second < 0)
    throw new Error('Measurements must be finite nonnegative seconds.');
  if (expired && second === 0) throw new Error('An expired allowance must be positive.');
  const minimum = Math.max(3 * timing.idle, (expired ? 2 : 1.5) * second);
  const selected = (expired ? caseSeconds : targetSeconds).find((step) => step >= minimum);
  if (selected === undefined)
    throw new Error(`No listed budget covers ${String(minimum)} seconds.`);
  return selected;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { idle: { type: 'string' }, loaded: { type: 'string' }, expired: { type: 'string' } },
    strict: true,
  });
  const { idle, loaded, expired } = values;
  if (
    !idle?.trim() ||
    (loaded !== undefined) === (expired !== undefined) ||
    !(loaded ?? expired)?.trim()
  )
    throw new Error('Supply --idle and exactly one of --loaded or --expired, in seconds.');
  const timing =
    expired === undefined
      ? { idle: Number(idle), loaded: Number(loaded) }
      : { idle: Number(idle), expired: Number(expired) };
  console.log(chooseTestBudget(timing));
}
