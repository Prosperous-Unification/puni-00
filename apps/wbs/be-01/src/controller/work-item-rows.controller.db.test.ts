import { WORK_ITEM_FIELD_GROUPS, WORK_ITEM_OUTLINE } from '@wbs/contracts';
import { SqliteOrganizationAccess } from '@wbs/store-sqlite';
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';
import { createFixturePackage } from '../testing/space-rollup';

/**
 * Work-item pages and the single work-item read (`list-search-and-paging`,
 * spec `list-reads`), over real SQLite, the real scheduler and the production
 * organization access; see {@link OrganizationHarness}.
 */
let h: OrganizationHarness;
let own: string;
let foreign: string;
/** Work item ids by ref, in the order the batch created them. */
let refs: Record<string, string>;
/** The one work item of the foreign work package. */
let foreignWorkItem: string;

interface TreeWorkItem {
  id: string;
  number: string;
  name: string;
  notes: string;
  dates: unknown;
}
interface Row {
  id: string;
  number: string;
  dates: unknown;
  updatedAt: number | null;
  notes?: string;
  slices?: { workItemId: string }[];
}
interface Page {
  rows: Row[];
  nextCursor: string | null;
  workPackageRevision: number;
}

async function batch(username: string, workPackageId: string, commands: unknown[]) {
  const answer = await h.call(username, 'POST', `/api/work-packages/${workPackageId}/commands`, {
    commands,
  });
  if (answer.status !== 200) throw new Error(`batch refused: ${JSON.stringify(answer)}`);
  return answer.body as { results: { ref?: string; id?: string }[] };
}

const child = (ref: string, parentRef: string | null, afterRef: string | null) => ({
  kind: 'createWorkItem',
  ref,
  ...(parentRef === null ? { parentId: null } : { parentRef }),
  ...(afterRef === null ? { afterId: null } : { afterRef }),
  name: ref,
  notes: `notes of ${ref}`,
});

beforeEach(async () => {
  h = OrganizationHarness.openComposed();
  for (const username of ['ada', 'grace']) await h.register(username);
  h.organization('org-a');
  h.organization('org-b');
  h.member('org-a', 'ada', 'member', ['project-contributor', 'org-viewer']);
  h.grantPermissions('org-a', 'ada', ['organization.create_project']);
  h.member('org-b', 'grace', 'member', ['project-contributor', 'org-viewer']);
  h.grantPermissions('org-b', 'grace', ['organization.create_project']);
  h.bind('ada', 'org-a');
  h.bind('grace', 'org-b');
  h.activate();
  own = await createFixturePackage(h, 'ada', 'A plan');
  foreign = await createFixturePackage(h, 'grace', 'B plan');
  // a { a1 { a11 }, a2 }, b, c { c1 } — seven work items across three levels.
  const applied = await batch('ada', own, [
    child('a', null, null),
    child('a1', 'a', null),
    child('a11', 'a1', null),
    child('a2', 'a', 'a1'),
    child('b', null, 'a'),
    child('c', null, 'b'),
    child('c1', 'c', null),
  ]);
  refs = Object.fromEntries(
    applied.results.flatMap((outcome) =>
      outcome.ref === undefined || outcome.id === undefined ? [] : [[outcome.ref, outcome.id]],
    ),
  );
  const theirs = (await batch('grace', foreign, [child('x', null, null)])).results[0]?.id;
  if (theirs === undefined) throw new Error('the foreign work item was not created');
  foreignWorkItem = theirs;
});

afterEach(() => {
  h.close();
});

async function rows(username: string, workPackageId: string, search: string) {
  return h.call(username, 'GET', `/api/work-packages/${workPackageId}/work-item-rows?${search}`);
}

async function page(search: string): Promise<Page> {
  const answer = await rows('ada', own, search);
  if (answer.status !== 200) throw new Error(`page refused: ${JSON.stringify(answer)}`);
  return answer.body as Page;
}

