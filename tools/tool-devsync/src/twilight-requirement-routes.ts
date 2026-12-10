import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { type } from '@shared/validation';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';

import { createDocumentChecks } from './current-documents';

const root = resolve(import.meta.dir, '../../..');
const catalogPath = 'docs/twilight-structure/spec.md';
const taskNumber = type('number.integer>=1');
const task = type({
  task: taskNumber,
  'note?': 'string>=1',
  'slices?': type(/^\d+\.\d+[a-z]?$/)
    .array()
    .atLeastLength(1),
}).onUndeclaredKey('reject');
const document = type({ label: 'string>=1', href: 'string>=1' }).onUndeclaredKey('reject');
const routeMap = type({
  schemaVersion: '1',
  routes: type({
    requirements: type(/^TS-\d+$/)
      .array()
      .atLeastLength(1),
    locations: taskNumber.or(task).or(document).array().atLeastLength(1),
  })
    .onUndeclaredKey('reject')
    .array(),
}).onUndeclaredKey('reject');

function readLocalLink(repository: string, source: string, href: string) {
  if (/^\w+:|^\/\/|[?\\]/.test(href)) throw new Error(`Expected a repository link: ${href}`);
  const [target, anchor, ...extra] = href.split('#');
  if (extra.length > 0) throw new Error(`Expected one repository heading: ${href}`);
  const path = target.startsWith('/')
    ? resolve(repository, target.slice(1))
    : target
      ? resolve(dirname(source), target)
      : source;
  const name = relative(repository, path);
  if (!name || name === '..' || name.startsWith('..' + sep) || isAbsolute(name))
    throw new Error(`Requirement link leaves the repository: ${href}`);
  const physical = realpathSync(path);
  const physicalName = relative(realpathSync(repository), physical);
  if (physicalName === '..' || physicalName.startsWith('..' + sep) || isAbsolute(physicalName))
    throw new Error(`Requirement link leaves the repository: ${href}`);
  return { path, name, anchor, markdown: readFileSync(physical, 'utf8') };
}

/** Resolves the published requirement routes against their catalog and current plan. */
export function readTwilightRequirementRoutes(repository = root) {
  const catalog = resolve(repository, catalogPath);
  const sections = fromMarkdown(readFileSync(catalog, 'utf8')).children;
  const start = sections.findIndex(
    (node) => node.type === 'heading' && toString(node) === 'Requirements stated by the user',
  );
  const intro = sections.at(start + 1);
  if (start < 0 || intro?.type !== 'paragraph') throw new Error('Missing product requirement list');
  const link = intro.children.find(
    (node) => node.type === 'link' && toString(node) === 'delivery location',
  );
  if (link?.type !== 'link') throw new Error('Missing delivery plan');
  const plan = readLocalLink(repository, catalog, link.url);
  const checks = createDocumentChecks(repository);
  const planNodes = fromMarkdown(plan.markdown).children;
  const routeSection = planNodes.findIndex(
    (node) => node.type === 'heading' && toString(node) === 'User requirement to delivery location',
  );
  const routeLink = planNodes.at(routeSection + 1);
  if (
    routeSection < 0 ||
    plan.anchor !== 'user-requirement-to-delivery-location' ||
    routeLink?.type !== 'paragraph' ||
    !routeLink.children.some(
      (node) => node.type === 'link' && node.url === 'requirement-routes.json',
    )
  )
    // Proof: redirecting the section link to another file made operator lookup refuse.
    throw new Error('Missing requirement routes link in the delivery plan');

  const tasks = new Map<string, string>();
  for (const node of planNodes) {
    if (node.type !== 'heading' || node.depth !== 2) continue;
    const title = toString(node);
    const number = /^Task (\d+):/.exec(title)?.[1];
    if (number === undefined) continue;
    if (tasks.has(number)) throw new Error(`Duplicate Task ${number}`);
    const [anchor] = checks.documentAnchors('## ' + title);
    tasks.set(number, anchor);
  }
  const slices = new Set(
    Array.from(plan.markdown.matchAll(/^- \[[ xX]\] (\d+\.\d+[a-z]?) /gm), ([, slice]) => slice),
  );
  const requirements = new Set<string>();
  for (const [position, node] of sections.slice(start + 2).entries()) {
    if (node.type !== 'heading') continue;
    if (node.depth <= 2) break;
    const id = toString(node);
    if (
      !/^TS-\d+$/.test(id) ||
      requirements.has(id) ||
      sections.at(position + start + 3)?.type !== 'paragraph'
    )
      throw new Error(`Invalid catalog requirement ${id}`);
    requirements.add(id);
  }

  const map = routeMap.assert(
    JSON.parse(readFileSync(resolve(dirname(plan.path), 'requirement-routes.json'), 'utf8')),
  );
  const resolved = new Map<string, string[]>();
  for (const { requirements: ids, locations } of map.routes) {
    const destinations = locations.map((location) => {
      if (typeof location === 'number' || 'task' in location) {
        const number = String(typeof location === 'number' ? location : location.task);
        const anchor = tasks.get(number);
        // Proof: routing TS-37 to Task 99 made lookup fail before printing the route.
        if (!anchor) throw new Error(`Unknown delivery Task ${number}`);
        const scope = typeof location === 'number' ? undefined : location;
        for (const slice of scope?.slices ?? []) {
          // Proof: a well-shaped but nonexistent 13.99 failed the scoped task route.
          if (!slice.startsWith(number + '.') || !slices.has(slice))
            throw new Error(`Unknown delivery slice ${slice} in Task ${number}`);
        }
        const scopes = [
          scope?.note,
          scope?.slices ? `slices ${scope.slices.join(', ')}` : undefined,
        ].filter(Boolean);
        const target = `[Task ${number}](/${plan.name}#${anchor})`;
        return scopes.length ? `${target} (${scopes.join('; ')})` : target;
      }
      const target = readLocalLink(repository, plan.path, location.href);
      // Proof: an absent phase anchor failed even though its document exists.
      if (target.anchor && !checks.documentAnchors(target.markdown).has(target.anchor))
        throw new Error(`Unknown delivery heading ${location.href}`);
      return `[${location.label}](/${target.name}${target.anchor ? '#' + target.anchor : ''})`;
    });
    for (const id of ids) {
      // Proof: duplicating TS-37 in another group made lookup refuse the duplicate.
      if (!requirements.has(id) || resolved.has(id))
        throw new Error(`Unexpected or duplicate delivery route ${id}`);
      resolved.set(id, destinations);
    }
  }
  for (const id of requirements) {
    // Proof: removing TS-37 left all other routes valid and still made lookup refuse.
    if (!resolved.has(id)) throw new Error(`Missing delivery route ${id}`);
  }
  return resolved;
}

if (import.meta.main) {
  const routes = readTwilightRequirementRoutes();
  const requested = process.argv.slice(2);
  for (const id of requested.length > 0 ? requested : routes.keys()) {
    const destinations = routes.get(id);
    if (!destinations) throw new Error(`Unknown requirement ${id}`);
    console.log(`- [${id}](/${catalogPath}#${id.toLowerCase()}) — ${destinations.join(', ')}`);
  }
}
