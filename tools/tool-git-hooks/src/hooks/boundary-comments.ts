import { writeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { parseForESLint } from '@typescript-eslint/parser';
import ts from 'typescript';

import { git, mapLines } from './changed-source';
import { parseChanges } from './ci-selection';

type Kind = 'explicit any' | 'non-null assertion' | 'type assertion' | 'ESLint suppression';
interface Site {
  line: number;
  column: number;
  kind: Kind;
  key: string;
  span: string;
}

// Proof: a blanket evidence directory exemption accepted an uncommented any in a production processor.
function isChecked(path: string): boolean {
  return (
    /\.[cm]?[jt]sx?$/.test(path) &&
    !/(?:\.d|\.test|\.spec|\.fixture)\.[cm]?[jt]sx?$/.test(path) &&
    !/^(?:docs|experiments|openspec)\//.test(path) &&
    !/(?:^|\/)(?:__tests__|tests?|__fixtures__|fixtures?)(?:\/|$)/.test(path)
  );
}

const suppress = /^\s*eslint-disable(?:-line|-next-line)?(?=\s|$)/;

function missingComments(path: string, source: string): Site[] {
  const parsed = parseForESLint(source, {
    filePath: path,
    sourceType: 'module',
    comment: true,
    loc: true,
    range: true,
  });
  const comments = parsed.ast.comments;
  const lines = source.split('\n');
  const reasons = comments.filter((comment) => {
    const body = comment.value.trim();
    if (suppress.test(body)) return /\s--+\s+[\s\S]*[\p{L}\p{N}]/u.test(body);
    return (
      !/^(?:eslint(?:-|\s|$)|@ts-|[#@]\s*(?:sourceMappingURL|__PURE__)|[#/]\s*<reference\s)/.test(
        body,
      ) && /[\p{L}\p{N}]/u.test(body)
    );
  });
  function adjacentReason(line: number, last: number, offset: number, end: number): boolean {
    return reasons.some(({ loc, range }) => {
      if (loc.start.line === line || loc.start.line === last) {
        // Ignore a comment separated by a complete intervening statement on the same line.
        const between =
          range[0] >= end ? source.slice(end, range[0]) : source.slice(range[1], offset);
        return !/;\s*\S/.test(between);
      }
      return (
        loc.end.line === line - 1 &&
        !lines[loc.start.line - 1]?.slice(0, loc.start.column).trim() &&
        !lines[loc.end.line - 1]?.slice(loc.end.column).trim()
      );
    });
  }
  const explainedNextLines = new Set<number>();
  for (const comment of comments) {
    if (
      /^\s*eslint-disable-next-line(?=\s|$)/.test(comment.value) &&
      adjacentReason(
        comment.loc.start.line,
        comment.loc.end.line,
        comment.range[0],
        comment.range[1],
      )
    )
      explainedNextLines.add(comment.loc.end.line + 1);
  }
  const issues: Site[] = [];
  function record(
    kind: Kind,
    offset: number,
    end: number,
    line: number,
    column: number,
    last: number,
  ) {
    if (
      adjacentReason(line, last, offset, end) ||
      (kind !== 'ESLint suppression' && explainedNextLines.has(line))
    )
      return;
    const prefix = lines[line - 1]?.slice(0, column).trimStart() ?? '';
    issues.push({
      kind,
      span: String(offset) + ':' + String(end),
      line,
      column,
      key: kind + ' ' + prefix + ' ' + source.slice(offset, end),
    });
  }
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    let kind: Kind;
    if (node.kind === ts.SyntaxKind.AnyKeyword) kind = 'explicit any';
    else if (ts.isNonNullExpression(node)) kind = 'non-null assertion';
    else if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      if (node.type.getText(file) === 'const') {
        ts.forEachChild(node, visit);
        return;
      }
      kind = 'type assertion';
    } else {
      ts.forEachChild(node, visit);
      return;
    }
    const offset = node.getStart(file);
    const first = file.getLineAndCharacterOfPosition(offset);
    const last = file.getLineAndCharacterOfPosition(node.end - 1);
    record(kind, offset, node.end, first.line + 1, first.character, last.line + 1);
    ts.forEachChild(node, visit);
  }
  visit(file);
  for (const comment of comments)
    if (suppress.test(comment.value))
      record(
        'ESLint suppression',
        comment.range[0],
        comment.range[1],
        comment.loc.start.line,
        comment.loc.start.column,
        comment.loc.end.line,
      );
  return issues;
}

const configs = new Map<string, ts.ParsedCommandLine>();
const programs = new Map<ts.ParsedCommandLine, ts.Program>();

