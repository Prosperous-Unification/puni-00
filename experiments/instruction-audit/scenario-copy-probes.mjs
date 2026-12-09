import { Glob } from 'bun';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

import { fromMarkdown } from 'mdast-util-from-markdown';

import {
  parseDeltaSpec,
  extractRequirementsSection,
} from '../../node_modules/@fission-ai/openspec/dist/core/parsers/requirement-blocks.js';
import { buildUpdatedSpec } from '../../node_modules/@fission-ai/openspec/dist/core/specs-apply.js';

const repository = resolve(import.meta.dir, '../..');
const evidence = join(import.meta.dir, 'scenario-copy-probes.tsv.gz');
const baseline = JSON.parse(readFileSync(join(import.meta.dir, 'protocol.json'), 'utf8')).baseline;
const fileIds = new Map(
  readFileSync(join(import.meta.dir, 'files.tsv'), 'utf8')
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((row) => row[1] === 'baseline')
    .map((row) => [row[2], row[0]]),
);
const digest = (source) => createHash('sha256').update(source).digest('hex');

function scenarios(block) {
  const headings = fromMarkdown(block.raw).children.filter(
    (node) => node.type === 'heading' && node.depth <= 4,
  );
  return headings.flatMap((heading, index) => {
    const start = heading.position.start.offset;
    const end = headings[index + 1]?.position.start.offset ?? block.raw.length;
    const text = block.raw.slice(start, end).trimEnd();
    const name = /^#### Scenario: ([^\n]+)/.exec(text)?.[1];
    return name ? [{ start, end, text, name }] : [];
  });
}

async function probe(directory) {
  const sourceRoot = join(directory, 'change/specs');
  const targetRoot = join(directory, 'main');
  for (const root of [sourceRoot, targetRoot]) mkdirSync(join(root, 'sample'), { recursive: true });
  const update = {
    id: 'sample',
    sourceRoot,
    targetRoot,
    source: join(sourceRoot, 'sample/spec.md'),
    target: join(targetRoot, 'sample/spec.md'),
    exists: true,
  };
  const rows = [
    [
      'delta',
      'requirement',
      'scenario',
      'scenario_sha256',
      'canonical',
      'baseline_id',
      'start_byte',
      'end_byte',
      'outcome',
    ],
  ];
  const canonical = new Map();
  for (const path of new Glob('openspec/specs/**/spec.md').scanSync({ cwd: repository })) {
    const content = readFileSync(join(repository, path), 'utf8');
    canonical.set(path, {
      content,
      requirements: new Map(
        extractRequirementsSection(content).bodyBlocks.map((block) => [block.name, block]),
      ),
    });
  }
  for (const path of [
    ...new Glob('openspec/changes/*/specs/**/spec.md').scanSync({ cwd: repository }),
  ].sort()) {
    const main = 'openspec/specs/' + path.split('/specs/')[1];
    const spec = canonical.get(main);
    if (!spec) continue;
    let original;
    const delta = parseDeltaSpec(readFileSync(join(repository, path), 'utf8'));
    for (const block of delta.modified) {
      const current = spec.requirements.get(block.name);
      if (!current) continue;
      const prior = new Set(scenarios(current).map((entry) => entry.text));
      const copies = scenarios(block).filter((entry) => prior.has(entry.text));
      if (!copies.length) continue;
      writeFileSync(update.target, spec.content);
      const project = (body) => {
        writeFileSync(update.source, '## MODIFIED Requirements\n\n' + body.trim() + '\n');
        return buildUpdatedSpec(update, 'sample-change', { silent: true });
      };
      // Qualify the complete selected operation before attributing failure to an omitted scenario.
      let initialFailure;
      try {
        await project(block.raw);
      } catch (error) {
        initialFailure = error.message;
      }
      for (const copy of copies) {
        let outcome = 'baseline refused: ' + initialFailure;
        if (initialFailure === undefined) {
          await assert.rejects(
            project(block.raw.slice(0, copy.start) + block.raw.slice(copy.end)),
            (error) =>
              error.message.includes('current spec contains scenario(s) not present') &&
              error.message.includes('"' + copy.name + '"'),
          );
          outcome = 'omission rejected';
        }
        if (fileIds.has(path)) {
          original ??= execFileSync('git', ['show', baseline + ':' + path], {
            cwd: repository,
            maxBuffer: 16000000,
          });
        }
        const bytes = Buffer.from(copy.text);
        const start = original?.indexOf(bytes) ?? -1;
        const located = start >= 0 && original.indexOf(bytes, start + 1) === -1;
        rows.push([
          path,
          block.name,
          copy.name,
          digest(copy.text),
          main,
          ...(located
            ? [fileIds.get(path), String(start), String(start + bytes.length)]
            : ['', '', '']),
          outcome,
        ]);
      }
    }
  }
  assert(rows.length > 1, 'Expected at least one independently witnessed scenario copy');
  return (
    rows
      .map((row) =>
        row.map((field) => field.replaceAll('\t', ' ').replaceAll('\n', ' ')).join('\t'),
      )
      .join('\n') + '\n'
  );
}

const directory = mkdtempSync(join(tmpdir(), 'scenario-copy-probe-'));
try {
  const output = await probe(directory);
  if (process.argv[2] === '--write') writeFileSync(evidence, gzipSync(output));
  else if (process.argv[2] === '--verify')
    assert.equal(output, gunzipSync(readFileSync(evidence)).toString());
  else throw Error('Expected --write or --verify');
  const lines = output.trimEnd().split('\n').slice(1);
  console.log({
    comparisons: lines.length,
    omissionRejected: lines.filter((line) => line.endsWith('\tomission rejected')).length,
  });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
