import { Buffer } from 'node:buffer';
import { expect, test } from 'bun:test';
import { findEditEnvelopes } from './transport.mjs';

const edit = { path: 'x.ts', before: 'const s = "}";', after: 'const s = "\\\\"; // {' };
const envelope = JSON.stringify({ edits: [edit] });

test('preserves the exact complete JSON and UTF-8 offsets through wrappers, quotes and unmatched prose', () => {
  const prefix = 'Résumé ☃ { unfinished sentence\n```json\n';
  const text = prefix + envelope + '\n```\nend.';
  const [found] = findEditEnvelopes(text);
  expect(found).toEqual({
    from: Buffer.byteLength(prefix),
    to: Buffer.byteLength(prefix + envelope),
    json: envelope,
  });
  expect(Buffer.from(text).subarray(found.from, found.to).toString()).toBe(envelope);
});

test('distinguishes no complete envelope from two complete independent candidates', () => {
  expect(findEditEnvelopes(envelope.slice(0, -1))).toEqual([]);
  expect(findEditEnvelopes('{"edits":[,]}')).toEqual([]);
  expect(findEditEnvelopes('{"edits":[]}')).toEqual([]);
  expect(findEditEnvelopes('{"edits":[1],"edits":[2]}')).toEqual([]);
  expect(findEditEnvelopes('{"edits":[1],"note":"ambiguous shape"}')).toEqual([]);
  expect(findEditEnvelopes(envelope + '\n' + envelope)).toHaveLength(2);
});
