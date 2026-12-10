import { createWorkPackage } from './create-work-package';
import { expect, type Locator, type Page, test } from './ordinary-test';
import { seedStepReadings } from './step-readings-seed';

/**
 * `work-item-status-and-facts` and `status-at-a-glance` in a browser: choosing
 * Done in the Status cell asks for the day in the completion prompt, and
 * confirming it strikes the row through, paints the status strip and the done
 * tint on it — pinned cells included — fills the Fact end with the day
 * confirmed, and stops the row's bar on the chart inside that day's axis cell,
 * whatever the estimate said.
 *
 * The plan is dated **weeks in the past** with a long estimate, so the engine's
 * finish stands well past today and the clip has something to clip. Every
 * assertion below is about what the browser drew, not what the payload said:
 * the unit suites hold the payload.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The reader's own calendar day, as the app reads it — local, never UTC. */
function localIsoDay(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${String(at.getFullYear())}-${month}-${day}`;
}

/** `shortIsoDate`'s reading of a day in the reader's own year: `12 Sep`. */
function shortDay(iso: string): string {
  const month = MONTHS.at(Number(iso.slice(5, 7)) - 1);
  if (month === undefined) throw new Error(`not a day: ${iso}`);
  return `${String(Number(iso.slice(8, 10)))} ${month}`;
}

/**
 * A Monday some weeks back, so the plan's first day and today are both on the
 * axis **and on screen**: the chart renders only the days in its viewport, so a
 * plan that reaches further than the window has cells nothing can measure.
 */
/**
 * The workday a fact end on `day` is drawn on: the day itself, or the Friday
 * before a weekend — `factEndStopOf` rolls back, so a run on a Saturday still
 * stops its bar in Friday's cell.
 */
function workdayOnOrBefore(iso: string): string {
  const at = new Date(`${iso}T12:00:00`);
  while (at.getDay() === 0 || at.getDay() === 6) at.setDate(at.getDate() - 1);
  return localIsoDay(at);
}

function mondayWeeksAgo(weeks: number): string {
  const at = new Date();
  at.setHours(12, 0, 0, 0);
  at.setDate(at.getDate() - weeks * 7);
  while (at.getDay() !== 1) at.setDate(at.getDate() - 1);
  return localIsoDay(at);
}

async function setDate(page: Page, label: string, day: string): Promise<void> {
  const box = page.getByLabel(label);
  await box.fill(day);
  await box.blur();
}

/** Turns a hidden column on from the `Columns` control and waits for its header. */
async function showColumn(page: Page, label: string, columnId: string): Promise<void> {
  await page.getByText('Columns', { exact: true }).click();
  await page.getByRole('checkbox', { name: label }).check();
  await expect(page.locator(`thead th[data-column="${columnId}"]`)).toHaveCount(1);
  await page.getByText('Columns', { exact: true }).click();
}

/** One dated root whose Dev estimate reaches a fortnight past today. */
async function seedALongRow(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'local-dev' })).toBeVisible();
  await createWorkPackage(page, 'Status browser evidence');
  await expect(page.getByRole('button', { name: 'Add work item' })).toBeVisible();
  await setDate(page, 'Work package start date', mondayWeeksAgo(2));
  await page.getByRole('button', { name: 'Add work item' }).click();
  await expect(page.getByLabel('Name of 010')).toBeVisible();
  const estimate = page.getByLabel('Dev estimate for 010');
  await estimate.fill('20');
  await estimate.blur();
  await expect(estimate).not.toHaveValue('');
}

async function openTheChart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Gantt', exact: true }).click();
  await expect(page.locator('[data-gantt-chart]')).toBeVisible();
  await expect(page.locator('[data-gantt-bar]').first()).toBeVisible();
}

/** A positive-area browser box or a failure naming the mark that vanished. */
async function boxOf(mark: Locator, name: string): Promise<{ left: number; right: number }> {
  const box = await mark.boundingBox();
  if (box === null) throw new Error(`${name} has no browser box`);
  expect(box.width, `${name} has no rendered width`).toBeGreaterThan(0);
  return { left: box.x, right: box.x + box.width };
}

test.describe('the Status list, in a browser', () => {
  test('opens over the rows below it, not under them', async ({ page }) => {
    // The Status cell is pinned since `status-at-a-glance`, so it is a
    // stacking context, and the next row's pinned cells paint over anything
    // hanging off it unless the cell is lifted while its list is open. The
    // proof above has one row and could not see this; Dany could
    // (2026-09-13: "i cannot see the status dropdown"). Two rows, and the
    // browser is asked what is really under the pointer at the list's lines.
    await seedALongRow(page);
    await page.getByRole('button', { name: 'Add work item' }).click();
    await expect(page.getByLabel('Name of 020')).toBeVisible();
    await showColumn(page, 'Status', 'status');
    // Links shown, as on Dany's plan: the Links cell fills its `<td>` with a
    // button, and that button — one row down, one pin to the right — is what
    // the list's lines were found under (`Unknown → <BUTTON Links for 030>`,
    // read off the real plan in Chromium, 2026-09-13). With Links hidden the
    // same scene passed with the lift deleted, so this line is what makes the
    // negative below a check that can fail.
    await showColumn(page, 'Links', 'refs');

    await page.getByRole('combobox', { name: 'Status of 010' }).click();
    const lines = page.getByRole('listbox', { name: 'Status for 010' }).getByRole('option');
    // A silent row is offered every settable status but Unknown, in the menu
    // order (`add-work-item-statuses`).
    await expect(lines).toHaveText(['Draft', 'Ready', 'In progress', 'On hold', 'Blocked', 'Done']);
    // Every line, and the first one is the check: it is the line that lies
    // over the next row, where the Links button would cover it — the last line
    // hangs below the table's final row with nothing under it, and sampled
    // alone it passed with the lift deleted (probed 2026-09-13:
    // `Unknown→BUTTON[Links for 020], Done→LI`).
    for (const name of ['Draft', 'Done']) {
      const line = lines.filter({ hasText: name });
      const box = await line.boundingBox();
      if (box === null) throw new Error(`the ${name} line has no browser box`);
      // The hand goes to the line, as a reader's does.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      // Proof: the `onOpenChange` write into the card store dropped from
      // `plan-columns/status.tsx`, and this fails on `Expected: "Unknown" ·
      // Received: ""` — the element under the pointer is `Links for 020`, the
      // next row's pinned Links button; watched in Chromium 2026-09-13.
      const underPointer = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.textContent ?? null,
        [box.x + box.width / 2, box.y + box.height / 2],
      );
      expect(underPointer, `the ${name} line is painted over`).toBe(name);
    }
  });
});

