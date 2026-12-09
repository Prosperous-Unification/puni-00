import console from 'node:console';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  extractRequirementsSection,
  parseDeltaSpec,
} from '../../node_modules/@fission-ai/openspec/dist/core/parsers/requirement-blocks.js';
import { buildUpdatedSpec } from '../../node_modules/@fission-ai/openspec/dist/core/specs-apply.js';

const root = resolve(import.meta.dir, '../..');
const { baseline } = JSON.parse(readFileSync(join(import.meta.dir, 'protocol.json'), 'utf8'));
const capability = 'wbs-domain';
const path = `openspec/specs/${capability}/spec.md`;
const previous = execFileSync('git', ['show', baseline + ':' + path], {
  cwd: root,
  encoding: 'utf8',
});
const current = readFileSync(join(root, path), 'utf8');
const originalBlocks = extractRequirementsSection(previous).bodyBlocks;
const currentBlocks = extractRequirementsSection(current).bodyBlocks;
const scheduling = 'unestimated-steps-take-no-schedule-time';
const statuses = 'add-work-item-statuses';
const scratch = mkdtempSync(join(tmpdir(), 'wbs-removals-'));
const target = join(scratch, capability, 'spec.md');
mkdirSync(join(scratch, capability));

function packet(name) {
  const sourceRoot = join(root, 'openspec/changes', name, 'specs');
  const source = join(sourceRoot, capability, 'spec.md');
  return { id: capability, sourceRoot, source, targetRoot: scratch, target, exists: true };
}

async function publish(input, names) {
  let text = input;
  let removals = 0;
  for (const name of names) {
    writeFileSync(target, text);
    const { rebuilt, counts } = await buildUpdatedSpec(packet(name), name, { silent: true });
    text = rebuilt;
    removals += counts.removed;
  }
  return { text, removals };
}

try {
  for (const order of [[statuses], [scheduling], [statuses, scheduling], [scheduling, statuses]]) {
    const names = order.flatMap(
      (name) => parseDeltaSpec(readFileSync(packet(name).source, 'utf8')).removed,
    );
    const retired = originalBlocks.filter((block) => names.includes(block.name));
    assert.equal(retired.length, names.length);
    assert(!currentBlocks.some((block) => names.includes(block.name)));
    const withOriginal = await publish(
      current + '\n' + retired.map((block) => block.raw).join('\n\n'),
      order,
    );
    const afterPrune = await publish(current, order);
    assert.equal(withOriginal.removals, names.length);
    assert.equal(afterPrune.removals, 0);
    assert.equal(afterPrune.text, withOriginal.text);
    console.log(
      order.join(' + '),
      names.length,
      createHash('sha256').update(afterPrune.text).digest('hex'),
    );
  }

  const modified = parseDeltaSpec(readFileSync(packet(scheduling).source, 'utf8')).modified[0];
  const required = currentBlocks.find((block) => block.name === modified.name);
  assert(required);
  await assert.rejects(
    publish(current.replace(required.raw, ''), [scheduling]),
    /MODIFIED failed.*not found/,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
