import { join } from 'node:path';

import { expect, test } from 'bun:test';

const answers = [
  {
    worker: 'a',
    interface: 'compile(plan)',
    example: 'compile(draft)',
    hides: 'Validation order',
    dependencies: 'Local validator',
    tradeoffs: 'One entry point',
  },
  {
    worker: 'b',
    interface: 'prepare(plan).publish()',
    example: 'prepare(draft).publish()',
    hides: 'Publication stages',
    dependencies: 'Publisher port',
    tradeoffs: 'More flexible retry',
  },
  {
    worker: 'c',
    interface: 'publish(plan)',
    example: 'publish(draft)',
    hides: 'Publication and retry',
    dependencies: 'Publisher client',
    tradeoffs: 'Simpler common call',
  },
];
function submit(input: string, args: string[] = []) {
  const processResult = Bun.spawnSync(
    [process.execPath, join(import.meta.dir, 'design-options.ts'), ...args],
    {
      stdin: Buffer.from(input),
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  return {
    code: processResult.exitCode,
    output: processResult.stdout.toString(),
    error: processResult.stderr.toString(),
  };
}

test('interface comparison accepts three or more complete proposals with distinct sources and interfaces', () => {
  for (const group of [
    answers,
    [...answers, { ...answers[0], worker: 'd', interface: 'stage(plan)' }],
  ]) {
    const accepted = submit(JSON.stringify(group));
    expect(accepted.code, accepted.error).toBe(0);
    expect(accepted.output.trim()).toBe(String(group.length) + ' design options verified');
  }
});

test('interface comparison refuses missing, duplicated and incomplete submissions', () => {
  const third = (proposal: Record<string, unknown>) =>
    JSON.stringify([answers[0], answers[1], proposal]);
  const invalid: [string, string][] = [
    [JSON.stringify(answers.slice(0, 2)), 'at least length 3'],
    [third({ ...answers[2], worker: ' a ' }), 'Repeated design option worker'],
    [third({ ...answers[2], interface: ' compile(plan) ' }), 'Repeated design option interface'],
    [third({ ...answers[2], example: 4 }), '[2].example'],
    ['[]', 'at least length 3'],
    ['{}', 'must be an array'],
    ['{', 'JSON Parse error'],
  ];
  for (const field of Object.keys(answers[0])) {
    invalid.push([third({ ...answers[2], [field]: '   ' }), '[2].' + field]);
    invalid.push([third({ ...answers[2], [field]: undefined }), '[2].' + field]);
  }
  for (const [input, diagnostic] of invalid) {
    const refused = submit(input);
    expect(refused.code, input).not.toBe(0);
    expect(refused.output).toBe('');
    expect(refused.error).toContain(diagnostic);
  }
});

test('the design brief exposes the same required fields that the comparison accepts', () => {
  const schema = submit('', ['--schema']);
  expect(schema.code, schema.error).toBe(0);
  expect(JSON.parse(schema.output)).toMatchObject({
    type: 'array',
    minItems: 3,
    items: { type: 'object', required: Object.keys(answers[0]).sort() },
  });
  expect(submit('', ['--schema', 'other']).code).not.toBe(0);
});
