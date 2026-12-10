import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { fromMarkdown } from 'mdast-util-from-markdown';

type Block = ReturnType<typeof fromMarkdown>['children'][number];

interface MarkdownText {
  type: string;
  value?: string;
  alt?: string | null;
  children?: readonly MarkdownText[];
}

function words(node: MarkdownText): string {
  return node.value ?? node.alt ?? node.children?.map(words).join('') ?? '';
}

/** Only top-level metadata and headings participate. Examples inside fences or quotes are inert. */
function readPage(root: string, file: string) {
  const source = readFileSync(join(root, file), 'utf8');
  const { children } = fromMarkdown(source);
  const fields = new Map<string, string>();
  const sections = new Map<string, Block[]>();
  const definitions = new Map(
    children.flatMap((node) =>
      node.type === 'definition' ? [[node.identifier, node.url] as const] : [],
    ),
  );
  let title: string | undefined;
  let body: Block[] | undefined;
  for (const node of children) {
    if (node.type === 'heading' && node.depth === 1) {
      if (title !== undefined) throw Error(file + ': duplicate title');
      title = words(node);
    } else if (node.type === 'heading' && node.depth === 2) {
      const heading = words(node);
      if (sections.has(heading)) throw Error(file + ': duplicate section ' + heading);
      body = [];
      sections.set(heading, body);
    } else if (body !== undefined) {
      body.push(node);
    } else if (node.type === 'paragraph') {
      for (const line of source
        .slice(node.position?.start.offset, node.position?.end.offset)
        .split(/\r?\n/)) {
        const match = /^([\w ]+):\s*(.*)$/.exec(line);
        if (!match) continue;
        if (fields.has(match[1])) throw Error(file + ': duplicate ' + match[1]);
        fields.set(match[1], match[2].trim());
      }
    }
  }
  if (!title) throw Error(file + ': missing title');
  const field = (name: string) => {
    const value = fields.get(name);
    if (!value) throw Error(file + ': missing ' + name);
    return value;
  };
  return { file, title, field, sections, definitions };
}

type Page = ReturnType<typeof readPage>;

function choice<T extends string>(page: Page, name: string, choices: readonly T[]): T {
  const raw = page.field(name);
  const found = choices.find((value) => value === raw);
  if (found === undefined) throw Error(page.file + ': invalid ' + name + ' ' + raw);
  return found;
}

function section(page: Page, name: string) {
  const nodes = page.sections.get(name);
  if (!nodes) throw Error(page.file + ': missing section ' + name);
  return nodes;
}

function readTicket(root: string, file: string, parent: Page) {
  const match = /^(\d{2,})-[^/]+\.md$/.exec(file);
  if (!match || !Number.isSafeInteger(Number(match[1])))
    throw Error('Invalid ticket filename: ' + file);
  const page = readPage(root, 'issues/' + file);
  const parentNode = fromMarkdown(page.field('Parent')).children.at(0);
  const parentLink = parentNode?.type === 'paragraph' ? parentNode.children[0] : undefined;
  if (
    parentLink?.type !== 'link' ||
    posix.normalize(parentLink.url) !== '../map.md' ||
    words(parentLink) !== parent.title
  )
    throw Error(file + ': inconsistent parent');
  const type = choice(page, 'Type', ['grilling', 'prototype', 'research', 'task'] as const);
  const labels = page
    .field('Labels')
    .split(/[,\s]+/)
    .filter((label) => label.startsWith('wayfinder:'));
  if (labels.length !== 1 || labels[0] !== 'wayfinder:' + type)
    throw Error(file + ': inconsistent label');
  const mode = choice(page, 'Mode', ['HITL', 'AFK'] as const);
  if (type !== 'task' && mode !== (type === 'research' ? 'AFK' : 'HITL'))
    throw Error(file + ': inconsistent mode');
  if (!section(page, 'Question').some((node) => node.type !== 'html' && words(node).trim()))
    throw Error(file + ': empty question');
  const status = choice(page, 'Status', ['open', 'claimed', 'resolved'] as const);
  const assignee = page.field('Assignee');
  if (status === 'claimed' && assignee === 'unassigned')
    throw Error(file + ': claimed without assignee');
  const raw = page.field('Blocked by');
  if (raw !== 'none' && !/^\d+(?:\s*,\s*\d+)*$/.test(raw)) throw Error(file + ': invalid blockers');
  const blockers = raw === 'none' ? [] : raw.split(',').map(Number);
  return { page, id: Number(match[1]), status, assignee, blockers };
}