test.describe('marking a row done, in a browser', () => {
  test('asks for the day, then strikes and tints the row, fills the fact end and stops the bar', async ({
    page,
  }, testInfo) => {
    await seedALongRow(page);
    await showColumn(page, 'Status', 'status');
    await showColumn(page, 'Fact end', 'fact-end');
    await openTheChart(page);

    const before = await page.locator('[data-gantt-bar]').first().getAttribute('data-finish');
    if (before === null) throw new Error('the seeded bar carries no finish');
    await expect(page.locator('[data-gantt-bar][data-done="true"]')).toHaveCount(0);

    const status = page.getByRole('combobox', { name: 'Status of 010' });
    await expect(status).toHaveAttribute('data-status-value', 'unknown');
    // A button, not a text box: no caret on a click and nothing for the grid
    // to select on arrival (Dany, 2026-09-13: "it must not add cursor").
    // `selectionStart` is null on a control that supports no selection.
    await expect(status).toHaveJSProperty('selectionStart', null);
    const row = page.locator('tbody tr[data-row-id]').first();
    const titleInput = page.getByLabel('Name of 010');
    await titleInput.fill('**Signed off**');
    await titleInput.blur();
    const title = row.locator('td[data-column="name"] [data-cell-rendered] strong');
    await expect(title).toHaveText('Signed off');
    const titleInk = (element: Element) => {
      const style = getComputedStyle(element);
      return { color: style.color, weight: style.fontWeight };
    };
    const beforeDone = await title.evaluate(titleInk);
    const dragCell = row.locator('td[data-column="drag"]');
    const pinnedCell = row.locator('td[data-column="number"]');
    const unpinnedCell = row.locator('td[data-column="depends"]');
    const paintOf = (cell: Locator) =>
      cell.evaluate((node) => {
        const style = getComputedStyle(node);
        return { shadow: style.boxShadow, layer: style.backgroundImage };
      });
    // Before: no strip on the drag cell, and the tint layer is there but clear.
    const atRest = await paintOf(dragCell);
    expect(atRest.shadow, 'an unknown row already wears a strip').not.toMatch(
      /3px 0px 0px 0px inset/,
    );
    expect((await paintOf(pinnedCell)).layer).toMatch(/linear-gradient\(rgba\(0, 0, 0, 0\)/);

    const chooseDone = async (): Promise<void> => {
      await status.click();
      await page
        .getByRole('listbox', { name: 'Status for 010' })
        .getByRole('option', { name: 'Done' })
        .click();
    };
    // The browser's own day, not this process's: Playwright runs Chromium in
    // UTC while the runner keeps the host's zone, and after 21:00 in Kyiv the
    // two are a day apart. The day the prompt offers and the day the Fact end
    // shows are both the browser's.
    const today = await page.evaluate(() => {
      const at = new Date();
      const month = String(at.getMonth() + 1).padStart(2, '0');
      const day = String(at.getDate()).padStart(2, '0');
      return `${String(at.getFullYear())}-${month}-${day}`;
    });

    // Done asks first. Escape leaves the row as it was and puts the focus back
    // in the cell that asked — the one focus question jsdom cannot answer.
    await chooseDone();
    const prompt = page.getByRole('dialog', { name: 'Set 010 to Done' });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByLabel('Finished on')).toHaveValue(today);
    await page.keyboard.press('Escape');
    await expect(prompt).toHaveCount(0);
    await expect(status).toHaveAttribute('data-status-value', 'unknown');
    await expect(status).toBeFocused();

    await chooseDone();
    await expect(prompt).toBeVisible();
    await prompt.getByRole('button', { name: 'Set to Done' }).click();

    await expect(status).toHaveAttribute('data-status-value', 'done');
    await expect(page.getByLabel('Fact end of 010')).toHaveValue(shortDay(today));
    await expect(page.locator('tbody tr[data-row-done="true"]')).toHaveCount(1);
    await expect(row).toHaveAttribute('data-row-status', 'done');
    // The strip, drawn as the drag cell's inset shadow beside the separator …
    expect((await paintOf(dragCell)).shadow).toMatch(/3px 0px 0px 0px inset/);
    // … and the tint on a pinned and an unpinned cell alike: both carry the
    // layer, and neither layer is clear any more.
    // Proof: the gradient dropped from `ROW_BACKGROUND` in `table-frame.ts`,
    // and the run fails at the pinned cell's at-rest check above — `Expected
    // pattern: /linear-gradient\(rgba\(0, 0, 0, 0\)/ · Received string: "none"`
    // — a pinned cell with no layer for the tint to land in while the cells
    // beside it carry one; watched in Chromium 2026-09-13.
    for (const [cell, name] of [
      [pinnedCell, 'pinned'],
      [unpinnedCell, 'unpinned'],
    ] as const) {
      const painted = await paintOf(cell);
      expect(painted.layer, `the ${name} cell has no tint layer`).toMatch(/linear-gradient/);
      expect(painted.layer, `the ${name} cell's tint is clear`).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    }
    const doneRow = page.locator('tbody tr[data-row-done="true"]');
    const nameDecoration = await doneRow
      .locator('td[data-column="name"] [data-cell-rendered]')
      .evaluate((name) => getComputedStyle(name).textDecorationLine);
    expect(nameDecoration, 'the done row’s name keeps its original decoration').toBe('none');
    // Proof: applying the muted number color to the title changed its measured ink.
    expect(await title.evaluate(titleInk)).toEqual(beforeDone);
    const number = doneRow.locator('[data-number]').first();
    const mutedInk = await number.evaluate((element) => {
      const reference = document.createElement('span');
      reference.style.color = 'var(--muted-foreground)';
      element.insertAdjacentElement('afterend', reference);
      const color = getComputedStyle(reference).color;
      reference.remove();
      return color;
    });
    // Proof: a transparent number retained its strike but failed this color check.
    await expect(number).toHaveCSS('color', mutedInk);
    await expect(number).toHaveCSS('text-decoration-line', /line-through/);

    // One bar for the row, done, stopping earlier than the estimate did …
    const bar = page.locator('[data-gantt-bar][data-done="true"]');
    await expect(bar).toHaveCount(1);
    await expect(page.locator('[data-gantt-bar]')).toHaveCount(1);
    const after = await bar.getAttribute('data-finish');
    if (after === null) throw new Error('the done bar carries no finish');
    expect(Number(after), 'the done bar reaches as far as the estimate did').toBeLessThan(
      Number(before),
    );
    // … and its right edge inside the fact end's axis cell — today's, or the
    // Friday's on a weekend run — within a pixel of nudge.
    const drawn = await boxOf(bar, 'the done bar');
    const factDay = workdayOnOrBefore(today);
    const factCell = await boxOf(
      page.locator(`[data-axis-date="${factDay}"]`),
      `the axis cell of ${factDay}`,
    );
    expect(drawn.right, 'the done bar stops before the fact end’s cell').toBeGreaterThan(
      factCell.left,
    );
    expect(drawn.right, 'the done bar reaches past the fact end’s cell').toBeLessThanOrEqual(
      factCell.right + 1,
    );
    await expect(bar).toHaveAttribute('aria-label', /Done — drawn over what happened/);
    // The picture, for whoever reads the run: the struck row, the filled fact
    // end, and the done bar with its mark — what the assertions above measured.
    const shot = testInfo.outputPath('done-row.png');
    await page.screenshot({ path: shot });
    await testInfo.attach('the done row and its bar', { path: shot, contentType: 'image/png' });

    await page.getByText('Columns', { exact: true }).click();
    await page.getByRole('checkbox', { name: 'Status' }).uncheck();
    await expect(page.locator('thead th[data-column="status"]')).toHaveCount(0);
    await page.getByText('Columns', { exact: true }).click();
    await page.getByRole('button', { name: 'Add work item' }).click();
    const depends = page.getByLabel('Add a dependency to 020');
    await depends.click();
    await depends.fill('010');
    await depends.press('Enter');
    await page.getByLabel('Name of 020').click();
    await page.getByLabel('Name of 020').blur();

    await expect(row).toHaveAttribute('data-row-status', 'done');
    expect((await paintOf(dragCell)).shadow).toMatch(/3px 0px 0px 0px inset/);
    const doneTint = (await paintOf(pinnedCell)).layer;
    expect(doneTint).toMatch(/linear-gradient/);
    expect(doneTint).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    await expect(row).not.toHaveAttribute('data-dep-lit', 'true');
    const restGround = await pinnedCell.evaluate((cell) => getComputedStyle(cell).backgroundColor);
    const dependencyGround = await row.evaluate((element) => {
      const cell = element.querySelector('td');
      if (cell === null) throw new Error('the done row has no cell');
      const reference = document.createElement('span');
      reference.style.backgroundColor = 'var(--grid-dep-lit)';
      cell.append(reference);
      const color = getComputedStyle(reference).backgroundColor;
      reference.remove();
      return color;
    });
    expect(dependencyGround).not.toBe(restGround);
    await page.getByRole('button', { name: 'Stop 020 waiting for 010' }).hover();
    await expect(row).toHaveAttribute('data-dep-lit', 'true');
    // Proof: excluding done rows from the dependency background rule left the attribute intact and failed the color assertion.
    for (const cell of [pinnedCell, unpinnedCell]) {
      await expect(cell).toHaveCSS('background-color', dependencyGround);
      await expect(cell).toHaveCSS('background-image', doneTint);
    }
  });
});

