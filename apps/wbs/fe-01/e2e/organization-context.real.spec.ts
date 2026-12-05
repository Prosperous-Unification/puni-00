import { expect, test } from '@playwright/test';
import {
  createProject,
  listProjects,
  loginPassword,
  readProject,
  validateSchema,
} from '@wbs/contracts';

/** Every API response here comes from bootBe01 and a disposable activated SQLite database. */
test('two tabs cannot redirect an A mutation into B', async ({ context, page }) => {
  const login = await context.request.post('/api/auth/login', {
    headers: { origin: 'http://localhost:7400' },
    data: { username: 'ada', password: 'correct-horse' },
  });
  expect(login.status()).toBe(200);
  const credential: unknown = await login.json();
  if (
    typeof credential !== 'object' ||
    credential === null ||
    !('token' in credential) ||
    typeof credential.token !== 'string'
  )
    throw new Error('native fixture login omitted its token');
  await context.addCookies([
    {
      name: '__Host-wbs_access',
      value: credential.token,
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.goto('/organization');
  await expect(page.getByRole('button', { name: 'Choose org-a' })).toBeVisible();
  await expect(page.getByText('Organization: org-a', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose org-a' }).click();
  await expect(page.getByText('Organization: org-a', { exact: true })).toBeVisible();
  const staleRead = await context.request.get('/api/teams', {
    headers: { 'X-WBS-Expected-Organization': 'org-a' },
  });
  expect(staleRead.status()).toBe(200);
  const created = await context.request.post('/api/projects', {
    headers: { origin: 'http://localhost:7400', 'X-WBS-Expected-Organization': 'org-a' },
    data: { name: 'Context A parent' },
  });
  expect(created.status()).toBe(201);
  const parent = (await created.json()) as { project: { id: string } };
  const second = await context.newPage();
  await second.goto('/organization');
  await expect(second.getByText('Organization: org-a', { exact: true })).toBeVisible();
  let release: (() => Promise<void>) | undefined;
  let signalHeld: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    signalHeld = resolve;
  });
  let delayed = false;
  await page.route('**/api/organization/active', async (route) => {
    if (route.request().method() !== 'GET' || delayed) {
      await route.continue();
      return;
    }
    delayed = true;
    const response = await route.fetch();
    release = () => route.fulfill({ response });
    if (signalHeld === undefined) throw new Error('held discovery signal is absent');
    signalHeld();
  });
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
  });
  await held;
  await second.getByText('Organization: org-a', { exact: true }).click();
  await second.getByRole('button', { name: 'Choose org-b' }).click();
  await expect(second.getByText('Organization: org-b', { exact: true })).toBeVisible();
  await expect(page.getByText('Organization: org-b', { exact: true })).toBeVisible();
  if (release === undefined) throw new Error('held discovery response is absent');
  await release();
  await expect(page.getByText('Organization: org-b', { exact: true })).toBeVisible();
  await expect(page.getByText('Organization: org-a', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/organization/active');
  const refused = await context.request.post('/api/work-packages', {
    headers: { origin: 'http://localhost:7400', 'X-WBS-Expected-Organization': 'org-a' },
    data: { name: 'stale A mutation', projectId: parent.project.id },
  });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: 'organization_context_changed' });
  const read = await context.request.get('/api/teams', {
    headers: { 'X-WBS-Expected-Organization': 'org-a' },
  });
  expect(read.status()).toBe(409);
  const workPackages = await context.request.get('/api/work-packages', {
    headers: { 'X-WBS-Expected-Organization': 'org-b' },
  });
  expect(workPackages.status()).toBe(200);
  expect(JSON.stringify(await workPackages.json())).not.toContain('stale A mutation');
  await second.close();
  await page.bringToFront();
  await page.getByRole('link', { name: 'Directory', exact: true }).click();
  await expect(page.getByLabel('New team', { exact: true })).toBeVisible();
  await page.getByLabel('New team', { exact: true }).fill('stale B team');
  let releaseMutation: (() => Promise<void>) | undefined;
  let signalMutation: (() => void) | undefined;
  const mutationHeld = new Promise<void>((resolve) => {
    signalMutation = resolve;
  });
  await page.route('**/api/directory/commands', (route) => {
    releaseMutation = () => route.continue();
    if (signalMutation === undefined) throw new Error('held mutation signal is absent');
    signalMutation();
  });
  let mutations = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/directory/commands'
    )
      mutations++;
  });
  const denied = page.waitForResponse(
    (response) => response.url().endsWith('/api/directory/commands') && response.status() === 409,
  );
  await page.getByRole('button', { name: 'Add team', exact: true }).click();
  await mutationHeld;
  // This selection emits no BroadcastChannel notice. The in-flight B request must retain B.
  const changed = await context.request.post('/api/organization/active', {
    headers: { origin: 'http://localhost:7400' },
    data: { organizationId: 'org-a' },
  });
  expect(changed.status()).toBe(200);
  if (releaseMutation === undefined) throw new Error('held mutation is absent');
  await releaseMutation();
  await denied;
  await expect(page.getByLabel('New team', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Organization: org-b', { exact: true })).toHaveCount(0);
  expect(mutations).toBe(1);
  await page.getByRole('button', { name: 'Check current organization' }).click();
  await expect(page.getByText('Organization: org-a', { exact: true })).toBeVisible();
  await expect(page.getByLabel('New team', { exact: true })).toBeVisible();
  const removed = await context.request.post('/api/__fixture/remove-a');
  expect(removed.status()).toBe(200);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByLabel('New team', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Organization: org-a', { exact: true })).toHaveCount(0);
  expect(mutations).toBe(1);
});

/** Fixture proof uses a seeded proven connection; no upstream IdP is contacted. */
test('browser provisioning token lifecycle releases the connection deletion blocker', async ({
  context,
  page,
}) => {
  const headers = { origin: 'http://localhost:7400', 'X-WBS-Expected-Organization': 'org-tokens' };
  const login = await context.request.post('/api/auth/login', {
    headers,
    data: { username: 'token-admin', password: 'correct-horse' },
  });
  expect(login.status()).toBe(200);
  const credential = (await login.json()) as { token: string };
  await context.addCookies([
    {
      name: '__Host-wbs_access',
      value: credential.token,
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.goto('/organization');
  await page.getByRole('button', { name: 'Choose org-tokens' }).click();
  const panel = page.getByRole('region', { name: 'Provisioning tokens' });
  await expect(panel.getByText('No provisioning tokens.')).toBeVisible();
  await panel.getByRole('button', { name: 'Refresh provisioning tokens' }).focus();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Issue provisioning token' })).toBeFocused();
  await panel.getByRole('button', { name: 'Issue provisioning token' }).click();
  const secret = panel.getByRole('textbox', { name: 'Provisioning token secret' });
  await expect(secret).toHaveValue(/^wbs_scim_[A-Za-z0-9_-]{43}$/);
  const issued = await context.request.get('/api/organization/provisioning-tokens', { headers });
  expect(issued.status()).toBe(200);
  const listed = (await issued.json()) as { tokens: { id: string; expiresAt: number | null }[] };
  expect(listed.tokens).toHaveLength(1);
  const first = listed.tokens.at(0);
  if (first === undefined) throw new Error('Issued provisioning token is absent');
  expect(JSON.stringify(listed)).not.toContain('wbs_scim_');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const issuedSecret = await secret.inputValue();
  await panel.getByRole('button', { name: `Revoke ${first.id}`, exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(secret).toBeFocused();
  await page.keyboard.press('ControlOrMeta+C');
  expect(await page.evaluate(async () => navigator.clipboard.readText())).toBe(issuedSecret);
  await panel.getByRole('button', { name: 'Dismiss secret' }).click();
  await panel.getByRole('button', { name: `Rotate ${first.id}`, exact: true }).click();
  await expect(secret).toHaveValue(/^wbs_scim_[A-Za-z0-9_-]{43}$/);
  const rotated = await context.request.get('/api/organization/provisioning-tokens', { headers });
  expect(rotated.status()).toBe(200);
  const successor = (await rotated.json()) as {
    tokens: { id: string; expiresAt: number | null }[];
  };
  expect(successor.tokens).toHaveLength(2);
  const previous = successor.tokens.find((token) => token.id === first.id);
  if (previous?.expiresAt === null || previous?.expiresAt === undefined)
    throw new Error('Rotation omitted previous expiry');
  await expect(
    panel.getByText(`Previous token expires: ${new Date(previous.expiresAt).toISOString()}`),
  ).toBeVisible();
  await expect(panel.getByRole('button', { name: `Rotate ${first.id}`, exact: true })).toHaveCount(
    0,
  );
  await expect(
    panel.getByRole('button', { name: `Revoke ${first.id}`, exact: true }),
  ).toBeEnabled();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await panel.getByRole('button', { name: 'Refresh provisioning tokens' }).click();
  await expect(secret).toHaveCount(0);
  await page.reload();
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(secret).toHaveCount(0);
  const signIn = page.getByRole('region', { name: 'Company sign-in' });
  const removal = signIn.getByRole('group', { name: 'Remove connection for tokens.test' });
  const instruction =
    'Removal was blocked by live provisioning tokens. Revoke all live tokens in Provisioning tokens, then try removing the connection again.';
  async function confirmRemoval(status: 204 | 409) {
    await signIn.getByRole('button', { name: 'Remove connection for tokens.test' }).click();
    await expect(removal).toContainText('tokens-saml');
    const reply = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname === '/api/organization/sso-connections/conn-tokens',
    );
    await removal.getByRole('button', { name: 'Confirm removal of tokens.test' }).click();
    const response = await reply;
    expect(response.request().headers()['x-wbs-expected-organization']).toBe('org-tokens');
    expect(response.status()).toBe(status);
    if (status === 409) {
      expect(await response.json()).toEqual({ error: 'provisioning_active' });
      await expect(signIn.getByRole('status')).toHaveText(instruction);
      await expect(signIn.getByText('tokens-saml', { exact: true })).toBeVisible();
    }
    await expect(removal).toHaveCount(0);
  }
  // Both overlap tokens remain live: the server must refuse the browser's confirmed removal.
  await confirmRemoval(409);
  for (const token of successor.tokens) {
    const row = panel
      .getByRole('listitem')
      .filter({ has: page.getByText(token.id, { exact: true }) });
    await expect(row.getByText('Revoked', { exact: true })).toHaveCount(0);
  }
  let revoked = 0;
  for (const token of successor.tokens) {
    const row = panel
      .getByRole('listitem')
      .filter({ has: page.getByText(token.id, { exact: true }) });
    await row.getByLabel('Token ID to revoke').fill(token.id);
    await row.getByRole('button', { name: `Revoke ${token.id}`, exact: true }).click();
    await expect(row.getByText('Revoked', { exact: true })).toBeVisible();
    ++revoked;
    if (revoked === 1) await confirmRemoval(409);
  }
  await expect(signIn.getByText('tokens-saml', { exact: true })).toBeVisible();
  await expect(removal).toHaveCount(0);
  await confirmRemoval(204);
  await expect(
    signIn.getByRole('button', { name: 'Remove connection for tokens.test' }),
  ).toHaveCount(0);
  await expect(signIn.getByRole('option', { name: 'tokens.test' })).toHaveCount(1);
  await expect(signIn.getByRole('status')).toHaveText('Connection removed.');
});

test('creates the first Project and Work Package from the Projects page', async ({
  context,
  page,
}) => {
  const origin = 'http://localhost:7400';
  const login = await context.request.post(loginPassword.path, {
    headers: { origin },
    data: { username: 'project-creator', password: 'correct-horse' },
  });
  expect(login.status()).toBe(200);
  const credential = await validateSchema(loginPassword.responses[0].schema, await login.json());
  if (credential.issues !== undefined) throw new Error('Invalid native browser login');
  await context.addCookies([
    {
      name: '__Host-wbs_access',
      value: credential.value.token,
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.goto('/organization');
  await page.getByRole('button', { name: 'Choose org-projects' }).click();
  await expect(page.getByText('Organization: org-projects', { exact: true })).toBeVisible();
  const before = await context.request.get(listProjects.path, {
    headers: { 'x-wbs-expected-organization': 'org-projects' },
  });
  expect(before.status()).toBe(200);
  expect(await before.json()).toEqual({ projects: [] });
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.getByText('No projects are available to you.', { exact: true })).toBeVisible();

  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === createProject.path)
      posts.push(request.url());
  });
  const create = page.getByRole('button', { name: 'New project', exact: true });
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await create.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Work package actions')).toBeFocused();
  await page.goBack();
  await expect(create).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel('Work package actions')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([]);
  await page.goBack();
  await create.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('First project');
  await dialog.getByRole('textbox', { name: 'First work package name' }).fill('First delivery');
  const response = page.waitForResponse(
    (reply) =>
      reply.request().method() === 'POST' && new URL(reply.url()).pathname === createProject.path,
  );
  await dialog.getByRole('button', { name: 'Create project' }).click();
  const created = await response;
  expect(created.status()).toBe(201);
  expect(await created.request().headerValue('x-wbs-expected-organization')).toBe('org-projects');
  expect(created.request().postDataJSON()).toEqual({
    name: 'First project',
    workPackage: { name: 'First delivery' },
  });
  const committed = await validateSchema(createProject.responses[0].schema, await created.json());
  if (committed.issues !== undefined || committed.value.workPackage === undefined)
    throw new Error('Native create did not return its committed Project and Work Package');
  expect(committed.value.workPackage.projectId).toBe(committed.value.project.id);
  expect(committed.value.project.organizationId).toBe('org-projects');
  const picker = page.getByRole('combobox', { name: 'Work package' });
  await expect(dialog).toBeHidden();
  await expect(picker).toHaveValue('First delivery');
  await page.reload();
  await expect(picker).toHaveValue('First delivery');
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([origin + createProject.path]);

  await page.goto('/projects');
  const settings = page.getByRole('link', { name: 'Project settings for First project' });
  await expect(settings).toBeVisible();
  const projectPath = readProject.path.replace(
    ':id',
    encodeURIComponent(committed.value.project.id),
  );
  const projectRead = page.waitForResponse(
    (reply) => reply.request().method() === 'GET' && new URL(reply.url()).pathname === projectPath,
  );
  await settings.click();
  await expect(page.getByRole('heading', { name: 'First project', exact: true })).toBeVisible();
  const readback = await projectRead;
  expect(readback.status()).toBe(200);
  const stored = await validateSchema(readProject.responses[0].schema, await readback.json());
  if (stored.issues !== undefined)
    throw new Error('Native settings read did not return the committed Project');
  expect(stored.value.project.workPackages).toEqual([
    { id: committed.value.workPackage.id, name: 'First delivery' },
  ]);
});
