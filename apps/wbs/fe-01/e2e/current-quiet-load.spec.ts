import type { Page } from '@playwright/test';
import {
  listMembers,
  listProjects,
  listSpaces,
  readActiveOrganization,
  readPasswordSession,
  readProject,
  validateSchema,
} from '@wbs/contracts';

import { assertOrdinaryAccount, selectOrdinaryProject } from './ordinary-context';
import { expect, test } from './ordinary-test';

const screens = ['plan', 'organization', 'spaces', 'project settings'] as const;

function read(page: Page, origin: string, path: string) {
  return page.waitForResponse(
    (response) => response.request().method() === 'GET' && response.url() === origin + path,
  );
}

for (const screen of screens) {
  test(`loads ${screen} quietly with a real selected organization`, async ({
    page,
    ordinaryRun,
  }) => {
    const consoleNoise: string[] = [];
    const refusedRequests: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error')
        consoleNoise.push(`${message.type()}: ${message.text()}`);
    });
    page.on('pageerror', (error) => consoleNoise.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 400) {
        const path = new URL(response.url()).pathname;
        refusedRequests.push(`${response.request().method()} ${path} ${String(response.status())}`);
      }
    });

    const projectPath = readProject.path.replace(':id', encodeURIComponent(ordinaryRun.projectId));
    const paths = {
      plan: '/',
      organization: '/organization',
      spaces: '/spaces',
      'project settings': `/projects/${encodeURIComponent(ordinaryRun.projectId)}/settings`,
    };
    const reads = {
      plan: listProjects.path,
      organization: listMembers.path,
      spaces: listSpaces.path,
      'project settings': projectPath,
    };
    const { appOrigin } = ordinaryRun;
    const [sessionResponse, organizationResponse, screenResponse] = await Promise.all([
      read(page, appOrigin, readPasswordSession.path),
      read(page, appOrigin, readActiveOrganization.path),
      read(page, appOrigin, reads[screen]),
      page.goto(paths[screen]),
    ]);
    expect(sessionResponse.status()).toBe(200);
    expect(organizationResponse.status()).toBe(200);
    expect(screenResponse.status()).toBe(200);
    const session = await validateSchema(
      readPasswordSession.responses[0].schema,
      await sessionResponse.json(),
    );
    if (session.issues !== undefined) throw new Error('Invalid browser session response');
    const organization = await validateSchema(
      readActiveOrganization.responses[0].schema,
      await organizationResponse.json(),
    );
    if (organization.issues !== undefined) throw new Error('Invalid active organization response');
    const account = session.value.user;
    if (account === null) throw new Error('Active browser account is missing');
    expect(account.id).toBe(ordinaryRun.accountId);
    expect(session.value.features?.organizations).toBe(true);
    expect(organization.value.organizationId).toBe(ordinaryRun.organizationId);
    await assertOrdinaryAccount(page);

    if (screen === 'plan') {
      await selectOrdinaryProject(page);
    } else if (screen === 'organization') {
      const members = page.getByRole('list', { name: 'Members', exact: true });
      await expect(members.getByText(account.username, { exact: true })).toBeVisible();
    } else if (screen === 'spaces') {
      await expect(page.getByRole('textbox', { name: 'New space' })).toBeVisible();
    } else {
      const project = await validateSchema(
        readProject.responses[0].schema,
        await screenResponse.json(),
      );
      if (project.issues !== undefined) throw new Error('Invalid browser project response');
      expect(project.value.project.id).toBe(ordinaryRun.projectId);
      expect(project.value.project.organizationId).toBe(ordinaryRun.organizationId);
      await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
        project.value.project.name,
      );
    }
    await page.waitForLoadState('networkidle');
    // Proof: a startup GET for a missing Project failed the native settings case with HTTP 404.
    expect(refusedRequests).toEqual([]);
    // Proof: a startup console warning failed the native settings case with that warning.
    expect(consoleNoise).toEqual([]);
  });
}