test.describe('holding and starting a row, in a browser (add-work-item-statuses)', () => {
  test('holds a row from its menu, paints the hold on its strip, then starts it with Started on alone', async ({
    page,
  }) => {
    await seedALongRow(page);
    await showColumn(page, 'Status', 'status');
    const row = page.locator('tbody tr[data-row-id]').first();
    const dragCell = row.locator('td[data-column="drag"]');
    const stripOf = () => dragCell.evaluate((node) => getComputedStyle(node).boxShadow);
    const tokenColour = (token: string) =>
      page.evaluate((name) => {
        // The token resolved the way the strip resolves it: through a probe
        // element's computed colour, so both sides are the browser's own form.
        const probe = document.createElement('span');
        probe.style.color = `var(${name})`;
        document.body.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      }, token);

    await page.getByRole('button', { name: 'Actions for 010' }).click();
    await page.getByRole('menuitem', { name: 'Set status to On hold' }).click();
    await expect(row).toHaveAttribute('data-row-status', 'on_hold');
    await expect(page.getByRole('combobox', { name: 'Status of 010' })).toHaveValue('‖');
    // Proof: the `on_hold` strip rule's selector struck in `styles.css`, and
    // this failed on `Expected substring: "oklch(0.58 0.1 300)" · Received
    // string: "oklch(0.929 0.013 255.508) -1px -1px 0px 0px inset"` — the row
    // separator alone; watched in Chromium 2026-09-29.
    expect(await stripOf()).toContain(await tokenColour('--status-on-hold'));

    await page.getByRole('button', { name: 'Actions for 010' }).click();
    const statuses = page.getByRole('menuitem').filter({ hasText: /^Set status to / });
    await expect(statuses).toHaveText([
      'Set status to Draft',
      'Set status to Ready',
      'Set status to In progress',
      'Set status to Blocked',
      'Set status to Done',
      'Set status to Unknown',
    ]);
    await page.getByRole('menuitem', { name: 'Set status to In progress' }).click();

    const prompt = page.getByRole('dialog', { name: 'Set 010 to In progress' });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByLabel('Started on')).toBeVisible();
    await expect(prompt.getByLabel('Finished on')).toHaveCount(0);
    await prompt.getByRole('button', { name: 'Set to In progress' }).click();

    await expect(row).toHaveAttribute('data-row-status', 'in_progress');
    expect(await stripOf()).toContain(await tokenColour('--status-in-progress'));
  });
});

