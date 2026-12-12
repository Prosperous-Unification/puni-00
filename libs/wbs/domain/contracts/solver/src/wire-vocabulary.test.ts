import { readFileSync } from 'node:fs';

import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import ts from 'typescript';

import {
  allVocabularies,
  checkArtifact,
  COVERED_ARTIFACTS,
  EXCLUDED_SHAPES,
  FIXTURE_TAG,
  NEIGHBOUR_VOCABULARIES,
  report,
  scanEnumerations,
  UNCOVERED_ARTIFACT,
  type Vocabulary,
  wireVocabularies,
} from './wire-vocabulary';

/**
 * 2.1's "prose is descriptive only" claim, turned from a prototype run once at
 * `af05ead1` into a check that runs at every head.
 *
 * The file is in two halves. The unit half proves each rule fires and, more
 * importantly, proves the two places where 2.1's literal definitions do **not**
 * fire — those are the reason this module reads "only by commas" as "containing
 * a comma" and treats `{ a, b, c }` as a list. The repository half runs the
 * check over the three covered artifacts, which is the assertion that goes red
 * when somebody amends a field list in prose and not in the schema.
 */

/**
 * A lookup this file has just asserted succeeds, unwrapped.
 *
 * Every call site sits behind a `toHaveLength(1)` or a schema the test itself
 * loaded, so the `undefined` half of the type is unreachable — but it is still
 * in the type, and until this existed each site erased it with a structural
 * cast (`as { members: Set<string> }`) that also quietly dropped `readonly`
 * from the real `Vocabulary`. Under `--build` those were twelve TS2352s and
 * this work package's `typecheck` target had been red on the branch for as long as
 * this file has existed, invisible behind a green `bun test`: the suite runs
 * the source, not the checker.
 */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is absent`);
  return value;
}

const repoRoot = new URL('../../../../../../', import.meta.url);
const schema = JSON.parse(
  readFileSync(new URL('libs/wbs/domain/contracts/solver/solver-wire.v5.json', repoRoot), 'utf8'),
) as unknown;

const storageSource = 'libs/wbs/adapters/store-sqlite/src/schema.ts';
const planSource = 'libs/wbs/application/core/src/ports/plan-tree.ts';
const settingsMigration =
  'apps/wbs/be-01/drizzle/20260904140000_add_project_settings/migration.sql';

function readSource(path: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    readFileSync(new URL(path, repoRoot), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
}

function fieldName(member: ts.ObjectLiteralElementLike | ts.TypeElement): string {
  if (!member.name || !ts.isIdentifier(member.name)) {
    throw new Error('Expected an explicit vocabulary field: ' + member.getText());
  }
  return member.name.text;
}

function storageVocabularies(): Vocabulary[] {
  const source = readSource(storageSource);
  const tables = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  const declarations = [
    ['cache-key', 'optimizedScheduleCache'],
    ['optimization-generation', 'optimizationGeneration'],
    ['solver-queue', 'solverQueue'],
    ['solver-slot', 'solverSlot'],
  ] as const;
  return declarations.map(([name, declaration]) => {
    const initializer = tables.find(
      (table) => table.name.getText(source) === declaration,
    )?.initializer;
    if (
      !initializer ||
      !ts.isCallExpression(initializer) ||
      initializer.expression.getText(source) !== 'sqliteTable'
    ) {
      throw new Error(
        'Expected a sqliteTable declaration in ' + storageSource + ': ' + declaration,
      );
    }
    const columns = initializer.arguments.at(1);
    if (!columns || !ts.isObjectLiteralExpression(columns)) {
      throw new Error('Expected explicit columns in ' + storageSource + ': ' + declaration);
    }
    return { name, members: new Set(columns.properties.map(fieldName)), source: storageSource };
  });
}

function planVocabulary(): Vocabulary {
  const source = readSource(planSource);
  const union = source.statements.find(
    (statement) =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === 'PlanOptimization',
  );
  if (!union || !ts.isTypeAliasDeclaration(union) || !ts.isUnionTypeNode(union.type)) {
    throw new Error('Expected the PlanOptimization union in ' + planSource);
  }
  const interfaces = new Map(
    source.statements.filter(ts.isInterfaceDeclaration).map((entry) => [entry.name.text, entry]),
  );
  const pending = union.type.types.map((arm) => arm.getText(source));
  const seen = new Set<string>();
  const members = new Set<string>();
  for (const name of pending) {
    if (seen.has(name)) continue;
    seen.add(name);
    const entry = must(interfaces.get(name), planSource + ': ' + name);
    for (const field of entry.members) members.add(fieldName(field));
    for (const clause of entry.heritageClauses ?? []) {
      pending.push(...clause.types.map((parent) => parent.getText(source)));
    }
  }
  return { name: 'plan-read-optimization', members, source: planSource };
}

function settingsVocabulary(): Vocabulary {
  const db = new Database(':memory:');
  try {
    db.run('CREATE TABLE project (id TEXT PRIMARY KEY)');
    db.run(readFileSync(new URL(settingsMigration, repoRoot), 'utf8'));
    const columns = db.query<{ name: string }, []>('PRAGMA table_info(project)').all();
    const members = new Set(columns.map((column) => column.name));
    members.delete('id');
    return { name: 'project-scheduler-settings', members, source: settingsMigration };
  } finally {
    db.close();
  }
}

const artifactVocabularies = [...storageVocabularies(), planVocabulary(), settingsVocabulary()];
const vocabularies = allVocabularies(schema, artifactVocabularies);

/**
 * 2.1's negative fixture, verbatim. It was live in spec.md until Sol r9
 * Critical 1, against design.md's and 2.2's `key`.
 *
 * It is held here rather than scanned out of tasks.md because tasks.md quotes it
 * **in order to** reject it; the quote there carries a `wire-fields:fixture` tag
 * so the artifact does not fail the check for containing its own counterexample.
 */
const SUPERSEDED_SLICE_SENTENCE =
  'Each slice SHALL carry its `sliceKey`, an integer `durationUnits`, `width`, ' +
  '`personId`, set-valued `poolIds`, a resolved `priorityWeight`, and a resolved `notBeforeUnits`.';

describe('the wire vocabularies come from the schema, not from prose', () => {
  it('parses the four wire sets out of solver-wire.v5.json', () => {
    const wire = wireVocabularies(schema);
    expect([...must(wire.get('slice'), 'the slice vocabulary').members].sort()).toEqual([
      'deadlineUnits',
      'demands',
      'durationUnits',
      'key',
      'notBeforeUnits',
      'personId',
      'poolIds',
      'priorityWeight',
      'width',
      'workItemIsMilestone',
      'workItemKey',
    ]);
    expect(
      [...must(wire.get('objective-term'), 'the objective-term vocabulary').members].sort(),
    ).toEqual(['bound', 'stageValue', 'status', 'value']);
    expect(must(wire.get('request'), 'the request vocabulary').members.has('fastHint')).toBe(true);
  });

  /**
   * The response vocabulary is a union across a conditional, and the `else`
   * branch names the same two fields as prohibitions. Taking the union is only
   * sound while the prohibited names are a subset of the required ones, so that
   * coincidence is asserted rather than relied on — a schema change that
   * prohibits a name it never requires throws instead of quietly admitting the
   * prohibition into the vocabulary.
   */
  it('reads the response as the union of every required array under it', () => {
    const wire = wireVocabularies(schema);
    expect([...must(wire.get('response'), 'the response vocabulary').members].sort()).toEqual([
      'objectiveValues',
      'offsets',
      'scope',
      'status',
      'wireVersion',
    ]);
  });

  it('throws when a prohibited response member is not also a required one', () => {
    const forked = JSON.parse(JSON.stringify(schema)) as {
      $defs: {
        'response-local': { allOf: { else: { not: { anyOf: { required: string[] }[] } } }[] };
      };
    };
    forked.$defs['response-local'].allOf[0].else.not.anyOf[0] = {
      required: ['neverRequiredAnywhere'],
    };
    expect(() => wireVocabularies(forked)).toThrow(/neverRequiredAnywhere/);
  });

  it('loads scheduler storage and plan-read vocabularies from their declarations', () => {
    expect(artifactVocabularies.map((entry) => [entry.name, entry.source])).toEqual([
      ['cache-key', storageSource],
      ['optimization-generation', storageSource],
      ['solver-queue', storageSource],
      ['solver-slot', storageSource],
      ['plan-read-optimization', planSource],
      ['project-scheduler-settings', settingsMigration],
    ]);
    expect(vocabularies.size).toBe(19);
  });

  it('rejects written slot fields that the table does not store', () => {
    const actual = 'A slot stores `ownerId`, `attemptToken` and `admittedDeadlineAt`.';
    const stale = actual.replace('admittedDeadlineAt', 'remainingBudgetMs');
    expect(checkArtifact(actual, 'fixture.md', vocabularies, ['b'], 'union')).toEqual([]);
    expect(checkArtifact(stale, 'fixture.md', vocabularies, ['b'], 'union')).toMatchObject([
      { vocabulary: 'solver-slot', unexpected: ['remainingBudgetMs'] },
    ]);
  });

  it('refuses settings prose that names a column outside the applied migration', () => {
    const actual =
      'Settings store `optimization_enabled`, `schedule_engine` and `schedule_objective`.';
    const stale = actual.replace('schedule_objective', 'stale_schedule_setting');
    expect(checkArtifact(actual, 'fixture.md', vocabularies, ['b'], 'union')).toEqual([]);
    expect(checkArtifact(stale, 'fixture.md', vocabularies, ['b'], 'union')).toMatchObject([
      { vocabulary: 'project-scheduler-settings', unexpected: ['stale_schedule_setting'] },
    ]);
  });

  it('rejects the removed comparison member and accepts the replacement fields', () => {
    const old = 'The plan read carries `inputHash`, `displayed`, `variants` and `comparison`.';
    const found = checkArtifact(old, 'fixture.md', vocabularies, ['b'], 'union');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      vocabulary: 'plan-read-optimization',
      unexpected: ['comparison'],
    });
    const current = 'The summary includes `finishDays`, `sameOrderAsFast` and `scope`.';
    expect(checkArtifact(current, 'fixture.md', vocabularies, ['b'], 'union')).toEqual([]);
    const plan = must(vocabularies.get('plan-read-optimization'), planSource);
    for (const field of ['finishDays', 'sameOrderAsFast', 'scope']) {
      expect(plan.members.has(field)).toBe(true);
    }
  });
});

describe('the watched red — 2.1 names one sentence the check SHALL reject', () => {
  it('rejects the superseded slice sentence, naming sliceKey', () => {
    const divergences = checkArtifact(SUPERSEDED_SLICE_SENTENCE, 'fixture.md', vocabularies);
    expect(divergences).toHaveLength(1);
    const only = must(divergences[0], 'the only divergence');
    expect(only.rule).toBe('b');
    expect(only.vocabulary).toBe('slice');
    expect(only.unexpected).toEqual(['sliceKey']);
    expect(only.message).toContain('sliceKey');
  });

  /**
   * The refinement this fixture forces, stated as a test rather than as a
   * comment. 2.1 defines an enumeration as identifiers "joined only by commas,
   * `and` or `/`". The gap between `sliceKey` and `durationUnits` in 2.1's own
   * fixture is `, an integer `, which is not only a comma — so under the literal
   * reading the run breaks at length one, the sentence is not an enumeration at
   * all, and the check 2.1 requires to reject it cannot see it.
   */
  it('reads "joined only by commas" as "the gap contains one", or the fixture is invisible', () => {
    const [found] = scanEnumerations(SUPERSEDED_SLICE_SENTENCE, 'fixture.md');
    expect(must(found, 'the only enumeration').members).toEqual([
      'sliceKey',
      'durationUnits',
      'width',
      'personId',
      'poolIds',
      'priorityWeight',
      'notBeforeUnits',
    ]);
  });

  it('still stops a run at a sentence boundary, so two lists never merge', () => {
    const text = '`alpha`, `beta`, `gamma`. And separately `delta`, `epsilon`, `zeta`.';
    const found = scanEnumerations(text, 'fixture.md');
    expect(found.map((f) => f.members)).toEqual([
      ['alpha', 'beta', 'gamma'],
      ['delta', 'epsilon', 'zeta'],
    ]);
  });

  it('stops a run at a code span that is not an identifier', () => {
    const text = '`alpha`, `beta`, `integer | null`, `gamma`, `delta`';
    expect(scanEnumerations(text, 'fixture.md').map((f) => f.members)).toEqual([]);
  });
});

describe('the brace form is the one both design.md and spec.md actually use', () => {
  /**
   * The second refinement. `{ wireVersion, status, offsets, objectiveValues }`
   * is one backticked token, not a run of them, so the literal definition finds
   * no enumeration in the sentence design.md uses to describe the response —
   * which is the same form the schema's own `$comment` uses.
   */
  it('reads a single braced code span as a list of its members', () => {
    const text =
      '<!-- wire-fields:objective-term -->reports `{ value, stageValue, bound, status }` per term.';
    const found = scanEnumerations(text, 'fixture.md');
    expect(found).toHaveLength(1);
    expect([...must(found[0], 'the only enumeration').members].sort()).toEqual([
      'bound',
      'stageValue',
      'status',
      'value',
    ]);
    expect(checkArtifact(text, 'fixture.md', vocabularies)).toEqual([]);
  });

  it('fails rule (a) with the symmetric difference when a braced list drifts', () => {
    const text =
      '<!-- wire-fields:objective-term -->reports `{ value, stageValue, bound, proof }` per term.';
    const only = must(checkArtifact(text, 'fixture.md', vocabularies)[0], 'the only divergence');
    expect(only.rule).toBe('a');
    expect(only.unexpected).toEqual(['proof']);
    expect(only.missing).toEqual(['status']);
    expect(only.line).toBe(1);
  });

  it('does not read a braced list of fewer than three, or one holding prose', () => {
    expect(scanEnumerations('`{ value, bound }`', 'f.md')).toEqual([]);
    expect(scanEnumerations('`{ value, a bound, status }`', 'f.md')).toEqual([]);
  });
});

describe('rules (b) and (c), and the tags themselves', () => {
  it('says nothing about an untagged run overlapping one vocabulary by one name', () => {
    const text = 'The row carries `objective`, `alpha` and `beta`.';
    expect(checkArtifact(text, 'f.md', vocabularies)).toEqual([]);
  });

  it('allows a partial mention — a subset is legal', () => {
    const text = 'It carries `workPackageId`, `inputHash` and `contractVersion`.';
    expect(checkArtifact(text, 'f.md', vocabularies)).toEqual([]);
  });

  it('rejects a run mixing a vocabulary with a name that is not in it', () => {
    const text = 'It carries `workPackageId`, `inputHash`, `contractVersion` and `smuggled`.';
    const only = must(checkArtifact(text, 'f.md', vocabularies)[0], 'the only divergence');
    expect(only.rule).toBe('b');
    expect(only.unexpected).toEqual(['smuggled']);
  });

  /** Rule (c): the stored shapes answer to 4.12b's codec requirement, not to the wire. */
  it('excludes the stored shapes by name', () => {
    expect(EXCLUDED_SHAPES).toEqual(['OptimizedResult', 'StoredObjectiveValue']);
    const text = 'The row stores `OptimizedResult`, `status` and `wireVersion`.';
    expect(scanEnumerations(text, 'f.md')).toEqual([]);
  });

  it('fails a tag that names no known vocabulary, so a typo cannot disable rule (a)', () => {
    const text = '<!-- wire-fields:slize -->carries `key`, `width` and `personId`.';
    const divergences = checkArtifact(text, 'f.md', vocabularies) as {
      rule: string;
      vocabulary: string;
    }[];
    expect(divergences.some((d) => d.rule === 'tag' && d.vocabulary === 'slize')).toBe(true);
  });

  /**
   * Without this, tasks.md fails the check for quoting its own counterexample —
   * which is the artifact being correct, not the artifact drifting.
   */
  it('ignores a span tagged as a quoted negative fixture', () => {
    const text = `<!-- wire-fields:${FIXTURE_TAG} -->${SUPERSEDED_SLICE_SENTENCE}`;
    expect(scanEnumerations(text, 'f.md')).toEqual([]);
    expect(checkArtifact(text, 'f.md', vocabularies)).toEqual([]);
  });

  it('does not read a tag written inside a code span as a tag', () => {
    const text = 'A span opens with `<!-- wire-fields:<set> -->` and runs to the sentence end.';
    expect(checkArtifact(text, 'f.md', vocabularies)).toEqual([]);
  });
});

describe('the repository check — three of four descriptive artifacts', () => {
  it.each(COVERED_ARTIFACTS.map((f) => [f]))(
    '%s: every tagged span equals its set and every untagged run is a subset',
    (file) => {
      const text = readFileSync(new URL(file, repoRoot), 'utf8');
      const divergences = checkArtifact(text, file, vocabularies, ['a', 'b'], 'union');
      expect(report(divergences, [file as string])).toContain('no divergent enumeration');
    },
  );

  it('limits the single-vocabulary diagnostics to the two known objective lists', () => {
    const ruleB = COVERED_ARTIFACTS.flatMap((file) =>
      checkArtifact(readFileSync(new URL(file, repoRoot), 'utf8'), file, vocabularies, ['b']),
    );
    expect(
      ruleB.map(({ file, rule, vocabulary, unexpected }) => ({
        file,
        rule,
        vocabulary,
        unexpected,
      })),
    ).toEqual(
      [COVERED_ARTIFACTS[1], COVERED_ARTIFACTS[2]].map((file) => ({
        file,
        rule: 'b',
        vocabulary: 'objective-term',
        unexpected: ['MAKESPAN', 'MOVEMENT', 'PRIORITY'],
      })),
    );
  });

  /**
   * The five naming closed, named individually so a regression says which.
   * Each was a sentence drawn from one tuple that had no name, attributed to
   * whichever named tuple it happened to overlap.
   */
  it.each([
    [COVERED_ARTIFACTS[0], 64],
    [COVERED_ARTIFACTS[1], 62],
    [COVERED_ARTIFACTS[1], 69],
    [COVERED_ARTIFACTS[2], 207],
    [COVERED_ARTIFACTS[2], 257],
  ])('%s line %s no longer diverges once its tuple is named', (file, line) => {
    const divergences = checkArtifact(
      readFileSync(new URL(file, repoRoot), 'utf8'),
      file,
      vocabularies,
      ['b'],
    );
    expect(divergences.map((d) => d.line)).not.toContain(line);
  });

  /**
   * The three schema-parsed additions are parsed, not restated — the same rule
   * the four wire sets already follow. A literal here would be 2.1's own defect
   * in a new place.
   */
  it('parses objectiveValues and both status enums out of the schema', () => {
    const parsed = wireVocabularies(schema);
    expect([...(parsed.get('objective-values')?.members ?? [])].sort()).toEqual([
      'makespan',
      'movement',
      'priority',
    ]);
    expect([...(parsed.get('response-status')?.members ?? [])].sort()).toEqual([
      'feasible',
      'infeasible',
      'unknown',
    ]);
    expect([...(parsed.get('objective-term-status')?.members ?? [])].sort()).toEqual([
      'feasible',
      'optimal',
      'unknown',
    ]);
  });

  /**
   * The union reading 2.1 offers as the alternative to rewriting twelve
   * sentences, measured rather than argued: it takes the count from 12 to 9.
   * Not to zero, so it does not by itself let rule (b) gate.
   */
  it('measures what the union reading of rule (b) would cost', () => {
    const union = COVERED_ARTIFACTS.flatMap((file) =>
      checkArtifact(
        readFileSync(new URL(file, repoRoot), 'utf8'),
        file,
        vocabularies,
        ['b'],
        'union',
      ),
    );
    expect(union).toHaveLength(0);
  });

  /**
   * 2.1's falsifier for the union reading, as a test rather than a sentence:
   * a real drift whose stale name is a legitimate member of some OTHER named
   * tuple. `resultJson` is a cache column, and a response enumeration that
   * names it is drift.
   *
   * The naive union admits it, because `cache-key` also carries `status` and so
   * clears a bare two-name overlap **on the strength of the drifting name
   * itself**. That is why admission excludes the member being judged: a
   * vocabulary must contribute `MIN_OVERLAP` names BESIDES it. Delete the `- 1`
   * in `checkArtifact` and this test goes green while the artifact is wrong,
   * which is the whole reason it is here.
   */
  it('catches drift into another named tuple under the union reading', () => {
    const drift = 'The response carries `wireVersion`, `status`, `offsets` and `resultJson`.';
    for (const mode of ['best', 'union'] as const) {
      const divergences = checkArtifact(drift, 'f.md', vocabularies, ['b'], mode);
      expect(divergences).toHaveLength(1);
      expect(must(divergences[0], 'the only divergence').unexpected).toEqual(['resultJson']);
    }
  });

  /**
   * 2.1's first ground for adopting the union is that it **accepts strictly
   * less**, and until run 24 that was true of the sentence count and false of
   * the names. `'union'` admitted `m` only through a vocabulary contributing
   * `MIN_OVERLAP` names besides `m`, and it never granted the attributed
   * vocabulary that standing — so a run whose winner overlapped by exactly two
   * had both of those two reported as unexpected, names `'best'` admits by
   * definition. Measured at `a7446cd2`: tasks.md 149 reported `PARALLEL` under
   * `'best'` and `PARALLEL, poolIds, width` under `'union'`, and three more
   * sentences grew the same way.
   *
   * So this is the property the decision rests on, asserted per sentence rather
   * than as a total: a name `'best'` accepts is never rejected by `'union'`.
   * A count comparison cannot see this — both readings were 12 and 9 before and
   * after the repair.
   */
  it('never rejects under the union a name the single-winner reading admits', () => {
    for (const file of COVERED_ARTIFACTS) {
      const text = readFileSync(new URL(file, repoRoot), 'utf8');
      const key = (d: { line: number }): number => d.line;
      const best = new Map(
        checkArtifact(text, file, vocabularies, ['b'], 'best').map((d) => [key(d), d.unexpected]),
      );
      for (const union of checkArtifact(text, file, vocabularies, ['b'], 'union')) {
        const admitted = best.get(key(union)) ?? [];
        expect({ file, line: union.line, unexpected: union.unexpected }).toEqual({
          file,
          line: union.line,
          unexpected: union.unexpected.filter((m) => admitted.includes(m)),
        });
      }
    }
  });

  /**
   * The unit half of the same property, so a regression says *why* rather than
   * only where. `width` and `poolIds` are `slice` members and `slice` is the
   * attributed vocabulary here, but it contributes only those two names — one
   * besides whichever is being judged — so the overlap bar alone excludes them.
   */
  it('admits the attributed vocabulary without making it clear the overlap bar', () => {
    const run = 'It takes `width`, `poolIds` and `PARALLEL`.';
    for (const mode of ['best', 'union'] as const) {
      const divergences = checkArtifact(run, 'f.md', vocabularies, ['b'], mode);
      expect(divergences).toHaveLength(1);
      expect(must(divergences[0], 'the only divergence').unexpected).toEqual(['PARALLEL']);
    }
  });

  /** 2.1's watched red survives the union reading; `sliceKey` is nobody's member. */
  it('still rejects the superseded slice sentence under the union reading', () => {
    const divergences = checkArtifact(
      SUPERSEDED_SLICE_SENTENCE,
      'fixture.md',
      vocabularies,
      ['b'],
      'union',
    );
    expect(divergences).toHaveLength(1);
    expect(must(divergences[0], 'the only divergence').unexpected).toEqual(['sliceKey']);
  });

  /** Every added tuple says where it was read from; a nameless source is memory. */
  it('gives every neighbour vocabulary a source that names an artifact', () => {
    for (const vocabulary of NEIGHBOUR_VOCABULARIES) {
      expect(vocabulary.members.size).toBeGreaterThanOrEqual(3);
      expect(vocabulary.source).toMatch(/\.ts:\d|\.md|\.json/);
    }
  });

  /**
   * The one thing 2.1 asks the reporter to do on a pass as well as a failure:
   * name the artifact it did not read, so "3 of 4" is never read as "4 of 4".
   */
  it('names the uncovered artifact whether it passes or fails', () => {
    expect(report([], [...COVERED_ARTIFACTS])).toContain(UNCOVERED_ARTIFACT);
    expect(
      report(
        [
          {
            file: 'f.md',
            line: 1,
            rule: 'a',
            vocabulary: 'slice',
            missing: [],
            unexpected: ['x'],
            message: 'm',
          },
        ],
        [...COVERED_ARTIFACTS],
      ),
    ).toContain(UNCOVERED_ARTIFACT);
    expect(report([], [...COVERED_ARTIFACTS])).toContain('3 of 4');
  });
});
