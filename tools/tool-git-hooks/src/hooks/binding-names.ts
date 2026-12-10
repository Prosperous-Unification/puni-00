import { writeSync } from 'node:fs';

import { parseForESLint } from '@typescript-eslint/parser';

import { git, mapLines } from './changed-source';
import { parseChanges } from './ci-selection';

const forbidden = new Set(['data', 'result', 'obj', 'tmp', 'item', 'handle']);

// Proof: skipping JS or every evidence directory let the four production fixture bindings through CI.
function isProduction(path: string): boolean {
  return (
    /\.[cm]?[jt]sx?$/.test(path) &&
    !/(?:\.d|\.test|\.spec)\.[cm]?[jt]sx?$/.test(path) &&
    !/^(?:openspec|docs|experiments)\//.test(path) &&
    !/(?:^|\/)(?:__tests__|tests?|__fixtures__|fixtures?)(?:\/|$)/.test(path)
  );
}

interface Binding {
  line: number;
  column: number;
  name: string;
  prefix: string;
}

function findBindings(path: string, source: string): Map<string, Binding> {
  const parsed = parseForESLint(source, {
    filePath: path,
    sourceType: 'module',
    loc: true,
  });
  const bindings = new Map<string, Binding>();
  const lines = source.split('\n');
  for (const scope of parsed.scopeManager.scopes)
    for (const variable of scope.variables) {
      if (!forbidden.has(variable.name)) continue;
      for (const identifier of variable.identifiers) {
        const { line, column } = identifier.loc.start;
        const prefix = lines[line - 1].slice(0, identifier.loc.end.column).trimStart();
        bindings.set(String(line) + ':' + prefix, { line, column, name: variable.name, prefix });
      }
    }
  return bindings;
}

/** Reports new forbidden lexical bindings between the CI-selected base and HEAD.
 * Pinned blob reads preserve an old declaration through unrelated edits. Property keys and references create no scope binding.
 */
function checkBindings(base: string): string[] {
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('Expected a full Git base SHA');
  const changes = parseChanges(
    git('diff', '--find-renames', '--raw', '--no-abbrev', '-z', base, 'HEAD', '--'),
  );
  const violations: string[] = [];
  for (const { oldPath, newPath, oldMode, newMode } of changes) {
    if (!newPath || !isProduction(newPath)) continue;
    if (!/^100(?:644|755)$/.test(newMode))
      throw new Error('Expected a regular source file: ' + newPath);
    const current = git('show', 'HEAD:' + newPath);
    const bindings = findBindings(newPath, current);
    if (!bindings.size) continue;
    // Proof: disabling rename detection flagged the unchanged tmp in a moved production file;
    // a fixture moved into production must still report its data binding.
    const predecessor =
      oldPath && isProduction(oldPath) && /^100(?:644|755)$/.test(oldMode)
        ? base + ':' + oldPath
        : undefined;
    const oldBindings =
      predecessor && oldPath
        ? findBindings(oldPath, git('show', predecessor))
        : new Map<string, Binding>();
    const mapping =
      predecessor && oldBindings.size
        ? mapLines(
            git(
              'diff',
              '--text',
              '--no-ext-diff',
              '--no-textconv',
              '--unified=0',
              '--no-color',
              predecessor,
              'HEAD:' + newPath,
              '--',
            ),
            current.split('\n').length,
          )
        : new Map<number, number>();
    for (const binding of bindings.values()) {
      const { line, column, name } = binding;
      const oldLine = mapping.get(line);
      // Proof: a no-op comparator accepted all six added bindings and a property changed to a binding; both CLI negatives expected exit 1 and received 0.
      if (
        oldLine !== undefined &&
        oldBindings.get(String(oldLine) + ':' + binding.prefix)?.name === name
      )
        continue;
      violations.push(
        newPath + ':' + String(line) + ':' + String(column + 1) + ': rename binding ' + name,
      );
    }
  }
  return violations;
}

if (import.meta.main) {
  const base = process.argv.at(2);
  if (base === undefined) throw new Error('Usage: binding-names.ts <base SHA>');
  const issues = checkBindings(base);
  if (issues.length) {
    writeSync(2, issues.join('\n') + '\n');
    process.exitCode = 1;
  }
}
