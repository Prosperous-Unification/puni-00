import type { PhrasingContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function prose(node: PhrasingContent): string {
  if (node.type === 'html') return node.value.replace(/<!--[\s\S]*?(?:-->|$)/g, '').trim();
  if (node.type === 'inlineCode') return 'code';
  if (node.type === 'link' || node.type === 'linkReference') {
    const label = toString(node);
    return /[.!?](?:\s|$)/.test(label) ? label : '\uFFFC';
  }
  if (node.type === 'break') return ' ';
  return 'children' in node ? node.children.map(prose).join('') : toString(node);
}

function countSentences(text: string): number {
  const normalized = text
    .replace(/[\s\uFFFC·]+$/u, '')
    .replace(/\b(?:e\.g\.|i\.e\.|Mr\.|Mrs\.|Ms\.|Dr\.)\s+/g, 'example ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...sentences.segment(normalized)].length;
}

/** Checks the active glossary declarations, with each definition ending at its aliases or the next entry. */
export function inspectGlossary(
  path: string,
  source: string,
): { terms: Set<string>; issues: string[] } {
  const terms = new Set<string>();
  const failures: string[] = [];
  const declarations = new Map<string, number>();
  const lines = source.split('\n');
  let heading = '';
  let exampleDepth = 0;
  let inIntroduction = false;
  let hasTitle = false;
  let hasLanguage = false;
  const introduction: string[] = [];
  let entry: { term: string; line: number; text: string } | undefined;
  function finish(hasBlockDefinition = false) {
    if (!entry) return;
    const body = entry.text.replace(/^\s*:\s*/, '').trim();
    // Proof: the documents CLI accepted four terms ending at aliases, a comment, the next term and EOF.
    if (!body && !hasBlockDefinition)
      failures.push(
        `${path}:${String(entry.line)}: glossary term "${entry.term}" has no definition`,
      );
    const count = countSentences(body);
    // Proof: without this check the documents CLI accepted a third sentence in a second paragraph.
    if (count > 2)
      failures.push(
        `${path}:${String(entry.line)}: glossary term "${entry.term}" has ${String(count)} sentences (maximum 2)`,
      );
    entry = undefined;
  }
  for (const node of fromMarkdown(source).children) {
    if (node.type === 'html' && !prose(node)) continue;
    if (node.type !== 'paragraph')
      finish(
        ['list', 'blockquote', 'code', 'html'].includes(node.type) &&
          Boolean(toString(node).trim()),
      );
    if (node.type === 'heading') {
      declarations.clear();
      heading = toString(node);
      inIntroduction = !hasTitle && node.depth === 1;
      if (inIntroduction) hasTitle = true;
      if (node.depth === 2 && heading === 'Language') hasLanguage = true;
      if (node.depth <= exampleDepth) exampleDepth = 0;
      if (!exampleDepth && /^examples?$/i.test(heading)) exampleDepth = node.depth;
    }
    if (exampleDepth || node.type !== 'paragraph') continue;
    if (inIntroduction) introduction.push(node.children.map(prose).join(''));
    if (entry) entry.text += ' ';
    for (const [index, child] of node.children.entries()) {
      const after = node.children.at(index + 1);
      const start = child.position?.start;
      const lineStart = start && !lines[start.line - 1].slice(0, start.column - 1).trim();
      if (
        lineStart &&
        child.type === 'emphasis' &&
        toString(child) === 'Avoid' &&
        after?.type === 'text' &&
        after.value.startsWith(':')
      ) {
        finish();
      } else if (
        lineStart &&
        child.type === 'strong' &&
        after?.type === 'text' &&
        /^:[ \t]*(?:\r?\n|$)/.test(after.value)
      ) {
        finish();
        const term = toString(child);
        terms.add(term);
        const first = declarations.get(term);
        if (first === undefined) declarations.set(term, start.line);
        else
          failures.push(
            `${path}:${String(start.line)}: duplicate glossary term "${term}" under "${heading}" (first at line ${String(first)})`,
          );
        entry = { term, line: start.line, text: '' };
      } else if (entry) entry.text += prose(child);
    }
  }
  finish();
  // Proof: a fenced placeholder and a later section both passed the old documents CLI as introductions.
  const length = countSentences(introduction.join(' '));
  if (length !== 1 && length !== 2)
    failures.push(
      `${path}: context introduction has ${String(length)} sentences (expected 1 or 2)`,
    );
  if (!hasLanguage) failures.push(`${path}: missing ## Language section`);
  return { terms, issues: failures };
}