test.describe('each status on the chart, in a browser (add-work-item-statuses)', () => {
  test('a held row says On hold and draws no bar, its successor is hatched, and a blocked bar is outlined red', async ({
    page,
  }, testInfo) => {
    await seedALongRow(page);
    await page.getByRole('button', { name: 'Add work item' }).click();
    const estimate = page.getByLabel('Dev estimate for 020');
    await estimate.fill('5');
    await estimate.blur();
    await expect(estimate).not.toHaveValue('');
    const depends = page.getByLabel('Add a dependency to 020');
    await depends.click();
    await depends.fill('010');
    await depends.press('Enter');
    await expect(page.getByRole('button', { name: /^Stop 020 waiting for / })).toHaveCount(1);

    await page.getByRole('button', { name: 'Actions for 010' }).click();
    await page.getByRole('menuitem', { name: 'Set status to On hold' }).click();
    await expect(page.locator('tbody tr[data-row-id]').first()).toHaveAttribute(
      'data-row-status',
      'on_hold',
    );
    await openTheChart(page);

    // 020's two bars, Dev and its unestimated QA, and none of 010's: 010 is
    // out of the schedule and says so in its row.
    await expect(page.locator('[data-gantt-bar]')).toHaveCount(2);
    const held = page.locator('[data-gantt-held]');
    await expect(held).toHaveText('On hold');
    await boxOf(held, 'the On hold word');
    const hatched = page.locator('[data-gantt-bar][data-blocked-by-proxy="true"]');
    await expect(hatched).toHaveCount(2);
    const devBar = hatched.first();
    await expect(devBar).toHaveAttribute('aria-label', /Blocked by proxy — waiting on 010/);
    // The hatch is painted over the bar, edge to edge: measured, not assumed.
    // Within a pixel and a half: the bar's box carries its 2px outline's
    // half-pixel overhang, the hatch's does not.
    const bar = await boxOf(devBar, 'the hatched bar');
    // Both are drawn off the same bars in the same order, so the first hatch
    // is the first hatched bar's.
    const hatch = await boxOf(page.locator('[data-gantt-bar-hatch]').first(), 'the hatch');
    expect(
      Math.abs(hatch.left - bar.left),
      'the hatch starts where the bar does',
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(hatch.right - bar.right),
      'the hatch stops where the bar does',
    ).toBeLessThanOrEqual(1.5);
    const shotHeld = testInfo.outputPath('held-and-hatched.png');
    await page.screenshot({ path: shotHeld });
    await testInfo.attach('a held row and the bar it stops', {
      path: shotHeld,
      contentType: 'image/png',
    });

    await page.getByRole('button', { name: 'Actions for 010' }).click();
    await page.getByRole('menuitem', { name: 'Set status to Blocked' }).click();
    const blocked = page.locator('[data-gantt-bar][data-blocked="true"]');
    await expect(blocked).toHaveCount(2);
    await expect(page.locator('[data-gantt-held]')).toHaveCount(0);
    expect(await blocked.first().evaluate((rect) => getComputedStyle(rect).stroke)).toBe(
      'rgb(220, 38, 38)',
    );
    await expect(page.locator('[data-gantt-bar][data-blocked-by-proxy="true"]')).toHaveCount(2);
    // The arrow leaving the blocked bar, in the blocked red, whichever kind of
    // dependency the cell wrote.
    // The switch only when the arrows are not already on: pressing it turns them off.
    if ((await page.locator('path[data-gantt-arrow]').count()) === 0) {
      await page.locator('[data-gantt-detail-toggle]').click();
    }
    const leaving = page.locator('path[data-gantt-arrow][data-blocked="true"]');
    await expect(leaving).toHaveCount(1);
    expect(await leaving.evaluate((path) => getComputedStyle(path).stroke)).toBe(
      'rgb(220, 38, 38)',
    );
    const shotBlocked = testInfo.outputPath('blocked.png');
    await page.screenshot({ path: shotBlocked });
    await testInfo.attach('a blocked row and the bar it stops', {
      path: shotBlocked,
      contentType: 'image/png',
    });
  });
});

