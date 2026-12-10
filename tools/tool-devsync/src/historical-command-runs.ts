import type { TableCell } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';

const grammar = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const count = '(?:[1-9][0-9]{0,2}(?:,[0-9]{3})+|[1-9][0-9]*)';
const passed = new RegExp(
  `^(?:exit 0|ok|pass(?:ed)?|succeeded|success|green|clean|all matched files use prettier code style!|${count} (?:pass(?:ed)?|projects? succeeded))$`,
  'i',
);
const detail = new RegExp(
  `^(?:0 (?:fail(?:ed)?|skips?|skipped|warnings?|errors?)|${count} (?:assertions?|files?|tests?|projects?|targets?|expect\\(\\) calls)|[0-9]+(?:\\.[0-9]+)? ?(?:s|ms))$`,
  'i',
);

function recordsSuccess(cell: TableCell) {
  if (cell.children.some((node) => !['text', 'inlineCode', 'strong'].includes(node.type)))
    return false;
  // Refuse nested links and rich markup even inside emphasis.
  if (
    cell.children.some(
      (node) =>
        node.type === 'strong' &&
        node.children.some((child) => child.type !== 'text' && child.type !== 'inlineCode'),
    )
  )
    return false;
  const outcome = toString(cell)
    .trim()
    .replace(/^"([^"]+)"$/, '$1')
    .replace(/\.$/, '');
  const parts = outcome.split(/[,;]\s+|\s+\/\s+|\s+across\s+|\s+in\s+/i);
  return (
    parts.some((part) => passed.test(part)) &&
    parts.every((part) => passed.test(part) || detail.test(part))
  );
}

export interface CommandRun {
  first: number;
  last: number;
  tableFirst: number;
  tableLast: number;
}

/** Adjacent literal invocations whose complete recorded outcomes report an unqualified success. */
export function historicalCommandRuns(source: string): CommandRun[] {
  const runs: CommandRun[] = [];
  const headings: string[] = [];
  for (const node of fromMarkdown(source, grammar).children) {
    if (node.type === 'heading') {
      headings.length = node.depth;
      headings[node.depth - 1] = toString(node);
    }
    if (node.type !== 'table' || !node.position) continue;
    const [header, ...rows] = node.children;
    if (
      !/^command\|(?:observed )?(?:result|outcome|output)$/i.test(
        header.children.map((cell) => toString(cell).trim()).join('|'),
      )
    )
      continue;
    if (
      headings.some((heading) =>
        /\b(?:examples?|expected|templates?|planned|proposed|future|hypothetical|to run|still required)\b/i.test(
          heading,
        ),
      )
    )
      continue;
    let run: CommandRun | undefined;
    for (const row of rows) {
      const [command, outcome] = row.children;
      const position = row.position;
      if (
        !position ||
        position.start.line !== position.end.line ||
        row.children.length !== 2 ||
        command.children.length !== 1 ||
        command.children[0].type !== 'inlineCode' ||
        /…|\.\.\./.test(command.children[0].value) ||
        !/^(?:[A-Z_][A-Z_0-9]*=[^\s]+ )*(?:bunx?|nx|git|cd|env|playwright|shellcheck|openspec|tsc|eslint|prettier|bash|python3)(?:\s|$)/.test(
          command.children[0].value,
        ) ||
        !recordsSuccess(outcome)
      ) {
        run = undefined;
        continue;
      }
      const line = position.start.line;
      if (run && run.last + 1 === line) run.last = line;
      else {
        run = {
          first: line,
          last: line,
          tableFirst: node.position.start.line,
          tableLast: node.position.end.line,
        };
        runs.push(run);
      }
    }
  }
  return runs.filter(({ first, last }) => last > first);
}
