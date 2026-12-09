import { deepStrictEqual, notDeepStrictEqual, rejects } from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { ChangeParser } from '../../node_modules/@fission-ai/openspec/dist/core/parsers/change-parser.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const catalog = readFileSync(new URL('proposal-files.tsv', import.meta.url), 'utf8');
const [header, ...entries] = catalog.trimEnd().split('\n');
const columns = header.split('\t');
const records = entries.map((entry) =>
  Object.fromEntries(entry.split('\t').map((field, index) => [columns[index], field])),
);
const preambleOnly = records.filter(
  (record) => record.comment_decision === 'removed authoring preamble',
);
const condensed = records.filter(
  (record) => record.comment_decision === 'condensed summary and removed cap copy',
);
const superseded = records.filter(
  (record) => record.comment_decision === 'superseded dependency strip intent',
);
const edited = [...preambleOnly, ...condensed, ...superseded];
const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const leadingComment = /^<!--[\s\S]*?-->\n(?:\n)?/;
const examples = [
  'add-button-toggles',
  'arrange-by-schedule',
  'column-widths-drag',
  'contextual-links-default',
  'name-column-drag',
  'unified-reference-cell-ux',
  'work-item-deadline',
];
const preambles = new Set(
  examples.map((change) => {
    const path = 'openspec/changes/' + change + '/proposal.md';
    const source = execFileSync('git', ['show', revision + ':' + path], {
      cwd: root,
      encoding: 'utf8',
    });
    const comment = leadingComment.exec(source);
    if (!comment) throw new Error('Missing reviewed baseline preamble in ' + path);
    return comment[0];
  }),
);
const interview = execFileSync(
  'git',
  ['show', revision + ':openspec/changes/toolchain-2026-09/proposal.md'],
  { cwd: root, encoding: 'utf8' },
);
const interviewComment = leadingComment.exec(interview)?.[0];
if (!interviewComment?.includes('Interview:') || preambles.has(interviewComment)) {
  throw new Error('The dated interview must remain outside the copied authoring comments');
}
function validate(name) {
  const cli = join(root, 'node_modules/.bin/openspec');
  const output = execFileSync(
    process.execPath,
    [cli, 'validate', name, '--type', 'change', '--json'],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
    },
  );
  const { items } = JSON.parse(output);
  if (items.length !== 1 || items[0].id !== name || !items[0].valid) {
    throw new Error('Unexpected OpenSpec validation for ' + name);
  }
  return items[0].issues.filter((issue) => issue.level === 'WARNING').length;
}
function rootedSource(markdown, path, working) {
  return markdown.replace(/\]\(((?:\.\.\/)+[^\s)]+)\)/g, (literal, link) => {
    const rooted = '](/' + posix.normalize(posix.join(dirname(path), link)) + ')';
    return working.includes(rooted) ? rooted : literal;
  });
}
let bytesRemoved = 0;
let warnings = 0;