async function wholeTree(): Promise<TreeWorkItem[]> {
  const answer = await h.call('ada', 'GET', `/api/work-packages/${own}/work-items`);
  if (answer.status !== 200) throw new Error(`tree refused: ${JSON.stringify(answer)}`);
  return (answer.body as { workItems: TreeWorkItem[] }).workItems;
}

it('refuses malformed paging before resolving the organization for either list', async () => {
  const resolve = spyOn(SqliteOrganizationAccess.prototype, 'resolve');
  try {
    for (const path of ['/api/work-packages', `/api/work-packages/${own}/work-item-rows`]) {
      resolve.mockClear();
      expect(await h.call('ada', 'GET', `${path}?limit=201`)).toEqual({
        status: 400,
        body: { error: 'invalid_query' },
      });
      expect(resolve).not.toHaveBeenCalled();
      expect((await h.call('ada', 'GET', `${path}?limit=1`)).status).toBe(200);
      expect(resolve).toHaveBeenCalled();
    }
  } finally {
    resolve.mockRestore();
  }
});

describe('GET /api/work-packages/:id/work-item-rows', () => {
  it('walks the whole tree once, with the whole-tree read’s order, numbers and dates', async () => {
    const walked: Row[] = [];
    let current = await page('limit=3');
    for (;;) {
      walked.push(...current.rows);
      if (current.nextCursor === null) break;
      current = await page(`limit=3&cursor=${current.nextCursor}`);
    }
    const tree = await wholeTree();
    expect(walked.map(({ id, number, dates }) => ({ id, number, dates }))).toEqual(
      tree.map(({ id, number, dates }) => ({ id, number, dates })),
    );
    expect(walked).toHaveLength(7);
  });

  it('uses 25 rows by default and resumes at the first omitted row', async () => {
    await batch(
      'ada',
      own,
      Array.from({ length: 19 }, (_, index) => child(`extra-${String(index)}`, null, null)),
    );
    const expected = (await wholeTree()).map((workItem) => workItem.id);
    expect(expected).toHaveLength(26);
    const first = await page('');
    expect(first.rows.map((row) => row.id)).toEqual(expected.slice(0, 25));
    if (first.nextCursor === null) throw new Error('missing cursor for row 26');
    const last = await page(`cursor=${first.nextCursor}`);
    expect(last.rows.map((row) => row.id)).toEqual(expected.slice(25));
    expect(last.nextCursor).toBeNull();
  });

  it('keeps every row once across a page boundary while siblings are inserted', async () => {
    const first = await page('limit=3');
    expect(first.rows.map((row) => row.id)).toEqual([refs['a'], refs['a1'], refs['a11']]);
    if (first.nextCursor === null) throw new Error('expected a second page');
    // One sibling lands before the boundary row's branch, one right after it.
    await batch('ada', own, [
      { kind: 'createWorkItem', ref: 'a0', parentId: refs['a'], afterId: null, name: 'a0' },
      { kind: 'createWorkItem', ref: 'a1b', parentId: refs['a'], afterId: refs['a1'], name: 'a1b' },
    ]);
    const walked = [...first.rows];
    let current = await page(`limit=3&cursor=${first.nextCursor}`);
    for (;;) {
      walked.push(...current.rows);
      if (current.nextCursor === null) break;
      current = await page(`limit=3&cursor=${current.nextCursor}`);
    }
    const ids = walked.map((row) => row.id);
    // Proof, observed 2026-10-11: resuming at an offset (the count of rows
    // already answered) instead of after the cursor's work item made this test
    // answer `a11` twice (`Expected: 9, Received: 8` distinct ids).
    expect(new Set(ids).size).toBe(ids.length);
    const tree = (await wholeTree()).map((workItem) => workItem.id);
    // The sibling inserted before the boundary is missed; every other row of
    // the current tree is answered once, in the current tree's order.
    expect(ids).toEqual(
      tree.filter(
        (id) =>
          tree.indexOf(id) > tree.indexOf(refs['a11'] ?? '') ||
          first.rows.some((row) => row.id === id),
      ),
    );
    expect(ids).toHaveLength(8);
  });

  it('answers the outline by default and adds only the named groups', async () => {
    const outline = await page('');
    expect(outline.rows).toHaveLength(7);
    expect(Object.keys(outline.rows[0] ?? {}).sort()).toEqual([
      'dates',
      'id',
      'name',
      'number',
      'parentId',
      'revision',
      'status',
      'updatedAt',
      'workPackageId',
    ]);
    expect(outline.rows.every((row) => typeof row.updatedAt === 'number')).toBe(true);
    const grouped = await page(`fields=notes,slices&parentId=${refs['a1'] ?? ''}`);
    expect(grouped.rows.map((row) => row.notes)).toEqual(['notes of a11']);
    expect(grouped.rows[0]?.slices?.every((slice) => slice.workItemId === refs['a11'])).toBe(true);
    expect(grouped.rows[0]).not.toHaveProperty('schedule');
  });

  it('returns exactly the declared fields of each group from the whole-tree read', async () => {
    const tree = await h.call('ada', 'GET', `/api/work-packages/${own}/work-items`);
    expect(tree.status).toBe(200);
    const { workItems, slices } = tree.body as {
      workItems: TreeWorkItem[];
      slices: { workItemId: string }[];
    };
    for (const [group, fields] of Object.entries(WORK_ITEM_FIELD_GROUPS)) {
      const { rows } = await page(`fields=${group}`);
      expect(rows.map((row) => row.id)).toEqual(workItems.map((workItem) => workItem.id));
      const exposed = new Set<string>([...WORK_ITEM_OUTLINE, ...fields]);
      for (const [index, workItem] of workItems.entries()) {
        const expected = Object.fromEntries(
          Object.entries(workItem).filter(([field]) => exposed.has(field)),
        );
        const { updatedAt, ...projected } = rows[index];
        expect(typeof updatedAt).toBe('number');
        expect<Record<string, unknown>>(projected).toEqual({
          ...expected,
          ...(group === 'slices'
            ? { slices: slices.filter((slice) => slice.workItemId === workItem.id) }
            : {}),
        });
      }
    }
  });

  it('answers a foreign work package as not found', async () => {
    expect(await rows('grace', own, '')).toMatchObject({
      status: 404,
      body: { error: 'not_found' },
    });
  });

  it('includes native charges only when the estimates group is requested', async () => {
    const tree = await h.call('ada', 'GET', `/api/work-packages/${own}/work-items`);
    expect(tree.status).toBe(200);
    const steps = (tree.body as { steps: { id: string }[] }).steps;
    const minuteStep = steps.at(0);
    const workdayStep = steps.at(1);
    if (minuteStep === undefined || workdayStep === undefined)
      throw new Error('the work package needs two default steps');
    expect(
      await h.call('ada', 'PATCH', `/api/work-packages/${own}/steps/${minuteStep.id}`, {
        estimateUnit: 'minutes',
      }),
    ).toMatchObject({ status: 200 });
    await batch('ada', own, [
      {
        kind: 'setEstimate',
        workItemId: refs['a11'],
        stepId: minuteStep.id,
        days: { optimistic: 40, realistic: 40, pessimistic: 40 },
      },
      {
        kind: 'setEstimate',
        workItemId: refs['a11'],
        stepId: workdayStep.id,
        days: { optimistic: 2, realistic: 2, pessimistic: 2 },
      },
    ]);
    const selected = await page(`fields=estimates&parentId=${refs['a1']}`);
    expect(selected.rows).toHaveLength(1);
    expect(selected.rows[0]).toHaveProperty('charged', {
      [minuteStep.id]: { unit: 'minutes', minutes: 40 },
      [workdayStep.id]: { unit: 'workdays', days: 2 },
    });
    for (const field of ['attempts', 'spans', 'span'])
      expect(selected.rows[0]).not.toHaveProperty(field);
    const parent = await page('fields=estimates&limit=1');
    expect(parent.rows[0]).not.toHaveProperty('nodeReadings');
    const outline = await page(`parentId=${refs['a1']}`);
    expect(outline.rows[0]).not.toHaveProperty('charged');
    const notes = await page(`fields=notes&parentId=${refs['a1']}`);
    expect(notes.rows[0]).not.toHaveProperty('charged');
  });

  it('refuses a stale cursor with 409 and an unknown parent with 404', async () => {
    const first = await page('limit=2');
    if (first.nextCursor === null) throw new Error('expected a second page');
    await batch('ada', own, [
      { kind: 'deleteWorkItem', workItemId: first.rows[1]?.id, strategy: 'cascade' },
    ]);
    expect(await rows('ada', own, `limit=2&cursor=${first.nextCursor}`)).toMatchObject({
      status: 409,
      body: { error: 'stale_cursor' },
    });
    expect(await rows('ada', own, `parentId=${foreignWorkItem}`)).toMatchObject({
      status: 404,
      body: { error: 'unknown_parent' },
    });
  });

  it('refuses every value outside the grammar with 400', async () => {
    for (const search of [
      'limit=0',
      'limit=201',
      'status=in_progress,finished',
      'fields=notes,cost',
      'depth=0',
      'depth=65',
      'q=%20',
      'cursor=%2B%2F',
      'cursor=bnVsbA', // JSON null is distinct from an absent cursor.
      'status=done&status=ready',
      'sort=name',
    ]) {
      const answer = await rows('ada', own, search);
      expect({ search, status: answer.status, body: answer.body }).toEqual({
        search,
        status: 400,
        body: { error: 'invalid_query' },
      });
    }
  });
});

