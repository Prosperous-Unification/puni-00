import { type } from 'arktype';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';

import { shellCommandBlocks } from './read-journal-command';

export const journalPath = 'openspec/changes/observability-environment-parity/verify.md';
export const revision = 'd19be768ed3abc015e376260772c3e698994952d';
const historicalUrl = `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${journalPath}?plain=1`;
const starts = new Set([
  56, 104, 175, 414, 515, 928, 1206, 1233, 1336, 1393, 1447, 1489, 1534, 1551, 1610, 1628, 1668,
  1683, 1703, 1768, 1790, 1841, 1862, 1986, 1999, 2064, 2124, 2150, 2166, 2300, 2322, 2376, 2421,
  2475, 2492, 2558, 2640, 2674, 2714, 2802, 2875, 2891, 3130, 3207, 3338, 3469, 3482, 3499, 3510,
  3564, 3662, 5844, 6079, 6122,
]);
const digest = /^[0-9a-f]{64}$/;

const perEnvironment = type({ '+': 'reject', local: digest, production: digest });
const digestGroups = type({
  '+': 'reject',
  sourceSHA256: perEnvironment,
  policySHA256: perEnvironment,
  renderedSHA256: perEnvironment,
});

interface RecordedRow {
  line: number | null;
  cells: Record<string, string>;
}

interface Excerpt {
  heading: string;
  label: string;
  url: string;
  first: number;
  last: number;
  rows: RecordedRow[];
}

function reportKind(headers: string[]) {
  const words = headers.join(' ');
  if (/sha-?256/i.test(words)) return 'file digests';
  if (/fault|guard|proof|removed refusal/i.test(words)) return 'fault observations';
  if (/command/i.test(words)) return 'command results';
  return 'test observations';
}

/** Extract complete records from the named historical revision, including the original cell spelling. */
export function journalExcerpts(source: string): Excerpt[] {
  const nodes = fromMarkdown(source, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  }).children;
  const excerpts: Excerpt[] = [];
  let heading = '';
  for (const node of nodes) {
    if (node.type === 'heading') heading = toString(node);
    const pos = node.position;
    if (!pos || !starts.has(pos.start.line)) continue;
    let kind: string;
    const rows: RecordedRow[] = [];
    if (node.type === 'table') {
      const [header, ...body] = node.children;
      const headers = header.children.map((cell) => toString(cell).trim());
      if (!body.length || new Set(headers).size !== headers.length || headers.includes(''))
        throw new Error('Invalid table header at ' + String(pos.start.line));
      kind = reportKind(headers);
      for (const row of body) {
        const line = row.position?.start.line;
        if (!line || line !== row.position?.end.line || row.children.length !== headers.length)
          throw new Error('Incomplete recorded row at ' + String(line));
        const cells: Record<string, string> = {};
        for (const [index, cell] of row.children.entries()) {
          const lo = cell.children.at(0)?.position?.start.offset;
          const hi = cell.children.at(-1)?.position?.end.offset;
          if (lo === undefined || hi === undefined)
            throw new Error('Empty cell at ' + String(line));
          if (/sha-?256/i.test(headers[index]) && !digest.test(toString(cell)))
            throw new Error('Invalid recorded digest at ' + String(line));
          cells[headers[index]] = source.slice(lo, hi);
        }
        rows.push({ line, cells });
      }
    } else if (node.type === 'code' && node.lang === 'json') {
      kind = 'digests';
      const hashes = digestGroups.assert(JSON.parse(node.value));
      for (const [name, pair] of Object.entries(hashes)) {
        for (const [environment, sha256] of Object.entries(pair)) {
          rows.push({ line: null, cells: { name, environment, sha256 } });
        }
      }
    } else
      throw new Error('Missing verification table or digest block at ' + String(pos.start.line));
    const label = `Recorded ${kind} (${String(rows.length)})`;
    const url = `${historicalUrl}#L${String(pos.start.line)}-L${String(pos.end.line)}`;
    excerpts.push({ heading, label, url, first: pos.start.line, last: pos.end.line, rows });
  }
  if (excerpts.length !== starts.size) throw new Error('Missing historical verification excerpt');
  return excerpts;
}

/** Fenced shell invocations selected in the fixed journal revision. Positions include both fences. */
export function journalCommandBlocks(source: string) {
  return shellCommandBlocks(source, 381).map(({ first, last, body }) => ({
    first,
    last,
    body,
    url: `${historicalUrl}#L${String(first)}-L${String(last)}`,
  }));
}

/** Only standalone links in their original sections count as access to the recorded evidence. */
export function journalLinks(source: string) {
  const links: { heading: string; label: string; url: string }[] = [];
  let heading = '';
  for (const node of fromMarkdown(source).children) {
    if (node.type === 'heading') heading = toString(node);
    if (node.type !== 'paragraph' || node.children.length !== 1) continue;
    const [link] = node.children;
    if (
      link.type !== 'link' ||
      !/^Recorded (?:file digests|fault observations|command results|test observations|digests) \(/.test(
        toString(link),
      )
    )
      continue;
    links.push({ heading, label: toString(link), url: link.url });
  }
  return links;
}
