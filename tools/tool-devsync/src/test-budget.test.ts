import { describe, expect, test } from 'bun:test';

import { chooseTestBudget } from './test-budget';

describe('minimum test budget in seconds', () => {
  test('uses the slower of the idle and loaded constraints, rounded up to a listed target step', () => {
    expect(chooseTestBudget({ idle: 0, loaded: 0 })).toBe(10);
    expect(chooseTestBudget({ idle: 10, loaded: 0 })).toBe(30);
    expect(chooseTestBudget({ idle: 10.1, loaded: 1 })).toBe(60);
    expect(chooseTestBudget({ idle: 0, loaded: 20 })).toBe(30);
    expect(chooseTestBudget({ idle: 0, loaded: 20.1 })).toBe(60);
  });

  test('uses the expired allowance when the loaded observation was cut short', () => {
    expect(chooseTestBudget({ idle: 4.8, expired: 20 })).toBe(45);
    expect(chooseTestBudget({ idle: 17.2, expired: 30 })).toBe(60);
    expect(chooseTestBudget({ idle: 132, expired: 180 })).toBe(420);
    expect(chooseTestBudget({ idle: 10.1, expired: 10 })).toBe(45);
  });

  test('refuses invalid samples and an observation beyond the largest listed step', () => {
    for (const timing of [
      { idle: -1, loaded: 0 },
      { idle: 0, loaded: Number.NaN },
      { idle: Number.POSITIVE_INFINITY, expired: 5 },
      { idle: 2, expired: 0 },
      { idle: 1, loaded: 40.1 },
      { idle: 141, expired: 180 },
    ])
      expect(() => chooseTestBudget(timing)).toThrow();
  });
});

test('reproduces each September 2026 assignment, including the shared frontend budget', async () => {
  const text = await Bun.file(
    new URL('../fixtures/test-budgets-2026-09-27.tsv', import.meta.url),
  ).text();
  // Proof: changing the published 1.8 s observation to 1.9 s kept every rounded assignment green.
  expect(new Bun.CryptoHasher('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex')).toBe(
    'b52e4a58a01d28f40be3bf32e3dc3e42ba0b7e74c84fc2b4751dfbbe53db24fd',
  );
  const [header, ...rows] = text.trimEnd().split(/\r?\n/);
  expect(header).toBe('project\tsuite\tidle_seconds\tloaded_seconds\tassigned_seconds');
  expect(rows).toHaveLength(37);
  const grouped = new Map<string, { suite: string; minimum: number; assigned: number }[]>();
  for (const line of rows) {
    const fields = line.split('\t');
    expect(fields).toHaveLength(5);
    const [project, suite, idle, loaded, assigned] = fields;
    expect([project, suite, idle, loaded, assigned].every(Boolean)).toBe(true);
    const group = grouped.get(project) ?? [];
    expect(group.some((entry) => entry.suite === suite)).toBe(false);
    group.push({
      suite,
      minimum: chooseTestBudget({ idle: Number(idle), loaded: Number(loaded) }),
      assigned: Number(assigned),
    });
    grouped.set(project, group);
  }
  expect(grouped.size).toBe(35);
  for (const suites of grouped.values()) {
    const minimum = Math.max(...suites.map((entry) => entry.minimum));
    for (const { assigned } of suites) expect(assigned).toBe(minimum);
  }
});