for (const [index, record] of edited.entries()) {
  const original = execFileSync('git', ['show', revision + ':' + record.path], {
    cwd: root,
    encoding: 'utf8',
  });
  const working = readFileSync(join(root, record.path), 'utf8');
  const comment = leadingComment.exec(original);
  if (!comment) throw new Error('Missing baseline intent comment in ' + record.path);
  const summaries = /^## What Changes\n[\s\S]+?(?=^## )/m;
  const rewritten = condensed.includes(record);
  // An active proposal moves one directory deeper when OpenSpec archives it.
  // Preserve the destination identity when a second edit roots an external link.
  let preserved = rootedSource(original.slice(comment[0].length), record.path, working);
  if (comment[0] === interviewComment) {
    preserved =
      interviewComment.replace('INTENT. Hard cap: 400 words excluding these comments.\n', '') +
      preserved;
  } else if (!preambles.has(comment[0])) {
    throw new Error('Unreviewed proposal preamble in ' + record.path);
  }
  if (rewritten) {
    const summary = summaries.exec(working)?.[0];
    if (
      !summary?.trim() ||
      !summaries.test(preserved) ||
      summary === summaries.exec(preserved)?.[0]
    )
      throw new Error('Missing revised change summary in ' + record.path);
    preserved = preserved.replace(summaries, () => summary);
    const target = /\]\(([^)]+)\)/.exec(summary)?.[1];
    if (
      !target ||
      !readFileSync(
        target.startsWith('/')
          ? join(root, target.slice(1))
          : join(root, dirname(record.path), target),
      ).length
    )
      throw new Error('Missing linked owner in ' + record.path);
  }
  const updatedScope = superseded.includes(record);
  if (updatedScope) {
    const published = execFileSync('git', ['hash-object', '--stdin'], {
      cwd: root,
      input: working,
      encoding: 'utf8',
    }).trim();
    if (published !== '9f64904f1a5da5bee0d320990a1426f64b182f62')
      throw new Error('Superseding dependency strip intent differs from the reviewed text');
  } else deepStrictEqual(working, preserved, 'Unreviewed proposal edit in ' + record.path);
  const removed = Buffer.byteLength(original) - Buffer.byteLength(working);
  if (removed !== Number(record.bytes_removed) || working.trim().split(/\s+/).length > 400) {
    throw new Error('Unexpected byte count or intent length in ' + record.path);
  }
  bytesRemoved += removed;

  const folder = dirname(join(root, record.path));
  const name = basename(folder);
  const parse = (markdown) => new ChangeParser(markdown, folder).parseChangeWithDeltas(name);
  const expected = await parse(rootedSource(original, record.path, working));
  const actual = await parse(working);
  if (rewritten) {
    if (!actual.deltas.length || !actual.whatChanges || actual.whatChanges === expected.whatChanges)
      throw new Error('Missing native deltas or revised summary in ' + record.path);
    deepStrictEqual({ ...actual, whatChanges: expected.whatChanges }, expected);
  } else if (updatedScope) {
    deepStrictEqual(actual.deltas, expected.deltas);
    notDeepStrictEqual(actual.why, expected.why);
  } else deepStrictEqual(actual, expected);
  if (index === 0) {
    // Removing the required heading refuses parsing. Changing its body changes the semantic object.
    await rejects(
      parse(working.replace(/^## Why$/m, '## Missing section')),
      /must have a Why section/,
    );
    notDeepStrictEqual(
      await parse(working.replace(/^## Why$/m, '## Why\n\nInjected purpose.')),
      expected,
    );
  }

  warnings += validate(name);
}
if (preambleOnly.length !== 38 || condensed.length !== 18 || superseded.length !== 1) {
  throw new Error('Proposal preamble inventory differs from the pinned review');
}
const linkChanges = records.filter(({ comment_decision }) =>
  comment_decision.startsWith('archive-safe links'),
);
let linkWarnings = 0;
for (const record of linkChanges) {
  const name = basename(dirname(record.path));
  const folder = dirname(join(root, record.path));
  const working = readFileSync(join(root, record.path), 'utf8');
  const original = execFileSync('git', ['show', revision + ':' + record.path], {
    cwd: root,
    encoding: 'utf8',
  });
  const portable = rootedSource(original, record.path, working);
  if (record.comment_decision === 'archive-safe links') deepStrictEqual(working, portable);
  else if (record.comment_decision === 'archive-safe links and condensed intent') {
    const sections = /^## (?:Why|What Changes)\n[\s\S]*?(?=^## )/gm;
    const before = [...portable.matchAll(sections)].map((match) => match[0]);
    const after = [...working.matchAll(sections)].map((match) => match[0]);
    if (
      before.length !== 2 ||
      after.length !== 2 ||
      before.filter((section, i) => section !== after[i]).length !== 1 ||
      working.trim().split(/\s+/).length > 400
    )
      throw new Error('Expected one condensed section within the intent cap: ' + record.path);
    deepStrictEqual(working.replace(sections, ''), portable.replace(sections, ''));
  }
  const parse = (markdown) => new ChangeParser(markdown, folder).parseChangeWithDeltas(name);
  const expected = await parse(original);
  const actual = await parse(working);
  deepStrictEqual(actual.deltas, expected.deltas, record.path);
  if (Buffer.byteLength(original) - Buffer.byteLength(working) !== Number(record.bytes_removed))
    throw new Error('Unexpected proposal size change: ' + record.path);
  linkWarnings += validate(name);
}
console.log(
  JSON.stringify({
    capProposals: edited.length,
    bytesRemoved,
    warnings,
    otherLinkedProposals: linkChanges.length,
    linkWarnings,
  }),
);
