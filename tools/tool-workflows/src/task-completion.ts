import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

import { type } from 'arktype';

const concretePath = type('string').narrow(isAbsolute);
const count = type('0 <= number.integer <= 9007199254740991');
const task = type({
  description: /\S/,
  done: 'boolean',
  sourcePath: concretePath,
  line: '0 < number.integer <= 9007199254740991',
});
const formerExamples = new Map<string, ReadonlySet<string>>([
  [
    'sdd-lean',
    new Set([
      ...['1.1', '1.2', '2.1'].map(
        (id) => id + ' <!-- What changes --> — test: <!-- test that proves it -->',
      ),
      '2.2 <!-- Safety check added --> — test: <!-- positive -->; negative: <!-- fault injected, test that observed the failure -->',
    ]),
  ],
  [
    'sdd-plus-superpowers',
    new Set(['1.1', '1.2', '2.1', '2.2'].map((id) => id + ' <!-- Task description -->')),
  ],
  ['twilight-v1', new Set(['1.1 Deliver the named behavior and evidence.'])],
]);
const applyEvidence = type({
  changeDir: concretePath,
  'schemaName?': 'string',
  contextFiles: type
    .Record('string', concretePath.array())
    .narrow((paths) => !Array.isArray(paths)),
  taskTrackingConfigured: 'boolean',
  tasks: task.array(),
  progress: { total: count, complete: count, remaining: count },
  'unavailableTrackingFiles?': type({ path: concretePath, reason: /\S/ }).array(),
  state: "'ready' | 'blocked' | 'all_done'",
  instruction: 'string',
  'missingArtifacts?': 'string[]',
  'missingPrerequisites?': 'string[]',
  'warnings?': 'string[]',
});

/** Report only task evidence from the selected schema and store. Unnamed checkboxes contribute to progress. */
function reportCompletion(input: unknown, pendingOnly: boolean) {
  const { tasks, ...workflow } = applyEvidence.assert(input);
  // Proof: the former reporter accepted a copied template checkbox alongside a completed task.
  const examples = workflow.schemaName && formerExamples.get(workflow.schemaName);
  for (const { description, sourcePath, line } of tasks) {
    if (examples && examples.has(description))
      throw new Error(`${sourcePath}:${String(line)} contains an unfilled task template`);
  }
  const {
    taskTrackingConfigured,
    progress,
    unavailableTrackingFiles = [],
    state,
    missingArtifacts,
  } = workflow;
  const locations = new Set(
    tasks.map(({ sourcePath, line }) => JSON.stringify([sourcePath, line])),
  );
  if (locations.size !== tasks.length) throw new Error('Repeated source location in listed tasks');
  const incomplete = tasks.filter(({ done }) => !done);
  const { total, complete, remaining } = progress;
  if (
    remaining !== total - complete ||
    incomplete.length > remaining ||
    tasks.length - incomplete.length > complete
  ) {
    throw new Error('Listed task states and progress disagree');
  }
  if (!taskTrackingConfigured && (total > 0 || unavailableTrackingFiles.length > 0)) {
    throw new Error('Unconfigured tracking has task evidence');
  }
  const missingEvidence = unavailableTrackingFiles.length > 0 || tasks.length === 0;
  const allDone = taskTrackingConfigured && !missingEvidence && remaining === 0;
  // A missing prerequisite can block apply even when the tracked task evidence is complete.
  if (
    (missingArtifacts && missingArtifacts.length > 0 && state !== 'blocked') ||
    (state === 'all_done' && !allDone) ||
    (state === 'ready' && (allDone || (taskTrackingConfigured && tasks.length === 0)))
  ) {
    throw new Error('Apply state conflicts with task evidence');
  }
  // The apply command retains native task IDs, extension fields and source locations.
  if (pendingOnly) return { ...workflow, tasks: incomplete };
  const status = !taskTrackingConfigured
    ? 'inapplicable'
    : missingEvidence
      ? 'unverified'
      : remaining > 0
        ? 'incomplete'
        : 'complete';
  return {
    ...workflow,
    status,
    critical: {
      tasks: incomplete.map(({ description, sourcePath, line }) => ({
        description,
        sourcePath,
        line,
      })),
      withoutDescription: remaining - incomplete.length,
    },
    unavailableTrackingFiles,
  };
}

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--pending'))
    throw new Error('Usage: task-completion.ts [--pending]');
  const input: unknown = JSON.parse(readFileSync(0, 'utf8'));
  writeFileSync(1, JSON.stringify(reportCompletion(input, args[0] === '--pending')) + '\n');
} catch (error) {
  writeFileSync(
    2,
    `Invalid OpenSpec task evidence: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
