import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';
import ts from 'typescript';

const FOLDER = import.meta.dir;
const protectedTables = ['savedPlan', 'savedPlanBody'] as const;
type SavedPlanTable = (typeof protectedTables)[number];

interface Source {
  readonly name: string;
  readonly text: string;
}

function schemaNames(file: ts.SourceFile) {
  const tables = new Map<string, SavedPlanTable>(protectedTables.map((name) => [name, name]));
  const namespaces = new Set<string>();
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.moduleSpecifier.text.endsWith('/schema')
    ) {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
      continue;
    }
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      if (imported === 'savedPlan' || imported === 'savedPlanBody') {
        tables.set(element.name.text, imported);
      }
    }
  }
  return { tables, namespaces };
}

function columnsWritten(update: ts.CallExpression): string[] | undefined {
  const member = update.parent;
  if (
    !ts.isPropertyAccessExpression(member) ||
    member.name.text !== 'set' ||
    !ts.isCallExpression(member.parent) ||
    member.parent.expression !== member
  ) {
    return undefined;
  }
  const values = member.parent.arguments.at(0);
  if (values === undefined || !ts.isObjectLiteralExpression(values)) return undefined;
  const columns: string[] = [];
  for (const property of values.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
      return undefined;
    }
    const name = property.name;
    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return undefined;
    columns.push(name.text);
  }
  return columns;
}

function immutabilityOffences(sources: readonly Source[]): string[] {
  const offences: string[] = [];
  for (const { name, text } of sources) {
    const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    const { tables, namespaces } = schemaNames(file);
    const walk = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'update'
      ) {
        const target = node.arguments.at(0);
        let table: SavedPlanTable | undefined;
        if (target !== undefined && ts.isIdentifier(target)) {
          table = tables.get(target.text);
        } else if (
          target !== undefined &&
          ts.isPropertyAccessExpression(target) &&
          ts.isIdentifier(target.expression) &&
          namespaces.has(target.expression.text)
        ) {
          table = protectedTables.find((name) => name === target.name.text);
        }
        if (table === 'savedPlanBody') offences.push(`${name}: update of saved_plan_body`);
        if (table === 'savedPlan') {
          const columns = columnsWritten(node);
          if (columns === undefined || columns.length === 0) {
            offences.push(`${name}: saved_plan update must spell out its columns`);
          } else {
            for (const column of columns) {
              if (column !== 'name') offences.push(`${name}: update of saved_plan.${column}`);
            }
          }
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(file);
  }
  return offences;
}

/** Every repository source, minus this test, the schema and the barrel. */
function repositorySources(): Source[] {
  return readdirSync(FOLDER, { encoding: 'utf8', recursive: true })
    .filter((name) => name.endsWith('.ts'))
    .filter((name) => !name.endsWith('.test.ts'))
    .filter((name) => name !== 'index.ts' && name !== 'schema.ts')
    .map((name) => ({ name, text: readFileSync(join(FOLDER, name), 'utf8') }));
}

describe('a saved plan is never rewritten', () => {
  // The precondition, and R5 is why it is stated rather than assumed: a check
  // that read no files would make the assertion below true of nothing. The
  // floor is well under the real count so an ordinary edit does not fail it,
  // while a change that stops this reading the folder does.
  it('reads the repository folder', () => {
    expect(
      repositorySources().length,
      'no repository sources were read, so this suite asserts nothing',
    ).toBeGreaterThan(10);
  });

  it('direct Drizzle updates write only saved_plan.name', () => {
    expect(immutabilityOffences(repositorySources())).toEqual([]);
  });

  it('catches an update of saved_plan_body', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `await db.update(savedPlanBody).set({ bytes: next }).where(eq(savedPlanBody.savedPlanId, id));`,
        },
      ]),
    ).toEqual(['saved-plan.ts: update of saved_plan_body']);
  });

  it('catches an update of a saved_plan hash', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `await db.update(savedPlan).set({ inputSha256: hash }).where(eq(savedPlan.id, id));`,
        },
      ]),
    ).toEqual(['saved-plan.ts: update of saved_plan.inputSha256']);
  });

  it('catches a hash smuggled in beside a rename', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `await db.update(savedPlan).set({ name, scheduleInputSha256: hash }).where(eq(savedPlan.id, id));`,
        },
      ]),
    ).toEqual(['saved-plan.ts: update of saved_plan.scheduleInputSha256']);
  });

  it('catches a hash written in shorthand', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `await db.update(savedPlan).set({ inputSha256 }).where(eq(savedPlan.id, id));`,
        },
      ]),
    ).toEqual(['saved-plan.ts: update of saved_plan.inputSha256']);
  });

  it('reads a schema import alias and quoted columns in a multiline update', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `import { savedPlan as plans } from './schema';
            db.update(
              plans
            ).set({ name, 'scheduleInputSha256': hash });`,
        },
      ]),
    ).toEqual(['saved-plan.ts: update of saved_plan.scheduleInputSha256']);
  });

  it('requires explicit rename fields for a namespaced schema update', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `import * as schema from './schema';
            db.update(schema.savedPlan).set({ name, ...otherFields });`,
        },
      ]),
    ).toEqual(['saved-plan.ts: saved_plan update must spell out its columns']);
  });

  it('ignores a report that merely quotes an update', () => {
    expect(
      immutabilityOffences([
        { name: 'saved-plan.ts', text: '// Investigated db.update(savedPlanBody).set({ bytes });' },
      ]),
    ).toEqual([]);
  });

  it('allows the rename, which is the one exception', () => {
    expect(
      immutabilityOffences([
        {
          name: 'saved-plan.ts',
          text: `await db.update(savedPlan).set({ name }).where(eq(savedPlan.id, id));`,
        },
      ]),
    ).toEqual([]);
  });
});