function indexedTickets(map: Page, name: string): Map<string, string> {
  const indexed = new Map<string, string>();
  for (const block of section(map, name)) {
    if (block.type !== 'list') continue;
    for (const entry of block.children) {
      const first = entry.children.at(0);
      const link = first?.type === 'paragraph' ? first.children[0] : undefined;
      const url =
        link?.type === 'link'
          ? link.url
          : link?.type === 'linkReference'
            ? map.definitions.get(link.identifier)
            : undefined;
      const path = url ? posix.normalize(url.split('#')[0]) : undefined;
      if (!link || !path?.startsWith('issues/')) {
        if (name === 'Decisions so far') throw Error('Expected a named ticket link in ' + name);
        continue;
      }
      const gist = first?.type === 'paragraph' ? first.children.slice(1).map(words).join('') : '';
      if (!gist.replace(/^[\s:–—-]+/, '').trim()) throw Error(name + ': missing gist for ' + path);
      if (indexed.has(path)) throw Error(name + ': duplicate ticket ' + path);
      indexed.set(path, words(link));
    }
  }
  return indexed;
}

/** Read the local tracker without claiming or modifying a ticket. */
export function readFrontier(root: string): { id: number; title: string; path: string }[] {
  const map = readPage(root, 'map.md');
  if (
    !map
      .field('Labels')
      .split(/[,\s]+/)
      .includes('wayfinder:map')
  )
    throw Error('Missing map label');
  const status = choice(map, 'Status', ['open', 'resolved'] as const);
  if (!section(map, 'Destination').some((node) => node.type !== 'html' && words(node).trim()))
    throw Error('map.md: empty destination');
  section(map, 'Notes');
  if (!map.sections.has('Deferred decisions') && !map.sections.has('Not yet specified'))
    throw Error('map.md: missing deferred or unspecified decisions section');
  const decisions = indexedTickets(map, 'Decisions so far');
  const parked = indexedTickets(map, 'Out of scope');
  const tickets = readdirSync(join(root, 'issues'))
    .filter((file) => file.endsWith('.md'))
    .map((file) => readTicket(root, file, map));
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  if (byId.size !== tickets.length) throw Error('Duplicate ticket number');
  const checked = new Set<number>();
  const visiting = new Set<number>();
  function checkDependencies(ticket: ReturnType<typeof readTicket>): void {
    if (checked.has(ticket.id)) return;
    if (visiting.has(ticket.id)) throw Error('Dependency cycle at ' + ticket.page.file);
    visiting.add(ticket.id);
    // Proof: the old documents CLI accepted blocker 99 on ticket 04. This lookup rejects it.
    for (const id of ticket.blockers) {
      const blocker = byId.get(id);
      if (!blocker) throw Error(ticket.page.file + ': unknown blocker ' + String(id));
      if (ticket.status === 'claimed' && blocker.status !== 'resolved')
        throw Error(ticket.page.file + ': claimed with an unresolved blocker ' + String(id));
      checkDependencies(blocker);
    }
    visiting.delete(ticket.id);
    checked.add(ticket.id);
  }
  for (const ticket of tickets) {
    checkDependencies(ticket);
    const { file, title } = ticket.page;
    const decisionTitle = decisions.get(file);
    const parkedTitle = parked.get(file);
    if (decisionTitle !== undefined && parkedTitle !== undefined)
      throw Error(file + ': indexed twice');
    const indexed = decisionTitle ?? parkedTitle;
    if (indexed !== undefined && indexed !== title) throw Error(file + ': index title differs');
    if (ticket.status === 'resolved') {
      if (indexed === undefined) throw Error(file + ': missing decision or scope closure');
      if (
        decisionTitle !== undefined &&
        !section(ticket.page, 'Answer').some((node) => node.type !== 'html' && words(node).trim())
      )
        throw Error(file + ': empty answer');
    } else if (indexed !== undefined || status === 'resolved') {
      throw Error(file + ': unfinished ticket on resolved map or in closed index');
    }
    decisions.delete(file);
    parked.delete(file);
  }
  if (decisions.size || parked.size)
    throw Error('Unknown indexed ticket: ' + [...decisions.keys(), ...parked.keys()].join(', '));
  return tickets
    .filter(
      (ticket) =>
        ticket.status === 'open' &&
        ticket.assignee === 'unassigned' &&
        ticket.blockers.every((id) => byId.get(id)?.status === 'resolved'),
    )
    .sort((first, second) => first.id - second.id)
    .map(({ id, page }) => ({ id, title: page.title, path: page.file }));
}

if (import.meta.main) {
  const [root, ...extra] = process.argv.slice(2);
  if (!root || extra.length)
    throw Error('Usage: bun tools/tool-devsync/src/wayfinder.ts TRACKER_DIRECTORY');
  console.log(JSON.stringify(readFrontier(root)));
}
