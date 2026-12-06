import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen, within } from '@/testing/organization-render';
import { answerEmpty, answerJson as answer, stubServer } from '@/testing/stub-server';

import { SpacesPage } from './spaces-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function routed(ui: ReactNode) {
  const root = createRootRoute({ component: () => ui });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/spaces'] }),
  });
  render(<RouterProvider router={router} />);
}

const space = (id: string, name: string, workPackageCount = 0) => ({
  id,
  name,
  virtual: false,
  workPackageCount,
  revision: 0,
  createdById: 'u',
  createdAt: 1,
});

describe('the spaces page', () => {
  it('lists All projects first, then the spaces, and creates one', async () => {
    const sent = stubServer({
      'GET /api/spaces': [
        () => answer(200, { spaces: [space('s1', 'Launch', 2)], writable: true }),
        () =>
          answer(200, { spaces: [space('s1', 'Launch', 2), space('s2', 'Q3')], writable: true }),
      ],
      'POST /api/spaces': [() => answer(201, { space: space('s2', 'Q3') })],
    });
    routed(<SpacesPage nav={null} account={null} />);
    const list = await screen.findByRole('list', { name: 'Spaces' });
    await within(list).findByRole('link', { name: 'Launch' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['All projects', 'Launch']);
    expect(list.textContent).toContain('2 work packages');
    fireEvent.change(screen.getByLabelText('New space'), { target: { value: ' Q3 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Created Q3.')).toBeDefined();
    expect(sent.find(({ route }) => route === 'POST /api/spaces')?.body).toEqual({ name: ' Q3 ' });
    await within(list).findByRole('link', { name: 'Q3' });
  });

  it('offers a viewer no create, rename or delete', async () => {
    // Proof, observed 2026-09-29: with the create form drawn whatever
    // `writable` said, the viewer's page held the `New space` field.
    stubServer({
      'GET /api/spaces': [() => answer(200, { spaces: [space('s1', 'Launch')], writable: false })],
    });
    routed(<SpacesPage nav={null} account={null} />);
    await screen.findByRole('link', { name: 'Launch' });
    expect(screen.queryByLabelText('New space')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename Launch' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Launch' })).toBeNull();
  });

  it('renames and deletes, saying a refusal in place', async () => {
    stubServer({
      'GET /api/spaces': [
        () => answer(200, { spaces: [space('s1', 'Launch'), space('s2', 'Q3')], writable: true }),
      ],
      'PATCH /api/spaces/s1': [() => answer(409, { error: 'name_taken' })],
      'DELETE /api/spaces/s2': [() => answerEmpty(204)],
    });
    routed(<SpacesPage nav={null} account={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Launch' }));
    fireEvent.change(screen.getByLabelText('New name for Launch'), { target: { value: 'Q3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Another space already has that name.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Q3' }));
    expect(await screen.findByText('Deleted Q3. Its work packages are unchanged.')).toBeDefined();
  });

  it('renders the loading, empty and organization_required states', async () => {
    stubServer({ 'GET /api/spaces': [() => answer(200, { spaces: [], writable: true })] });
    routed(<SpacesPage nav={null} account={null} />);
    expect(await screen.findByText('Loading spaces…')).toBeDefined();
    expect(await screen.findByText('No spaces yet.')).toBeDefined();
    cleanup();
    stubServer({ 'GET /api/spaces': [() => answer(409, { error: 'organization_required' })] });
    routed(<SpacesPage nav={null} account={null} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Spaces need an organization.');
    expect(screen.getByText(/projects appear in All projects/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open All projects' })).toBeDefined();
  });

  it('gives the page up to the company sign-in when enforced SSO refuses it', async () => {
    stubServer({
      'GET /api/spaces': [
        () =>
          answer(403, {
            error: 'sso_required',
            organizationId: 'org_7f3a',
            login: '/api/auth/login?organization=acme-eu-2',
            link: true,
          }),
      ],
    });
    routed(<SpacesPage nav={null} account={null} />);
    const action = await screen.findByRole('link', { name: 'Sign in with your company' });
    expect(action.getAttribute('href')).toBe('/api/auth/login?organization=acme-eu-2');
    expect(screen.queryByRole('link', { name: 'All projects' })).toBeNull();
  });
});

describe('the spaces page, drawn', () => {
  it("draws every control with the chrome's rounded box, inside a card", async () => {
    stubServer({
      'GET /api/spaces': [
        () =>
          answer(200, { spaces: [space('s1', 'Launch', 2), space('s2', 'Q3')], writable: true }),
      ],
    });
    routed(<SpacesPage nav={null} account={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Launch' }));
    await screen.findByLabelText('New name for Launch');
    const controls = [...document.querySelectorAll('main button, main input, main select')];
    expect(controls.length).toBeGreaterThan(4);
    const unstyled = controls
      .filter((control) => !control.classList.contains('rounded-md'))
      .map((control) => control.getAttribute('aria-label') ?? (control.id || control.textContent));
    // Proof: 2026-10-12, restoring the bare Rename and Delete `<button>`s failed
    // this listing `Rename Q3` and `Delete Q3`.
    expect(unstyled).toEqual([]);
    expect(
      screen.getByRole('list', { name: 'Spaces' }).closest('.rounded-lg.border'),
    ).not.toBeNull();
  });
});

it('withdraws spaces on organization context refusal', async () => {
  stubServer({ 'GET /api/spaces': [() => answer(409, { error: 'organization_context_changed' })] });
  routed(<SpacesPage nav={null} account={null} />);
  expect(
    await screen.findByText('Your organization changed. Reload before making another change.'),
  ).toBeDefined();
  expect(screen.queryByRole('list', { name: 'Spaces' })).toBeNull();
  expect(screen.queryByLabelText('New space')).toBeNull();
});

it('keeps the Space visible when deletion would lose protected Steps', async () => {
  stubServer({
    'GET /api/spaces': [() => answer(200, { spaces: [space('s1', 'Launch', 2)], writable: true })],
    'DELETE /api/spaces/s1': [
      () =>
        answer(409, {
          error: 'step_nodes_in_use',
          count: 2,
          pairs: [
            {
              id: 'leaf',
              name: 'Estimate work',
              workPackageId: 'p2',
              stepId: 'scope-step',
              facts: ['estimate'],
            },
          ],
        }),
    ],
  });
  routed(<SpacesPage nav={null} account={null} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Launch' }));
  expect(
    await screen.findByText(
      'This change would make 2 Step nodes with protected data unavailable. For example, “Estimate work” (Step scope-step).',
    ),
  ).toBeDefined();
  expect(screen.getByRole('link', { name: 'Launch' })).toBeDefined();
});