/** Solution configs commonly delegate source membership and compiler options to a lib or app reference. */
function owningConfig(
  path: string,
  file: string,
  visited = new Set<string>(),
): ts.ParsedCommandLine | undefined {
  if (visited.has(path)) return undefined;
  visited.add(path);
  let parsed = configs.get(path);
  if (!parsed) {
    parsed = ts.getParsedCommandLineOfConfigFile(
      path,
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic(diagnostic) {
          throw Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
      },
    );
    if (!parsed) throw Error('TypeScript could not read config: ' + path);
    configs.set(path, parsed);
  }
  if (parsed.fileNames.includes(file)) return parsed;
  for (const reference of parsed.projectReferences ?? []) {
    const owner = owningConfig(ts.resolveProjectReferencePath(reference), file, visited);
    if (owner) return owner;
  }
  return undefined;
}

function configuredProgram(config: ts.ParsedCommandLine): ts.Program {
  let program = programs.get(config);
  if (!program) {
    program = ts.createProgram({
      rootNames: config.fileNames,
      options: config.options,
      projectReferences: config.projectReferences,
    });
    programs.clear();
    programs.set(config, program);
  }
  return program;
}

/** Only type assertions that demand more than the actual operand type require an explanation. */
function uncheckedSpans(path: string, source: string): Set<string> {
  const absolute = resolve(path);
  const config = ts.findConfigFile(dirname(absolute), (name) => ts.sys.fileExists(name));
  const parsed = config ? owningConfig(config, absolute) : undefined;
  const program = parsed
    ? configuredProgram(parsed)
    : ts.createProgram([absolute], { strict: true, noEmit: true, target: ts.ScriptTarget.Latest });
  const file = program.getSourceFile(absolute);
  if (file?.text !== source)
    throw Error('Type checker did not load the selected Git source: ' + path);
  const checker = program.getTypeChecker(),
    unchecked = new Set<string>();
  function visit(node: ts.Node) {
    if (
      (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
      node.type.getText() !== 'const'
    ) {
      const from = checker.getTypeAtLocation(node.expression),
        to = checker.getTypeFromTypeNode(node.type);
      if (
        !(to.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) &&
        (from.flags & ts.TypeFlags.Any || !checker.isTypeAssignableTo(from, to))
      )
        unchecked.add(String(node.getStart()) + ':' + String(node.end));
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return unchecked;
}

function checkBoundaries(base: string): string[] {
  if (!/^[0-9a-f]{40}$/.test(base)) throw Error('Expected a full Git base SHA');
  const failures: string[] = [];
  for (const { oldPath, newPath, oldMode, newMode } of parseChanges(
    git('diff', '--find-renames', '--raw', '--no-abbrev', '-z', base, 'HEAD', '--'),
  )) {
    if (!newPath || !isChecked(newPath)) continue;
    if (!/^100(?:644|755)$/.test(newMode)) continue;
    const source = git('show', 'HEAD:' + newPath);
    const sites = missingComments(newPath, source);
    if (!sites.length) continue;
    const prior =
      oldPath && isChecked(oldPath) && /^100(?:644|755)$/.test(oldMode)
        ? base + ':' + oldPath
        : undefined;
    const legacy = new Set(
      prior && oldPath
        ? missingComments(oldPath, git('show', prior)).map(
            (site) => String(site.line) + ':' + site.key,
          )
        : [],
    );
    const mapping =
      prior && legacy.size
        ? mapLines(
            git(
              'diff',
              '--text',
              '--no-ext-diff',
              '--no-textconv',
              '--unified=0',
              '--no-color',
              prior,
              'HEAD:' + newPath,
              '--',
            ),
            source.split('\n').length,
          )
        : new Map<number, number>();
    let unchecked: Set<string> | undefined;
    for (const site of sites) {
      const previous = mapping.get(site.line);
      if (previous !== undefined && legacy.has(String(previous) + ':' + site.key)) continue;
      if (site.kind === 'type assertion') {
        unchecked ??= uncheckedSpans(newPath, source);
        if (!unchecked.has(site.span)) continue;
      }
      // Proof: a no-op comparator accepted all four unexplained constructs and removal of a previously adjacent reason.
      failures.push(
        newPath +
          ':' +
          String(site.line) +
          ':' +
          String(site.column + 1) +
          ': explain the safety boundary beside this ' +
          site.kind,
      );
    }
  }
  return failures;
}
if (import.meta.main) {
  const base = process.argv[2];
  if (!base) throw Error('Usage: boundary-comments.ts <base SHA>');
  const failures = checkBoundaries(base);
  if (failures.length) {
    writeSync(2, failures.join('\n') + '\n');
    process.exitCode = 1;
  }
}
