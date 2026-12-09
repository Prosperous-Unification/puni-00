import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

export function outsidePathLiterals(source: string): string[] {
  const syntax = ts.createSourceFile('outside-read.ts', source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) && /^(?:\.\.\/){3,}[A-Za-z0-9_./-]*$/.test(node.text)) {
      const parent = node.parent;
      // Proof: the raw-quote scan reported Tool Wiki fixture literals as real reads of
      // `tools/outside` and `tools/provider/src/index`; syntax selection removed only those two,
      // while the production gate still failed on the real undeclared h2puni steps-script read.
      const isSymlinkTarget =
        ts.isCallExpression(parent) &&
        /(?:^|\.)symlinkSync$/.test(parent.expression.getText(syntax));
      let ancestor = parent;
      let isExpectedFixture = false;
      while (!ts.isSourceFile(ancestor)) {
        if (
          ts.isCallExpression(ancestor) &&
          ts.isPropertyAccessExpression(ancestor.expression) &&
          ['toEqual', 'toStrictEqual'].includes(ancestor.expression.name.text) &&
          ancestor.arguments.some((argument) => isInertExpectedLiteral(node, argument))
        ) {
          isExpectedFixture = true;
          break;
        }
        ancestor = ancestor.parent;
      }
      // Unclassified matching paths stay fail-closed. In particular, a literal alias and
      // namespace-qualified fs/path calls are still real dependencies even though their
      // immediate AST parents do not identify the eventual reader.
      if (!isSymlinkTarget && !isExpectedFixture) found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return found;
}

/** Whether a path reaches an expected value only through inert literal containers. */
function isInertExpectedLiteral(literal: ts.StringLiteral, expected: ts.Expression): boolean {
  let child: ts.Node = literal;
  while (child !== expected) {
    const parent = child.parent;
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isArrayLiteralExpression(parent) ||
      ts.isObjectLiteralExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isTypeAssertionExpression(parent) ||
      (ts.isPropertyAssignment(parent) && parent.initializer === child)
    ) {
      child = parent;
      continue;
    }
    return false;
  }
  return true;
}

interface OutsideReference {
  reader: string;
  target: string;
}

/** Preserves each occurrence and its reader for auditing cross-project test dependencies. */
export async function readOutsideReferences(
  workspace: URL,
  projectDir: string,
): Promise<OutsideReference[]> {
  const references: OutsideReference[] = [];
  const root = fileURLToPath(workspace);
  const glob = new Bun.Glob('src/**/*.test.ts');
  for await (const name of glob.scan({ cwd: join(root, projectDir) })) {
    const reader = projectDir + '/' + name;
    const file = join(root, reader);
    const source = await readFile(file, 'utf8');
    for (const literal of outsidePathLiterals(source)) {
      const target = relative(root, resolve(dirname(file), literal))
        .split(sep)
        .join('/');
      if (
        !target ||
        target === '..' ||
        target.startsWith('../') ||
        target.startsWith(projectDir + '/')
      )
        continue;
      references.push({ reader, target });
    }
  }
  return references;
}
