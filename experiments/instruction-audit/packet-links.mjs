import assert from 'node:assert/strict';
import { restoreCommandRuns } from './command-runs.mjs';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import * as prettier from 'prettier';

const root = join(import.meta.dir, '../..');
const rows = gunzipSync(readFileSync(join(import.meta.dir, 'packet-links.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const byFile = Map.groupBy(rows, (row) => row[3]);
const repairs = Map.groupBy(
  gunzipSync(readFileSync(join(import.meta.dir, 'packet-route-repairs.tsv.gz')))
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t')),
  (row) => row[3],
);
const formatted = new Set([
  'openspec/changes/test-axes/verify.md',
  'openspec/changes/track-work-delivery/verify.md',
  'openspec/changes/twilight-control-plane/tasks.md',
  'openspec/changes/wbs-permissions/design.md',
  'openspec/changes/website-production-release/verify.md',
]);

function documentNodes(source) {
  const tree = [fromMarkdown(source)];
  for (const node of tree) {
    if (node.children) tree.push(...node.children);
  }
  return tree;
}

/** Apply only the registered URL substitutions when replaying an earlier byte-for-byte edit. */
export async function withArchiveLinks(path, bytes) {
  if (!byFile.has(path) && !repairs.has(path)) return bytes;
  let source = bytes.toString();
  const links = documentNodes(source).filter((node) => node.url);
  const substitutions = [];
  for (const [, , , , line, oldUrl, newUrl] of byFile.get(path) ?? []) {
    const index = links.findIndex(
      (node) => node.position.start.line === +line && node.url === oldUrl,
    );
    assert.ok(index >= 0, path + ' is missing ' + oldUrl + ' on line ' + line);
    const [node] = links.splice(index, 1);
    const start = node.position.start.offset;
    const raw = source.slice(start, node.position.end.offset);
    const at = raw.lastIndexOf(oldUrl);
    assert.ok(at >= 0);
    substitutions.push([start + at, oldUrl, newUrl]);
  }
  for (const [at, oldUrl, newUrl] of substitutions.sort((a, b) => b[0] - a[0])) {
    assert.equal(source.slice(at, at + oldUrl.length), oldUrl);
    source = source.slice(0, at) + newUrl + source.slice(at + oldUrl.length);
  }
  if (formatted.has(path)) {
    const filepath = join(root, path);
    source = await prettier.format(source, {
      ...(await prettier.resolveConfig(filepath)),
      filepath,
    });
  }
  return withCheckoutLinks(path, source);
}

export function withCheckoutLinks(path, source) {
  if (repairs.has(path)) {
    const nodes = documentNodes(source).filter((node) => node.url);
    const replacements = repairs.get(path).map(([, , , , oldUrl, newUrl]) => {
      const index = nodes.findIndex((node) => node.type === 'link' && node.url === oldUrl);
      assert.ok(index >= 0, path + ' is missing ' + oldUrl);
      const [node] = nodes.splice(index, 1);
      const start = node.position.start.offset,
        end = node.position.end.offset;
      const raw = source.slice(start, end);
      assert.ok(raw.endsWith('](' + oldUrl + ')'));
      const label = raw.slice(1, -(oldUrl.length + 3));
      return {
        start,
        end,
        replacement: newUrl ? '[' + label + '](' + newUrl + ')' : label + ' (`' + oldUrl + '`)',
      };
    });
    for (const { start, end, replacement } of replacements.sort((a, b) => b.start - a.start))
      source = source.slice(0, start) + replacement + source.slice(end);
  }
  return Buffer.from(source);
}

if (import.meta.main) {
  let retiredLinks = 0;
  for (const path of new Set([...byFile.keys(), ...repairs.keys()])) {
    const records = byFile.get(path) ?? [];
    const current = readFileSync(join(root, path));
    const nodes = documentNodes(current.toString());
    const counts = Map.groupBy(
      nodes.filter((node) => node.url),
      (node) => node.url,
    );
    for (const [, , , , oldUrl, newUrl] of repairs.get(path) ?? []) {
      assert.ok(!counts.has(oldUrl), path + ' still links to ' + oldUrl);
      if (newUrl) assert.ok(counts.has(newUrl), path + ' is missing ' + newUrl);
      else assert.ok(current.includes(Buffer.from('`' + oldUrl + '`')), path + ' lost ' + oldUrl);
    }
    for (const [, , , , , oldUrl, newUrl, target] of records) {
      if (
        path === 'openspec/changes/cross-project-dependencies/tasks.md' &&
        newUrl === '/AGENTS.md#failure-policy-and-proofs-r5'
      ) {
        // The minimal root retired this heading. The task now sends evidence to its own report.
        retiredLinks++;
        assert.ok(!counts.has(newUrl));
        const record = counts
          .get('verify.md')
          ?.find((node) => node.identifier === 'verification record');
        assert.ok(record, path + ' lost the verification record definition');
        assert.ok(
          nodes.some(
            (node) => node.type === 'linkReference' && node.identifier === record.identifier,
          ),
        );
        assert.ok(statSync(join(root, dirname(path), record.url)).isFile());
      } else {
        assert.ok(counts.get(newUrl)?.pop(), path + ' is missing ' + newUrl);
      }
      assert.ok(statSync(join(root, target)).isFile());
      const before = posix.normalize(posix.join(dirname(path), oldUrl.split(/[?#]/, 1)[0]));
      assert.ok(before === target || before + '/README.md' === target, path);
      const after = posix.normalize(
        posix.join(
          dirname(path).replace('changes/', 'changes/archive/'),
          oldUrl.split(/[?#]/, 1)[0],
        ),
      );
      assert.notEqual(after, before);
      assert.equal(newUrl.split(/[?#]/, 1)[0], '/' + target);
      assert.equal(
        oldUrl.slice(oldUrl.split(/[?#]/, 1)[0].length),
        newUrl.slice(newUrl.split(/[?#]/, 1)[0].length),
      );
    }
    if (process.argv[2]) {
      let revised = await withArchiveLinks(path, readFileSync(join(process.argv[2], path)));
      if (path === 'openspec/changes/gantt-calendar-markers/verify.md')
        revised = Buffer.from(
          revised
            .toString()
            .replace(
              'bun openspec/changes/gantt-calendar-markers/measure-palette.ts',
              'bun libs/wbs/domain/domain/src/measure-marker-palette.ts',
            ),
        );
      assert.deepEqual(revised, await restoreCommandRuns(path, current), path);
    }
  }
  console.log({ repairedLinks: rows.length - retiredLinks, retiredLinks, documents: byFile.size });
}
