import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { fromMarkdown } from 'mdast-util-from-markdown';

export const journalRevision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const journals = new Set([
  'bound-registry-storage',
  'cross-project-dependencies',
  'share-people-across-projects',
  'test-axes',
]);

/** Select complete top-level shell fences with their original bytes and source positions. */
export function shellCommandBlocks(source: string, minimumLength: number) {
  return fromMarkdown(source).children.flatMap((node) => {
    if (
      node.type !== 'code' ||
      (node.lang !== 'sh' && node.lang !== 'bash') ||
      node.value.length < minimumLength
    )
      return [];
    const position = node.position;
    if (position?.start.offset === undefined || position.end.offset === undefined)
      throw new Error('Missing recorded shell block position');
    const body = source.slice(position.start.offset, position.end.offset);
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(body)?.[1];
    const closing = /\n {0,3}(`{3,}|~{3,})[ \t]*$/.exec(body)?.[1];
    // Proof: omitting this check included the unclosed fence in the reader's parser test.
    if (opening === undefined || !closing?.startsWith(opening)) return [];
    return [{ first: position.start.line, last: position.end.line, body, position }];
  });
}

export function recordedJournalCommands(change: string) {
  if (!journals.has(change)) throw new Error('Unknown command journal: ' + change);
  const path = `openspec/changes/${change}/verify.md`;
  const source = execFileSync('git', ['cat-file', 'blob', `${journalRevision}:${path}`], {
    cwd: join(import.meta.dir, '../../..'),
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  return shellCommandBlocks(source, 400).map((block) => ({
    ...block,
    url: `https://github.com/Prosperous-Unification/puni-00/blob/${journalRevision}/${path}?plain=1#L${String(block.first)}-L${String(block.last)}`,
  }));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const change = args.at(0);
  const range = args.at(1);
  if (
    args.length !== 2 ||
    change === undefined ||
    range === undefined ||
    !/^[1-9]\d*:[1-9]\d*$/.test(range)
  )
    throw new Error('Expected CHANGE FIRST:LAST');
  // Proof: matching only the first line let the shortened range return a successful read.
  const command = recordedJournalCommands(change).find(
    ({ first, last }) => `${String(first)}:${String(last)}` === range,
  );
  if (command === undefined) throw new Error('No complete recorded shell block at ' + range);
  writeFileSync(process.stdout.fd, command.body + '\n');
}