describe('GET /api/work-packages/:id/work-items', () => {
  it('answers full=true byte for byte as the parameterless whole-tree read', async () => {
    const plain = await h.respond('ada', 'GET', `/api/work-packages/${own}/work-items`);
    const full = await h.respond('ada', 'GET', `/api/work-packages/${own}/work-items?full=true`);
    expect([plain.status, full.status]).toEqual([200, 200]);
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(
      new Uint8Array(await plain.arrayBuffer()),
    );
  });

  it('refuses any other query with 400', async () => {
    for (const search of ['full=false', 'full=1', 'limit=5', 'full=true&full=true']) {
      const answer = await h.call('ada', 'GET', `/api/work-packages/${own}/work-items?${search}`);
      expect({ search, status: answer.status, body: answer.body }).toEqual({
        search,
        status: 400,
        body: { error: 'invalid_query' },
      });
    }
  });
});

describe('GET /api/work-packages/:id/work-items/:workItemId', () => {
  it('answers one work item as the whole-tree read does, with its own slices', async () => {
    const id = refs['a11'] ?? '';
    const answer = await h.call('ada', 'GET', `/api/work-packages/${own}/work-items/${id}`);
    expect(answer.status).toBe(200);
    const { workItem } = answer.body as {
      workItem: TreeWorkItem & { updatedAt: number | null; slices: { workItemId: string }[] };
    };
    const inTree = (await wholeTree()).find((each) => each.id === id);
    if (inTree === undefined) throw new Error('the whole-tree read lacks the work item');
    const { updatedAt, slices, ...rest } = workItem;
    expect(rest).toEqual(inTree);
    expect(typeof updatedAt).toBe('number');
    expect(slices.every((slice) => slice.workItemId === id)).toBe(true);
  });

  it('answers an absent and a foreign work item alike', async () => {
    for (const [username, workPackageId, id] of [
      ['ada', own, 'nobody'],
      ['ada', own, foreignWorkItem],
      ['grace', own, refs['a'] ?? ''],
    ] as const) {
      expect(
        await h.call(username, 'GET', `/api/work-packages/${workPackageId}/work-items/${id}`),
      ).toMatchObject({ status: 404, body: { error: 'not_found' } });
    }
  });
});