test.describe('status colours on table surfaces, in a browser (add-work-item-statuses)', () => {
  test('every status glyph clears 4.5:1 on the table surfaces it can occupy', async ({
    page,
  }, testInfo) => {
    await seedALongRow(page);
    await page.getByRole('button', { name: 'Add work item' }).click();
    await showColumn(page, 'Status', 'status');
    const rows = page.locator('tbody tr[data-row-id]');
    await expect(rows).toHaveCount(2);
    const ratios: Record<string, Record<string, number>> = {};
    const tokens = [
      '--status-draft',
      '--status-ready',
      '--status-in-progress',
      '--status-blocked-by-proxy',
      '--status-on-hold',
      '--status-blocked',
      '--status-done',
      // The two node readings no status shares (`step-node-readings` D4): the
      // corner glyph is text on these same surfaces.
      '--reading-waiting',
      '--reading-skipped',
    ];
    const measure = async (surface: string, rowIndex: number): Promise<void> => {
      // Cell backgrounds fade for 100ms when a row changes state.
      await page.waitForTimeout(150);
      ratios[surface] = await rows.nth(rowIndex).evaluate((row, statusTokens) => {
        const cell = row.querySelector('td[data-column="status"]');
        const glyph = cell?.querySelector('input[data-status-value]');
        if (!(cell instanceof HTMLTableCellElement) || !(glyph instanceof HTMLInputElement)) {
          throw new Error('status glyph or its painted cell is absent');
        }
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context === null) throw new Error('no 2d canvas in this browser');
        const pixel = (): [number, number, number] => {
          const rgba = context.getImageData(0, 0, 1, 1).data;
          if (rgba[3] !== 255) throw new Error('table surface is not opaque');
          return [rgba[0], rgba[1], rgba[2]];
        };
        const paint = (colour: string): void => {
          context.fillStyle = colour;
          context.fillRect(0, 0, 1, 1);
        };
        const cellStyle = getComputedStyle(cell);
        if (!cellStyle.backgroundImage.startsWith('linear-gradient(')) {
          throw new Error('status cell has no row-tint background layer');
        }
        context.clearRect(0, 0, 1, 1);
        paint(cellStyle.backgroundColor);
        // The first background image is a uniform gradient of --row-tint.
        // Paint it over the resolved --cell-bg so its alpha is composited.
        paint(cellStyle.getPropertyValue('--row-tint'));
        const surfacePixel = pixel();
        const channel = (value: number): number => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        };
        const luminance = ([red, green, blue]: [number, number, number]): number =>
          0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
        const ground = luminance(surfacePixel);
        return Object.fromEntries(
          statusTokens.map((token) => {
            glyph.style.color = `var(${token})`;
            const inkColour = getComputedStyle(glyph).color;
            context.clearRect(0, 0, 1, 1);
            paint(inkColour);
            const ink = luminance(pixel());
            return [token, (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05)];
          }),
        );
      }, tokens);
    };
    for (const tinted of [false, true]) {
      if (tinted) {
        await rows.evaluateAll((paintedRows) => {
          for (const row of paintedRows) row.setAttribute('data-row-status', 'done');
        });
      }
      const prefix = tinted ? 'done tint' : 'plain';
      for (const [index, parity] of ['normal', 'banded'].entries()) {
        const row = rows.nth(index);
        await expect(row).toHaveAttribute('data-row-parity', parity === 'normal' ? 'odd' : 'even');
        if (tinted) await expect(row).toHaveAttribute('data-row-status', 'done');
        await page.mouse.move(0, 0);
        await measure(`${prefix} ${parity}`, index);
        await row.hover();
        await expect(row).toHaveAttribute('data-row-lit', 'true');
        await measure(`${prefix} ${parity} hover`, index);
        await page.mouse.move(0, 0);
        await row.evaluate((element) => {
          element.setAttribute('data-row-lit', 'true');
        });
        await expect(row).toHaveAttribute('data-row-lit', 'true');
        await measure(`${prefix} ${parity} highlighted`, index);
        await row.evaluate((element) => {
          element.removeAttribute('data-row-lit');
        });
      }
    }
    await testInfo.attach('status colour contrast', {
      body: JSON.stringify(ratios, null, 2),
      contentType: 'application/json',
    });
    // Proof: restoring the old --status-done L 0.54 in styles.css made this
    // browser test fail on the plain hovered row at 3.973500377557369:1.
    for (const [surface, colours] of Object.entries(ratios)) {
      for (const [token, measured] of Object.entries(colours)) {
        expect(measured, `${token} glyph on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

test.describe('node readings in the step cells, in a browser (step-node-readings D4)', () => {
  test('draws a waiting QA glyph in its step cell corner, clear of the figure and initials', async ({
    page,
  }) => {
    await seedStepReadings(page);
    const box = page.getByLabel('QA estimate for 010');
    const cell = box.locator('xpath=ancestor::*[@data-final][1]');
    const corner = cell.locator('[data-node-reading]');
    await expect(corner).toHaveAttribute('data-node-reading', 'waiting');
    await expect(corner.locator('[aria-hidden="true"]')).toHaveText('◇');
    await expect(box).toHaveAccessibleDescription(/^Reading: Waiting/);
    // The token resolved, not a fallback: the glyph is ready's hue.
    const painted = await corner.evaluate((mark) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--reading-waiting)';
      mark.parentElement?.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return { drawn: getComputedStyle(mark).color, expected };
    });
    expect(painted.drawn).toBe(painted.expected);
    // Dev reads done beside it, and the row's Status keeps the fold.
    await expect(
      page
        .getByLabel('Dev estimate for 010')
        .locator('xpath=ancestor::*[@data-final][1]')
        .locator('[data-node-reading]'),
    ).toHaveAttribute('data-node-reading', 'done');

    const glyph = await boxOf(corner.locator('[aria-hidden="true"]'), 'the waiting glyph');
    const td = await boxOf(cell.locator('xpath=ancestor::td[1]'), 'the QA cell');
    expect(glyph.right, 'the glyph stays inside its cell').toBeLessThanOrEqual(td.right);
    for (const [name, mark] of [
      ['the QA figure', cell.locator('[data-folded-final]')],
      ['the assignee initials', cell.locator('[data-folded-assignee]')],
    ] as const) {
      if ((await mark.count()) === 0) continue;
      const drawn = await boxOf(mark, name);
      expect(glyph.left, `the glyph clears ${name}`).toBeGreaterThanOrEqual(drawn.right);
    }
  });

  // The captures the readings are reviewed by eye from (UI acceptance): CI
  // keeps `test-results`, so these land in the pixels artifacts.
  test('shows the readings and the waiting card in light, dark and at 390px', async ({
    page,
  }, testInfo) => {
    await seedStepReadings(page);
    const qa = page.getByLabel('QA estimate for 010');
    await expect(
      qa.locator('xpath=ancestor::*[@data-final][1]').locator('[data-node-reading]'),
    ).toHaveAttribute('data-node-reading', 'waiting');
    await page.screenshot({ path: testInfo.outputPath('readings-table-light.png') });

    await qa.locator('..').hover();
    const card = page.locator('[role="tooltip"]').first();
    await expect(card).toContainText('Waiting');
    await expect(card).toContainText('3 attempts, last cancelled');
    await page.screenshot({ path: testInfo.outputPath('readings-card-waiting-qa.png') });
    await page.mouse.move(0, 0);

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: testInfo.outputPath('readings-table-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    await page.setViewportSize({ width: 390, height: 844 });
    // The phone's card lists the steps one per line; QA's line on 010 carries
    // the waiting reading the table drew in the cell's corner.
    const qaLine = page
      .getByLabel('QA estimate for 010')
      .locator('xpath=ancestor::*[@data-step][1]')
      .locator('[data-card-reading]');
    await expect(qaLine).toHaveAttribute('data-card-reading', 'waiting');
    await expect(qaLine.locator('[aria-hidden="true"]')).toHaveText('◇');
    await expect(qaLine.locator('.sr-only')).toHaveText('Reading: Waiting');
    await page.screenshot({ path: testInfo.outputPath('readings-table-390.png'), fullPage: true });
  });
});
