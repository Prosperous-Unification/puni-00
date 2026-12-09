import type { Page } from '@playwright/test';

/** Load one secure HTML document and record every subsequent intercepted request. */
export async function openOfflineProbe(page: Page, url: string, title: string): Promise<string[]> {
  const unexpectedRequests: string[] = [];
  await page.route('**/*', async (route) => {
    unexpectedRequests.push(route.request().url());
    await route.abort('blockedbyclient');
  });
  // Proof: serving this URL repeatedly let a POST to location.href pass all four Chromium probes.
  await page.route(
    url,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><title>${title}</title>`,
      }),
    { times: 1 },
  );
  await page.goto(url);
  return unexpectedRequests;
}
