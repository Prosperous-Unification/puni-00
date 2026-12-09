import { lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOrThrow, type } from '@shared/validation';
import type { ListItem, Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString as readMarkdownText } from 'mdast-util-to-string';
import { CONTINUE, EXIT, visit } from 'unist-util-visit';

import { readProjects } from '../workspace-projects.mjs';
import { inspectGlossary } from './glossary';

const ACTIVE_PROPOSAL = /^openspec\/changes\/(?!archive\/)[^/]+\/proposal\.md$/;
const ACTIVE_PACKET_GUIDE =
  /^openspec\/changes\/(?!archive\/)[^/]+\/(?:brainstorm|design|plan|tasks|verify)\.md$/;

function isAgentReference(path: string): boolean {
  return (
    /^\.(?:agents|claude)\/skills\/.+\.md$/.test(path) ||
    // Proof: a Wayfinder ticket linked a deleted /tmp checkout and the documents CLI returned success.
    /^\.scratch\/twilight-structure\/(?:map|tracker|issues\/[^/]+)\.md$/.test(path) ||
    /^openspec\/specs\/(?:[^/]+\/)+spec\.md$/.test(path)
  );
}

const LEGACY_ROOT =
  /(?:apps\/(?:be-01|fe-01|gw-01|mcp-01|\*+|\$\{[^}]+\})|libs\/(?:auth|config|conformance|contracts|core|domain|observability|realtime|runtime-portable|solver-py|store-memory|store-sqlite|validation|\*+|\$\{[^}]+\}))(?:\/|\b)/g;

/**
 * What the three per-document checks need to run: the tracked tree and the real Nx project
 * names, plus every product those projects declare, which the alias-prefix rule reads.
 */
interface DocumentContext {
  readonly candidates: ReadonlySet<string>;
  readonly directories: ReadonlySet<string>;
  readonly projectNames: ReadonlySet<string>;
  readonly products: ReadonlySet<string>;
  readonly anchorsBySource: Map<string, Set<string>>;
}

/**
 * Bind current-document checks to one actual Git checkout, including admitted untracked
 * files. Reads, malformed exemption state, and unmerged indexes throw.
 * Existing regression tests consume the same helpers as {@link validateDocuments}.
 */
