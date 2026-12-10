import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import console from 'node:console';
import process from 'node:process';

const root = resolve(import.meta.dir, '../..');
const plan = readFileSync(
  resolve(root, 'docs/wbs/testing/2026-08-11-manual-ui-testing-plan.md'),
  'utf8',
);
const ids = [...plan.matchAll(/^## ([A-D]\d+) — /gm)].map((match) => match[1]);
const expected = Object.entries({ A: 18, B: 10, C: 6, D: 15 }).flatMap(([group, count]) =>
  Array.from({ length: count }, (_, index) => group + (index + 1)),
);
assert.deepEqual(ids, expected);

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  const page = await browser.newPage({ locale: 'en-US', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/^https?:/, (route) => route.abort());
  const html = resolve(
    root,
    'docs/twilight-structure/research/unit-economics/factory-unit-economics.html',
  );
  await page.goto(pathToFileURL(html).href);
  const comparison = page.locator('details').filter({ has: page.locator('#cmp-p50') });
  assert.equal(await comparison.count(), 1);
  if (!(await comparison.evaluate((element) => element.open))) {
    await comparison.locator('summary').first().click();
  }
  assert.equal(await page.locator('#cmp-p50').innerText(), '$15.53');
  const choices = await page
    .locator('#serving option')
    .evaluateAll((options) => options.map((option) => option.value));
  assert.equal(choices.length, 15);
  const hints = new Set();
  for (const choice of choices) {
    await page.selectOption('#serving', choice);
    const hint = await page.locator('#serving-hint').innerText();
    assert.ok(hint.trim());
    hints.add(hint);
    assert.match(await page.locator('#kpis').innerText(), /Model tokens/);
  }
  assert.equal(hints.size, choices.length);
  await page.selectOption('#serving', choices[0]);
  const sliders = ['cache', 'process', 'tail', 'hrate', 'hmed', 'pmed'];
  for (const id of sliders) {
    const kpis = page.locator('#kpis');
    const before = await kpis.innerText();
    await page.locator('#' + id).evaluate((input) => {
      input.value = input.value === input.max ? input.min : input.max;
      input.dispatchEvent(new globalThis.Event('input', { bubbles: true }));
    });
    assert.notEqual(await kpis.innerText(), before, id);
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      caseIds: ids.length,
      defaultP50: '$15.53',
      servingScenarios: hints.size,
      sliders,
    }),
  );
} finally {
  await browser.close();
}