export function createDocumentChecks(repository: string) {
  const WORKSPACE = resolve(repository);
  /**
   * The one OpenSpec change whose packet is read as current prose rather than as a record of
   * what was once done. Every other unarchived packet keeps its own pre-move evidence in
   * `tasks.md` and `verify.md`, so the tree as a whole is not a source of current paths.
   */
  const ACTIVE_OPENSPEC_PACKET = 'openspec/changes/automatic-dev-solver-binding/';

  async function documentContext(
    candidates: ReadonlySet<string> = new Set(candidatePaths()),
  ): Promise<DocumentContext> {
    const projects = await readProjects(WORKSPACE);
    const directories = new Set(['.']);
    for (const path of candidates) {
      let directory = posix.dirname(path);
      while (!directories.has(directory)) {
        directories.add(directory);
        directory = posix.dirname(directory);
      }
    }
    return {
      candidates,
      directories,
      anchorsBySource: new Map(),
      projectNames: new Set(projects.map(({ name }) => name)),
      products: new Set(
        projects.flatMap(({ tags }) =>
          tags
            .filter((tag) => tag.startsWith('product:'))
            .map((tag) => tag.slice('product:'.length)),
        ),
      ),
    };
  }

  /**
   * Every check a current document has to pass, each reporting what it found in **one** document.
   * An exemption names the checks it excuses, so excusing a stale `nx` selector never also excuses
   * a pre-move path or a dead link in the same file.
   */
  const DOCUMENT_CHECKS = {
    'legacy-root': legacyRootFailures,
    'nx-selector': staleSelectorFailures,
    links: localLinkFailures,
  } as const satisfies Record<
    string,
    (path: string, context: DocumentContext) => Promise<string[]>
  >;

  type DocumentCheck = keyof typeof DOCUMENT_CHECKS;

  // DOCUMENT_CHECKS is a closed object: its keys are exactly DocumentCheck.
  const DOCUMENT_CHECK_NAMES = Object.keys(DOCUMENT_CHECKS) as DocumentCheck[];

  const CheckExemptions = type({
    expires: /^\d{4}-\d{2}-\d{2}$/,
    entries: type({
      path: 'string>0',
      reason: 'string>0',
      excuses: type
        .enumerated(...DOCUMENT_CHECK_NAMES)
        .array()
        .atLeastLength(1),
    }).array(),
  });

  /**
   * The documents exempted from named current-document checks, each with why it is frozen and which
   * checks it escapes. Malformed or absent content throws rather than silently exempting nothing —
   * an empty file would let every stale reference read as current and pass. The check names are
   * taken from {@link DOCUMENT_CHECKS}, so an unknown or empty `excuses` is refused here.
   */
  async function readCheckExemptions(): Promise<typeof CheckExemptions.infer> {
    const path = join(WORKSPACE, 'docs/findings/current-document-check-exemptions.json');
    // Proof: deleting the file failed every consumer here with `ENOENT ... open
    // '<workspace>/docs/findings/current-document-check-exemptions.json'`; replacing `entries` with
    // `{}` failed with `Validation failed: entries must be an array (was object)`; an `excuses: []`
    // failed with `value at [0].excuses must be non-empty` and an `excuses: ['nope']` with
    // `must be "legacy-root", "links" or "nx-selector" (was "nope")` (2026-09-15).
    // Proof: replacing this read/parse with empty exemptions failed four production CLI
    // regressions: absent, unreadable, malformed and unknown-check state (2026-10-22).
    return parseOrThrow(CheckExemptions, JSON.parse(await readFile(path, 'utf8')));
  }

  /** The documents whose entry excuses `check` — and no document excused only from another check. */
  async function exemptedFrom(check: DocumentCheck): Promise<Set<string>> {
    const { entries } = await readCheckExemptions();
    return new Set(
      entries.filter(({ excuses }) => excuses.includes(check)).map(({ path }) => path),
    );
  }

  /** Every tracked Markdown a reader is expected to act on today. */
  function documentCandidates(candidates: Iterable<string>): string[] {
    return [...candidates].filter(
      (path) =>
        path.endsWith('.md') &&
        (path.startsWith('docs/') ||
          !path.includes('/') ||
          path.startsWith(ACTIVE_OPENSPEC_PACKET)),
    );
  }

  /**
   * Refuse an unmerged index. `git ls-files --cached` lists a conflicted path once per stage, so
   * during a merge conflict the enumeration below reports that file two or three times and every
   * count and digest built on it is silently wrong. A half-finished merge is not a state these
   * oracles can describe, so they throw rather than count.
   *
   * @throws Error naming each unmerged path when the index holds any.
   */
  function refuseUnmergedIndex(unmergedListing: string): void {
    const paths = [
      ...new Set(
        unmergedListing
          .split('\0')
          .filter(Boolean)
          .map((entry) => entry.slice(entry.indexOf('\t') + 1)),
      ),
    ].sort();
    if (paths.length > 0) {
      throw new Error(`cannot enumerate candidate source: index is unmerged: ${paths.join(', ')}`);
    }
  }

  function readGitOutput(argv: readonly string[]): string {
    const invocation = Bun.spawnSync(['git', ...argv], {
      cwd: WORKSPACE,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    if (invocation.exitCode !== 0) {
      throw new Error(
        `cannot enumerate candidate source: ${new TextDecoder().decode(invocation.stderr)}`,
      );
    }
    return invocation.stdout.toString();
  }

  function candidatePaths(): string[] {
    // Proof: changing the unmerged probe to `ls-files --cached -z` made the legacy-occurrence
    // production path throw `cannot enumerate candidate source: index is unmerged:` followed by
    // the tracked paths; restoring the probe returned the filtered sweep to 14 pass (2026-09-21).
    refuseUnmergedIndex(readGitOutput(['ls-files', '--unmerged', '-z']));
    return readGitOutput(['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
      .split('\0')
      .filter(Boolean);
  }

  async function currentDocuments(
    rootRouterSource?: string,
    candidates = new Set(candidatePaths()),
  ): Promise<string[]> {
    const readmes = [...candidates].filter(
      (path) =>
        path.endsWith('/README.md') &&
        (path.startsWith('apps/') || path.startsWith('libs/') || path.startsWith('tools/')),
    );
    const rootRouted = (await rootRoutedDocuments(rootRouterSource, candidates)).filter((path) =>
      candidates.has(path),
    );
    return [...new Set([...documentCandidates(candidates), ...rootRouted, ...readmes])].sort();
  }

  async function legacyRootFailures(path: string): Promise<string[]> {
    const source = await readFile(join(WORKSPACE, path), 'utf8');
    return [...source.matchAll(LEGACY_ROOT)].map((match) => `${path}:${match[0]}`);
  }

  async function staleSelectorFailures(path: string, context: DocumentContext): Promise<string[]> {
    const failures: string[] = [];
    const lines = (await readFile(join(WORKSPACE, path), 'utf8')).split('\n');
    for (const [offset, line] of lines.entries()) {
      if (line.includes('historical path)')) continue;
      const commandSelectors = [
        ...line.matchAll(/\bnx run ([a-z0-9-]+):/g),
        ...line.matchAll(/\bnx (?:test|lint|build|typecheck) ([a-z0-9-]+)/g),
      ];
      for (const match of commandSelectors) {
        if (!context.projectNames.has(match[1])) {
          failures.push(`${path}:${String(offset + 1)}:${match[1]}`);
        }
      }
    }
    return failures;
  }

  async function rootRoutedDocuments(
    rootRouterSource?: string,
    candidates = new Set(candidatePaths()),
  ): Promise<string[]> {
    const source = rootRouterSource ?? (await readFile(join(WORKSPACE, 'LLM_README.md'), 'utf8'));
    const destinations = [
      ...localMarkdownDestinations(source),
      ...[...source.matchAll(/`([^`\s]+\.md)`/g)].map((match) => match[1]),
    ];
    const routed: string[] = [];
    for (const destination of destinations) {
      const path = decodeURIComponent(destination.split(/[?#]/, 1)[0]).replace(/^\//, '');
      const isExplicitRoute =
        !/[{}*?[\]]/.test(path) &&
        (/^(?:apps|docs|libs|openspec|tools)\//.test(path) ||
          path === 'AGENTS.md' ||
          path === 'HUMAN_README.md');
      if (!isExplicitRoute) continue;
      const candidate = candidates.has(`${path}/README.md`) ? `${path}/README.md` : path;
      if (candidate.endsWith('.md')) routed.push(candidate);
    }
    return [...new Set(routed)].sort();
  }

  function localMarkdownDestinations(source: string, parseExamples = false): string[] {
    const destinations: string[] = [];
    if (parseExamples) {
      // Templates and specifications can show fictional links inside Markdown examples.
      const nodes = fromMarkdown(source).children;
      for (const node of nodes) {
        if ('url' in node) destinations.push(node.url);
        if ('children' in node) nodes.push(...node.children);
      }
    } else {
      for (const match of source.matchAll(/!?\[[^\]]*\]\((<[^>]+>|[^\s)]+)(?:\s+[^)]*)?\)/g)) {
        destinations.push(match[1].replace(/^<|>$/g, ''));
      }
      for (const match of source.matchAll(/^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/gm)) {
        destinations.push(match[1].replace(/^<|>$/g, ''));
      }
    }
    return destinations.filter(
      (destination) => !/^[a-z][a-z0-9+.-]*:/i.test(destination) && !destination.startsWith('//'),
    );
  }

  function documentAnchors(source: string): Set<string> {
    const anchors = new Set<string>();
    const collisions = new Map<string, number>();
    function collect(node: Nodes): void {
      if (node.type === 'html') {
        for (const match of node.value
          .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
          .matchAll(/<[a-z][a-z0-9-]*\s+[^>]*?\b(?:id|name)=["']([^"']+)["'][^>]*>/gi))
          anchors.add(match[1]);
      }
      if (node.type !== 'heading') {
        if ('children' in node) for (const child of node.children) collect(child);
        return;
      }
      // Proof: scanning raw lines accepted both anchors inside a fenced sample and rejected a Setext heading.
      const visible = readMarkdownText(node, { includeHtml: false })
        .replace(/[`*_~]/g, '')
        .toLocaleLowerCase('en-US');
      const base = visible
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .trim()
        // GitHub replaces each space with its own hyphen, so `F8 — Build` is `f8--build`.
        // Proof: collapsing runs with `\s+` reported docs/infra/deployment.md's GitHub-valid
        // `#f8--build-the-wbs-kubernetes-release-transaction` link absent, and excused three dated
        // docs whose links were already GitHub-valid (2026-09-18).
        .replace(/\s/g, '-');
      const collision = collisions.get(base) ?? 0;
      collisions.set(base, collision + 1);
      anchors.add(collision === 0 ? base : `${base}-${String(collision)}`);
      for (const child of node.children) collect(child);
    }
    collect(fromMarkdown(source));
    return anchors;
  }

  async function localLinkFailures(
    sourcePath: string,
    context: DocumentContext,
    mode: 'current' | 'relocation' = 'current',
  ): Promise<string[]> {
    const { candidates } = context;
    const failures: string[] = [];
    const source = await readFile(join(WORKSPACE, sourcePath), 'utf8');
    const proposal = ACTIVE_PROPOSAL.test(sourcePath);
    const movesWithPacket =
      proposal || (mode === 'relocation' && ACTIVE_PACKET_GUIDE.test(sourcePath));
    const parseExamples = mode === 'relocation' || proposal || isAgentReference(sourcePath);
    for (const destination of localMarkdownDestinations(source, parseExamples)) {
      const hashAt = destination.indexOf('#');
      const encodedPath = hashAt === -1 ? destination : destination.slice(0, hashAt);
      const encodedAnchor = hashAt === -1 ? '' : destination.slice(hashAt + 1);
      const decodedPath = decodeURIComponent(encodedPath.split('?', 1)[0]);
      let targetPath =
        decodedPath.length === 0
          ? sourcePath
          : decodedPath.startsWith('/')
            ? posix.normalize(decodedPath.slice(1))
            : posix.normalize(posix.join(posix.dirname(sourcePath), decodedPath));
      targetPath = targetPath.replace(/\/$/, '');
      if (!candidates.has(targetPath) && candidates.has(`${targetPath}/README.md`)) {
        targetPath = `${targetPath}/README.md`;
      }
      // Top-level guides move with their packet. A delta can also be copied into the main specs.
      const packet = posix.dirname(sourcePath);
      const sibling = movesWithPacket && targetPath.startsWith(packet + '/');
      const rooted = decodedPath.startsWith('/');
      const exitsPacket = posix.normalize(decodedPath).split('/')[0] === '..';
      let portable: string | undefined;
      if (sibling && (rooted || exitsPacket)) portable = posix.relative(packet, targetPath);
      else if (
        !rooted &&
        !sibling &&
        (movesWithPacket || (mode === 'relocation' && !targetPath.startsWith('openspec/changes/')))
      )
        portable = '/' + targetPath;
      const present = candidates.has(targetPath) || context.directories.has(targetPath);
      if (decodedPath && portable && present) {
        const suffix = destination.slice(encodedPath.split('?', 1)[0].length);
        failures.push(
          `${sourcePath} -> ${destination} (after archive use ${portable.split('/').map(encodeURIComponent).join('/')}${suffix})`,
        );
      }
      // Proof: the CLI verified four live packet documents with absent files and headings.
      if (!present) {
        failures.push(`${sourcePath} -> ${destination} (absent ${targetPath})`);
        continue;
      }
      if (encodedAnchor.length === 0 || !targetPath.endsWith('.md')) continue;
      let anchors = context.anchorsBySource.get(targetPath);
      if (!anchors) {
        anchors = documentAnchors(await readFile(join(WORKSPACE, targetPath), 'utf8'));
        context.anchorsBySource.set(targetPath, anchors);
      }
      const anchor = decodeURIComponent(encodedAnchor);
      if (!anchors.has(anchor))
        failures.push(`${sourcePath} -> ${destination} (absent #${anchor})`);
    }
    return failures;
  }

  /** Every failure `check` finds across the current documents it is not excused from. */
  async function currentDocumentFailures(
    check: DocumentCheck,
    context: DocumentContext,
    rootRouterSource?: string,
  ): Promise<string[]> {
    const exempted = await exemptedFrom(check);
    const failures: string[] = [];
    for (const path of await currentDocuments(rootRouterSource, new Set(context.candidates))) {
      if (exempted.has(path)) continue;
      failures.push(...(await DOCUMENT_CHECKS[check](path, context)));
    }
    return failures;
  }

  async function checkSkillDirectory(
    alias: string,
    candidates: ReadonlySet<string>,
  ): Promise<void> {
    const directory = join(WORKSPACE, alias);
    if (!(await lstat(directory)).isSymbolicLink()) return;
    const target = await readlink(directory);
    if (posix.isAbsolute(target))
      throw Error(alias + ': skill directory needs a repository-relative link');
    const entry = alias + '/SKILL.md';
    const actual = await realpath(join(WORKSPACE, entry));
    const installed = relative(await realpath(WORKSPACE), actual);
    // Proof: the documents CLI accepted a published directory containing only a companion guide.
    if (!candidates.has(installed) || !(await lstat(actual)).isFile())
      throw Error(entry + ': skill entry point is not a repository file');
    const owner = '.agents/skills/' + posix.basename(alias) + '/SKILL.md';
    // Proof: redirecting a published alias to another valid skill failed the ownership comparison.
    if (candidates.has(owner) && actual !== (await realpath(join(WORKSPACE, owner))))
      throw Error(entry + ' -> ' + installed + ' (expected ' + owner + ')');
  }

  async function currentDocumentLinkFailures(
    rootRouterSource?: string,
    candidates = new Set(candidatePaths()),
  ): Promise<string[]> {
    const failures: string[] = [];
    for (const routedPath of await rootRoutedDocuments(rootRouterSource, candidates)) {
      if (!candidates.has(routedPath)) {
        failures.push(`LLM_README.md -> ${routedPath} (absent ${routedPath})`);
      }
    }
    const context = await documentContext(candidates);
    failures.push(...(await currentDocumentFailures('links', context, rootRouterSource)));
    // Proof: omitting skill paths made the CLI verify a broken architecture-to-domain-model link.
    for (const path of candidates) {
      if (/^\.claude\/skills\/[^/]+$/.test(path) && !path.endsWith('.md'))
        await checkSkillDirectory(path, candidates);
      // Proof: the CLI reported success for a live contract naming a missing implementation file.
      // Proof: the CLI accepted a proposal with a broken sibling anchor and a test link broken by archive.
      if (isAgentReference(path) || ACTIVE_PROPOSAL.test(path))
        failures.push(...(await localLinkFailures(path, context)));
      // Proof: the CLI accepted all fifteen links that changed target when the fixture moved.
      else if (
        ACTIVE_PACKET_GUIDE.test(path) ||
        /^openspec\/changes\/(?!archive\/)[^/]+\/specs\/.+\/spec\.md$/.test(path)
      )
        failures.push(...(await localLinkFailures(path, context, 'relocation')));
    }
    return [...new Set(failures)];
  }

  /** The first local glossary link in a context's description can include Markdown emphasis. */
  function contextGlossary(entry: ListItem, references: ReadonlyMap<string, string>) {
    const paragraph = entry.children.at(0);
    let glossary: { path: string; destination: string } | undefined;
    if (paragraph?.type === 'paragraph') {
      visit(paragraph, (node) => {
        const destination =
          node.type === 'linkReference'
            ? references.get(node.identifier)
            : node.type === 'link'
              ? node.url
              : undefined;
        if (!destination || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(destination)) return CONTINUE;
        const path = posix.normalize(
          decodeURIComponent(destination.split(/[?#]/, 1)[0]).replace(/^\//, ''),
        );
        if (posix.basename(path) === 'CONTEXT.md') {
          glossary = { path, destination };
          return EXIT;
        }
        return CONTINUE;
      });
    }
    // Proof: the documents CLI reported success for a context entry without a glossary link.
    if (!glossary)
      throw Error(
        `CONTEXT-MAP.md:${String(entry.position?.start.line)}: context has no local CONTEXT.md link`,
      );
    return glossary;
  }

  /** The context map's named glossaries, or the root glossary for a single context. */
  async function glossaryPaths(candidates: ReadonlySet<string>): Promise<Set<string>> {
    const paths = new Set<string>();
    if (candidates.has('CONTEXT-MAP.md')) {
      const map = fromMarkdown(await readFile(join(WORKSPACE, 'CONTEXT-MAP.md'), 'utf8'));
      const references = new Map<string, string>();
      visit(map, 'definition', (node) => {
        if (!references.has(node.identifier)) references.set(node.identifier, node.url);
      });
      let section = '';
      let hasRelationships = false;
      for (const node of map.children) {
        if (node.type === 'heading' && node.depth <= 2) {
          section = node.depth === 2 ? readMarkdownText(node) : '';
        }
        if (
          section === 'Relationships' &&
          node.type !== 'heading' &&
          readMarkdownText(node, { includeHtml: false }).trim()
        )
          hasRelationships = true;
        if (section !== 'Contexts' || node.type !== 'list') continue;
        for (const entry of node.children) {
          const { path, destination } = contextGlossary(entry, references);
          // Proof: redirecting the same map entry to a missing glossary previously passed validation.
          if (!candidates.has(path))
            throw Error(`CONTEXT-MAP.md -> ${destination} (absent ${path})`);
          paths.add(path);
        }
      }
      if (paths.size === 0) throw Error('CONTEXT-MAP.md: no glossaries listed under Contexts');
      // Proof: the documents CLI accepted two glossaries with the entire Relationships section removed.
      if (paths.size > 1 && !hasRelationships)
        throw Error('CONTEXT-MAP.md: describe how the contexts relate under ## Relationships');
    } else if (candidates.has('CONTEXT.md')) paths.add('CONTEXT.md');
    return paths;
  }

  async function glossaryFailures(candidates: ReadonlySet<string>): Promise<string[]> {
    const failures: string[] = [];
    for (const path of await glossaryPaths(candidates)) {
      const source = await readFile(join(WORKSPACE, path), 'utf8');
      failures.push(...inspectGlossary(path, source).issues);
    }
    return failures;
  }

  /** Refuse stale, out-of-scope or unnecessary check exemptions rather than suppressing work. */
  async function exemptionFailures(context: DocumentContext): Promise<string[]> {
    const { entries, expires } = await readCheckExemptions();
    const failures: string[] = [];
    // Proof: disabling expiry enforcement failed the expired-exemptions CLI regression
    // because the exact expiry refusal disappeared (2026-10-22).
    if (entries.length > 0 && !(new Date(expires).getTime() > Date.now())) {
      failures.push(`current-document exemptions expired: ${expires}`);
    }
    const current = new Set(await currentDocuments(undefined, new Set(context.candidates)));
    for (const { path, excuses } of entries) {
      if (!context.candidates.has(path)) {
        // Proof: removing this failure made the absent-document exemption CLI regression
        // report success instead of refusing the nonexistent document (2026-10-22).
        failures.push(`absent exemption document: ${path}`);
        continue;
      }
      // Proof: removing this guard let a frozen OpenSpec record carry a links exemption;
      // the production non-current-exemption CLI regression failed (2026-10-22).
      if (!current.has(path)) failures.push(`non-current exemption document: ${path}`);
      for (const check of excuses) {
        if ((await DOCUMENT_CHECKS[check](path, context)).length === 0) {
          // Proof: removing this failure let a valid guide suppress its links check;
          // the unneeded-exemption CLI regression failed on exit 0 (2026-10-22).
          failures.push(`unneeded exemption: ${path}:${check}`);
        }
      }
    }
    return failures;
  }

  /** Run the production index checker against this checkout, without its regression suite. */
  function checkIndexes(): void {
    const cli = fileURLToPath(
      new URL('../../../apps/twilight-structure/twilight-burokrat/cli/src/cli.ts', import.meta.url),
    );
    const invocation = Bun.spawnSync(
      [process.execPath, 'run', cli, 'check-indexes', 'working', WORKSPACE, 'HEAD'],
      { cwd: WORKSPACE, env: process.env, stdout: 'pipe', stderr: 'pipe' },
    );
    const stderr = invocation.stderr.toString();
    if (invocation.exitCode !== 0 || stderr.length > 0) {
      throw new Error(`document index validation failed: ${stderr}`);
    }
  }

  return {
    DOCUMENT_CHECKS,
    DOCUMENT_CHECK_NAMES,
    candidatePaths,
    checkIndexes,
    currentDocumentFailures,
    currentDocumentLinkFailures,
    currentDocuments,
    documentContext,
    documentAnchors,
    exemptedFrom,
    exemptionFailures,
    glossaryFailures,
    readCheckExemptions,
    rootRoutedDocuments,
  };
}

/**
 * Validate current paths, documented Nx project selectors, local links/anchors, exemption
 * integrity and production index memberships in the supplied actual checkout.
 * @throws Error for invalid documents or missing, unreadable or malformed required state.
 */
export async function validateDocuments(repository: string): Promise<void> {
  const checks = createDocumentChecks(repository);
  const context = await checks.documentContext();
  const failures = await checks.exemptionFailures(context);
  // Proof: omitting legacy-root or nx-selector independently made its production CLI
  // fault regression receive exit 0 instead of its exact refusal (2026-10-22).
  for (const check of ['legacy-root', 'nx-selector'] as const) {
    failures.push(...(await checks.currentDocumentFailures(check, context)));
  }
  // Proof: removing this call failed all three CLI negatives for an absent local path,
  // absent anchor and absent inline-code root route (2026-10-22).
  failures.push(...(await checks.currentDocumentLinkFailures()));
  failures.push(...(await checks.glossaryFailures(context.candidates)));
  if (failures.length > 0)
    throw new Error(`current-document validation failed:\n${failures.join('\n')}`);
  // Proof: removing the index check let an absent.md membership pass; the production
  // index-membership CLI regression failed on exit 0 (2026-10-22).
  checks.checkIndexes();
}
