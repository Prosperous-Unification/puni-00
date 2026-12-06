import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRouter } from '@/app-router';
import { AppFaultBoundary } from '@/components/chrome/app-fault';
import { FaultBoundary } from '@/components/chrome/fault-boundary';
import { ScopedSteps } from '@/components/organization/scoped-steps';
import { StepsPanel } from '@/components/organization/steps-panel';
import { ProjectPicker } from '@/components/projects/project-picker';
import type { ResourceScope } from '@/lib/organization-context';
import { fakeDirectoryApi } from '@/modules/directory/fake-directory-api';
import { OrganizationResourcesProvider } from '@/runtime/organization-resources';
import { installSessionRuntime } from '@/runtime/session-runtime';
import { installWorkPackageRuntime } from '@/runtime/work-package-runtime';
import { publishApplicationRuntimeForEachTest, render } from '@/testing/live-application';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@/testing/organization-render';
import { refusingApi } from '@/testing/refusing-api';
import { answerEmpty, answerJson, stubServer } from '@/testing/stub-server';

publishApplicationRuntimeForEachTest();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const project = {
  id: 'project-a',
  organizationId: 'org-a',
  spaceId: 'space-a',
  spacePosition: 10,
  name: 'Mars',
  revision: 1,
  createdAt: 1,
  updatedAt: null,
  createdBy: 'user-a',
  workPackageCount: 0,
  workPackages: [],
};
const space = {
  id: 'space-a',
  name: 'Q3',
  virtual: false,
  projectCount: 0,
  workPackageCount: 0,
  revision: 1,
  createdById: 'user-a',
  createdAt: 1,
};
const story = { id: 'story', name: 'Story' },
  spike = { id: 'spike', name: 'Spike' };
const dev = {
  id: 'dev',
  organizationId: 'org-a',
  code: 'dev',
  name: 'Development',
  position: 10,
  defaultEstimateUnit: 'workdays',
  defaultAllowanceBps: 0,
  definedAt: { scopeKind: 'organization', scopeId: 'org-a' },
  origin: 'authored',
};
const qa = {
  ...dev,
  id: 'qa',
  code: 'qa',
  name: 'QA',
  position: 20,
  definedAt: { scopeKind: 'space', scopeId: 'space-a' },
};
const review = {
  ...dev,
  id: 'review',
  code: 'review',
  name: 'Review',
  position: 30,
  definedAt: { scopeKind: 'project', scopeId: 'project-a' },
};
const orgBinding = {
  bindingId: 'org-dev',
  organizationId: 'org-a',
  stepId: 'dev',
  scopeKind: 'organization',
  scopeId: 'org-a',
  workItemTypeId: null,
  position: 10,
  origin: 'authored',
};
const spaceBinding = {
  ...orgBinding,
  bindingId: 'space-qa',
  stepId: 'qa',
  scopeKind: 'space',
  scopeId: 'space-a',
  workItemTypeId: 'story',
};
const projectBinding = {
  ...orgBinding,
  bindingId: 'project-review',
  stepId: 'review',
  scopeKind: 'project',
  scopeId: 'project-a',
  workItemTypeId: 'story',
};
const redundantBinding = {
  ...orgBinding,
  bindingId: 'project-dev',
  scopeKind: 'project',
  scopeId: 'project-a',
};
const catalogue = {
  definitions: [dev, qa, review],
  bindings: [orgBinding, spaceBinding, projectBinding, redundantBinding],
};
const via = ({ bindingId, scopeKind, scopeId, workItemTypeId }: typeof orgBinding) => ({
  bindingId,
  scopeKind,
  scopeId,
  workItemTypeId,
});
const untyped = {
  steps: [
    {
      stepId: 'dev',
      code: 'dev',
      name: 'Development',
      via: [via(orgBinding), via(redundantBinding)],
    },
  ],
};
const typed = {
  steps: [
    ...untyped.steps,
    {
      stepId: 'qa',
      code: 'qa',
      name: 'QA',
      via: [
        { bindingId: 'space-qa', scopeKind: 'space', scopeId: 'space-a', workItemTypeId: 'story' },
      ],
    },
    {
      stepId: 'review',
      code: 'review',
      name: 'Review',
      via: [
        {
          bindingId: 'project-review',
          scopeKind: 'project',
          scopeId: 'project-a',
          workItemTypeId: 'story',
        },
      ],
    },
  ],
};

const defaultProvenance = { level: 'default' };
const projectProvenance = { level: 'project', id: 'project-a' };
const factorRoute = '/api/projects/project-a/settings';
const factorResponse = (
  value: number,
  provenance: { level: string; id?: string } = defaultProvenance,
) =>
  answerJson(200, {
    settings: {
      budgetFactor: { value, provenance },
      timezone: { value: 'UTC', provenance: defaultProvenance },
      pertWeights: {
        value: { optimistic: 1, realistic: 4, pessimistic: 1 },
        provenance: defaultProvenance,
      },
      allowedWorkItemTypes: { value: [], provenance: defaultProvenance },
      calendarMarkers: [],
    },
  });

function serve(overrides: Parameters<typeof stubServer>[0] = {}) {
  return stubServer({
    'GET /api/projects/project-a/settings': [() => factorResponse(1)],
    'GET /api/projects/project-b/settings': [() => factorResponse(1)],
    'GET /api/projects/project-a': [() => answerJson(200, { project })],
    'GET /api/projects/project-b': [
      () => answerJson(200, { project: { ...project, id: 'project-b', name: 'Venus' } }),
    ],
    'GET /api/organization/steps': [() => answerJson(200, catalogue)],
    'GET /api/work-item-types': [() => answerJson(200, { workItemTypes: [story, spike] })],
    'GET /api/projects/project-a/steps': [() => answerJson(200, untyped)],
    'GET /api/projects/project-b/steps': [() => answerJson(200, { steps: [] })],
    'GET /api/spaces/space-a': [
      () =>
        answerJson(200, {
          space,
          writable: false,
          projects: [],
          personIds: [],
          serviceTeamIds: [],
        }),
    ],
    'GET /api/spaces/space-a/in-progress': [
      () => answerJson(200, { items: [], truncated: false, unavailable: [] }),
    ],
    'GET /api/spaces/all': [
      () =>
        answerJson(200, {
          space: {
            ...space,
            id: 'all',
            name: 'All projects',
            virtual: true,
            createdById: null,
            createdAt: null,
            revision: 0,
          },
          writable: false,
          projects: [],
          personIds: [],
          serviceTeamIds: [],
        }),
    ],
    'GET /api/spaces/all/in-progress': [
      () => answerJson(200, { items: [], truncated: false, unavailable: [] }),
    ],
    ...overrides,
  });
}
function mount(path: string, expectedFault?: string, active = true, productionBoundary = false) {
  const organization = active
    ? { kind: 'active' as const, organizationId: 'org-a' }
    : { kind: 'legacy' as const };
  const scope: ResourceScope = { organization, isCurrent: () => true, refuse: vi.fn() };
  const owned = installSessionRuntime({
    userId: 'user-a',
    organization,
    resourceScope: scope,
    directoryApi: fakeDirectoryApi(),
    catalogRoutes: refusingApi({}),
    workPackageSourceFor: () => {
      throw Error('Settings must not invent or open a work package');
    },
    isCurrent: () => true,
    installWorkPackage: installWorkPackageRuntime,
    budgetMs: 1000,
  });
  const history = createMemoryHistory({ initialEntries: [path] });
  const surface = (
    <AppRouter
      session={owned.services}
      presence={() => null}
      account={<span>Account</span>}
      history={history}
    />
  );
  render(
    productionBoundary ? (
      <AppFaultBoundary>{surface}</AppFaultBoundary>
    ) : (
      <FaultBoundary
        logAs="scoped step owner test"
        resetKey="owner"
        discloses={(cause) => {
          let current = cause;
          while (current instanceof Error) {
            if (current.message === expectedFault) return 'Expected owner fault.';
            current = current.cause;
          }
          return null;
        }}
        fallback={(fault) => <p role="alert">{fault.sentence}</p>}
      >
        {surface}
      </FaultBoundary>
    ),
  );
  return { history, scope };
}
async function draft(scopeName: string) {
  const panel = await screen.findByRole('region', { name: 'Steps' });
  const form = await within(panel).findByRole('form', { name: 'New step definition' });
  fireEvent.change(within(form).getByLabelText('Step name'), { target: { value: 'Audit' } });
  fireEvent.change(within(form).getByLabelText('Step code'), { target: { value: 'audit' } });
  fireEvent.change(within(form).getByLabelText('Default estimate unit'), {
    target: { value: 'minutes' },
  });
  fireEvent.change(within(form).getByLabelText('Default allowance (%)'), {
    target: { value: '5.5' },
  });
  await within(form).findByRole('option', { name: 'Story' });
  fireEvent.change(within(form).getByLabelText('Work item type'), {
    target: { value: within(form).getByRole('option', { name: 'Story' }).getAttribute('value') },
  });
  expect(await screen.findByRole('region', { name: scopeName + ' step bindings' })).toBeDefined();
  return form;
}

it('links project settings only from an actual observed selection, including an empty project', () => {
  const properties = {
    choices: { kind: 'ready' as const, projects: [project] },
    onChoose: vi.fn(),
    onRefresh: vi.fn(),
  };
  const mounted = render(<ProjectPicker {...properties} selectedId={null} />);
  expect(screen.queryByRole('link', { name: 'Project settings for Mars' })).toBeNull();
  mounted.rerender(<ProjectPicker {...properties} selectedId="project-a" />);
  expect(screen.getByRole('link', { name: 'Project settings for Mars' }).getAttribute('href')).toBe(
    '/projects/project-a/settings',
  );
  mounted.rerender(<ProjectPicker {...properties} selectedId="unlisted" />);
  expect(screen.queryByRole('link', { name: 'Project settings for Mars' })).toBeNull();
});

it('opens actual empty project settings without manufacturing a package or global edit authority', async () => {
  const sent = serve();
  mount('/projects/project-a/settings');
  expect(await screen.findByRole('heading', { name: 'Mars', level: 1 })).toBeDefined();
  await screen.findByRole('region', { name: 'Mars step bindings' });
  expect(screen.queryByRole('button', { name: 'Edit Development' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Retire Development' })).toBeNull();
  expect(sent.some(({ route }) => route.includes('/work-packages/'))).toBe(false);
});

for (const owner of [
  { kind: 'organization', id: 'org-a', name: 'Organization', path: null },
  { kind: 'project', id: 'project-a', name: 'Mars', path: '/projects/project-a/settings' },
  { kind: 'space', id: 'space-a', name: 'Q3', path: '/spaces/space-a' },
]) {
  it(
    'defines and binds a real typed step at the actual ' + owner.kind + ' settings owner',
    async () => {
      const authored = {
        ...dev,
        id: 'audit',
        code: 'audit',
        name: 'Audit',
        defaultEstimateUnit: 'minutes',
        defaultAllowanceBps: 550,
        definedAt: { scopeKind: owner.kind, scopeId: owner.id },
      };
      const binding = {
        ...orgBinding,
        bindingId: 'audit-binding',
        stepId: 'audit',
        scopeKind: owner.kind,
        scopeId: owner.id,
        workItemTypeId: 'story',
      };
      const sent = serve({
        'GET /api/organization/steps': [
          () => answerJson(200, catalogue),
          () =>
            answerJson(200, {
              definitions: [...catalogue.definitions, { ...authored, name: 'Canonical audit' }],
              bindings: [...catalogue.bindings, binding],
            }),
        ],
        'POST /api/organization/step-bindings': [
          () => answerJson(201, { definition: authored, binding }),
        ],
      });
      const forwarded = globalThis.fetch,
        headers: Headers[] = [];
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
        headers.push(new Headers(init?.headers));
        return forwarded(input, init);
      });
      if (owner.path === null) {
        const scope: ResourceScope = {
          organization: { kind: 'active', organizationId: 'org-a' },
          isCurrent: () => true,
          refuse: vi.fn(),
        };
        render(
          <OrganizationResourcesProvider scope={scope}>
            <StepsPanel onAccessLost={vi.fn()} />
          </OrganizationResourcesProvider>,
        );
      } else mount(owner.path);
      if (owner.kind === 'project')
        await screen.findByRole('table', { name: 'Resolved project steps' });
      fireEvent.submit(await draft(owner.name));
      await waitFor(() => {
        expect(sent.filter(({ route }) => route === 'GET /api/organization/steps')).toHaveLength(2);
      });
      expect(sent.filter(({ route }) => route.startsWith('POST '))).toEqual([
        {
          route: 'POST /api/organization/step-bindings',
          body: {
            scopeKind: owner.kind,
            scopeId: owner.id,
            workItemTypeId: 'story',
            position: 10,
            define: {
              code: 'audit',
              name: 'Audit',
              position: 10,
              defaultEstimateUnit: 'minutes',
              defaultAllowanceBps: 550,
            },
          },
        },
      ]);
      expect(headers.every((header) => header.get('X-WBS-Expected-Organization') === 'org-a')).toBe(
        true,
      );
      const bindings = await screen.findByRole('region', { name: owner.name + ' step bindings' });
      expect(await within(bindings).findByText('Canonical audit')).toBeDefined();
      if (owner.kind === 'project')
        await waitFor(() => {
          expect(
            sent.filter(({ route }) => route === 'GET /api/projects/project-a/steps'),
          ).toHaveLength(2);
        });
    },
  );
}

it('shows every inherited provenance binding for the selected actual type and explicit untyped default', async () => {
  const sent = serve({
    'GET /api/projects/project-a/steps': [
      () => answerJson(200, untyped),
      () => answerJson(200, typed),
      () => answerJson(200, untyped),
    ],
  });
  mount('/projects/project-a/settings');
  const resolved = await screen.findByRole('region', { name: 'Resolved project steps' });
  await within(resolved).findByText('Development');
  expect(within(resolved).getByText('Organization · Every type')).toBeDefined();
  expect(within(resolved).getByText('Project · Every type')).toBeDefined();
  const selector = within(resolved).getByLabelText('Resolve steps for');
  await within(selector).findByRole('option', { name: 'Story' });
  fireEvent.change(selector, {
    target: {
      value: within(selector).getByRole('option', { name: 'Story' }).getAttribute('value'),
    },
  });
  await within(resolved).findByText('Review');
  expect(within(resolved).getByText('Space · Story')).toBeDefined();
  expect(within(resolved).getByText('Project · Story')).toBeDefined();
  expect(within(resolved).queryByRole('button', { name: /remov|Retire|Edit/ })).toBeNull();
  fireEvent.change(selector, { target: { value: '' } });
  await waitFor(() => {
    expect(within(resolved).queryByText('Review')).toBeNull();
  });
  expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a/steps')).toEqual([
    { route: 'GET /api/projects/project-a/steps', body: undefined },
    { route: 'GET /api/projects/project-a/steps', body: undefined, search: '?type=story' },
    { route: 'GET /api/projects/project-a/steps', body: undefined },
  ]);
});

for (const refusal of [
  {
    status: 403,
    body: { error: 'forbidden', permission: 'project.read' },
    text: 'You do not have permission to view this project.',
  },
  { status: 404, body: { error: 'not_found' }, text: 'This project is no longer available.' },
]) {
  it(
    'renders actual project admission ' + String(refusal.status) + ' without a settings editor',
    async () => {
      const sent = serve({
        'GET /api/projects/project-a': [() => answerJson(refusal.status, refusal.body)],
      });
      mount('/projects/project-a/settings');
      expect(await screen.findByRole('alert')).toHaveProperty('textContent', refusal.text);
      expect(screen.queryByRole('form', { name: 'New step definition' })).toBeNull();
      expect(sent.some(({ route }) => route === 'GET /api/organization/steps')).toBe(false);
    },
  );
}

for (const corruption of [
  {
    project: { ...project, id: 'project-b' },
    diagnostic: 'Project settings read returned another project',
  },
  {
    project: { ...project, organizationId: 'org-b' },
    diagnostic: 'Project settings read returned another organization',
  },
]) {
  it('refuses contradictory project owner metadata: ' + corruption.diagnostic, async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sent = serve({
      'GET /api/projects/project-a': [() => answerJson(200, { project: corruption.project })],
    });
    mount('/projects/project-a/settings', corruption.diagnostic);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Expected owner fault.');
    expect(sent.some(({ route }) => route === 'GET /api/organization/steps')).toBe(false);
  });
}

it('keeps project settings unavailable in explicitly inactive organization mode', async () => {
  const sent = serve();
  mount('/projects/project-a/settings', undefined, false);
  expect(await screen.findByText('Choose an organization to view project settings.')).toBeDefined();
  expect(sent).toEqual([]);
});

it('offers no scoped step controls for the actual virtual all space', async () => {
  const sent = serve();
  mount('/spaces/all');
  await screen.findByRole('heading', { name: 'All projects', level: 1 });
  await screen.findByText('No projects in this space yet.');
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
  expect(sent.some(({ route }) => route === 'GET /api/organization/steps')).toBe(false);
});

it('withdraws all named-space content after the step catalogue loses membership', async () => {
  serve({ 'GET /api/organization/steps': [() => answerJson(403, { error: 'not_a_member' })] });
  mount('/spaces/space-a');
  expect(await screen.findByText('You no longer have access to this organization.')).toBeDefined();
  expect(screen.queryByRole('heading', { name: 'Q3', level: 1 })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
});

it('fences a held project read when the router selects another actual owner', async () => {
  serve({ 'GET /api/projects/project-a': [() => answerJson(403, { error: 'not_a_member' })] });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  let withheld = false;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    const address =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (address.endsWith('/api/projects/project-a')) {
      withheld = true;
      await held;
    }
    return reply;
  });
  const { history } = mount('/projects/project-a/settings');
  await waitFor(() => {
    expect(withheld).toBe(true);
  });
  act(() => {
    history.push('/projects/project-b/settings');
  });
  await screen.findByRole('heading', { name: 'Venus', level: 1 });
  if (release === undefined) throw Error('Held project read owner absent');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(screen.getByRole('heading', { name: 'Venus', level: 1 })).toBeDefined();
  expect(screen.queryByText('You no longer have access to this organization.')).toBeNull();
});

for (const corruption of [
  { space: { ...space, id: 'space-b' }, diagnostic: 'Space read returned another space' },
  {
    space: { ...space, virtual: true },
    diagnostic: 'Space read returned contradictory virtual identity',
  },
]) {
  it('refuses contradictory space owner metadata: ' + corruption.diagnostic, async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    serve({
      'GET /api/spaces/space-a': [
        () =>
          answerJson(200, {
            space: corruption.space,
            writable: false,
            projects: [],
            personIds: [],
            serviceTeamIds: [],
          }),
      ],
    });
    mount('/spaces/space-a', corruption.diagnostic);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Expected owner fault.');
  });
}

for (const starting of ['project', 'organization'] as const) {
  it(
    'retires the entire ' + starting + ' definition draft when a supplied settings owner changes',
    async () => {
      serve();
      const scope: ResourceScope = {
        organization: { kind: 'active', organizationId: 'org-a' },
        isCurrent: () => true,
        refuse: vi.fn(),
      };
      const accessLost = vi.fn(),
        changed = vi.fn();
      const editor = (kind: 'project' | 'organization' | 'space') => (
        <OrganizationResourcesProvider scope={scope}>
          <ScopedSteps
            scope={{
              scopeKind: kind,
              scopeId:
                kind === 'organization' ? 'org-a' : kind === 'project' ? 'project-a' : 'space-a',
              name: kind === 'organization' ? 'Organization' : kind === 'project' ? 'Mars' : 'Q3',
            }}
            onChanged={changed}
            onAccessLost={accessLost}
          />
        </OrganizationResourcesProvider>
      );
      const mounted = render(editor(starting));
      if (starting === 'organization')
        fireEvent.click(await screen.findByRole('button', { name: 'Edit Development' }));
      else await draft('Mars');
      mounted.rerender(editor('space'));
      const next = await screen.findByRole('form', { name: 'New step definition' });
      expect(within(next).getByLabelText('Step name')).toHaveProperty('value', '');
      expect(screen.queryByRole('form', { name: 'Edit step definition' })).toBeNull();
    },
  );
}

it('keeps the newer project owner read when an older real request completes later', async () => {
  serve({
    'GET /api/projects/project-a': [
      () => answerJson(200, { project: { ...project, name: 'Older project' } }),
      () => answerJson(200, { project: { ...project, name: 'Newer project' } }),
    ],
  });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let withheld = false;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    const address =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!withheld && address.endsWith('/api/projects/project-a')) {
      withheld = true;
      await held;
    }
    return reply;
  });
  mount('/projects/project-a/settings');
  await waitFor(() => {
    expect(withheld).toBe(true);
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh project' }));
  await screen.findByRole('heading', { name: 'Newer project', level: 1 });
  if (release === undefined) throw Error('Held older project read absent');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(screen.getByRole('heading', { name: 'Newer project', level: 1 })).toBeDefined();
  expect(screen.queryByRole('heading', { name: 'Older project', level: 1 })).toBeNull();
});

it('keeps the newer typed resolution when an older untyped real request completes later', async () => {
  serve({
    'GET /api/projects/project-a/steps': [
      () => answerJson(200, untyped),
      () => answerJson(200, typed),
    ],
  });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let withheld = false;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    const address =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!withheld && address.endsWith('/api/projects/project-a/steps')) {
      withheld = true;
      await held;
    }
    return reply;
  });
  mount('/projects/project-a/settings');
  await waitFor(() => {
    expect(withheld).toBe(true);
  });
  const panel = await screen.findByRole('region', { name: 'Resolved project steps' });
  const selector = within(panel).getByLabelText('Resolve steps for');
  const option = await within(selector).findByRole('option', { name: 'Story' });
  fireEvent.change(selector, { target: { value: option.getAttribute('value') } });
  await within(panel).findByText('Review');
  if (release === undefined) throw Error('Held untyped resolution absent');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(within(panel).getByText('Review')).toBeDefined();
  expect(within(panel).getByText('Space · Story')).toBeDefined();
});

it('ignores a creation-directory refusal after refreshing its settings editor', async () => {
  serve({
    'GET /api/work-item-types': [
      () => answerJson(200, { workItemTypes: [story, spike] }),
      () => answerJson(403, { error: 'not_a_member' }),
      () => answerJson(200, { workItemTypes: [story, spike] }),
    ],
  });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let withheld = false;
  let typeReads = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    const address =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (address.endsWith('/api/work-item-types')) typeReads++;
    if (!withheld && address.endsWith('/api/work-item-types') && typeReads === 2) {
      withheld = true;
      await held;
    }
    return reply;
  });
  mount('/projects/project-a/settings');
  await waitFor(() => {
    expect(withheld).toBe(true);
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh steps' }));
  await screen.findByRole('form', { name: 'New step definition' });
  if (release === undefined) throw Error('Held creation directory absent');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(screen.getByRole('heading', { name: 'Mars', level: 1 })).toBeDefined();
  expect(screen.queryByText('You no longer have access to this organization.')).toBeNull();
});

it('refuses an unlisted creation type instead of creating an every-type binding', async () => {
  const sent = serve();
  mount('/projects/project-a/settings');
  const form = await draft('Mars'),
    selector = within(form).getByLabelText('Work item type');
  const option = document.createElement('option');
  option.value = 'type:foreign';
  option.textContent = 'Unlisted';
  selector.appendChild(option);
  fireEvent.change(selector, { target: { value: 'type:foreign' } });
  fireEvent.submit(form);
  expect(await within(form).findByRole('alert')).toHaveProperty(
    'textContent',
    'Choose a listed work item type or Every type.',
  );
  expect(sent.filter(({ route }) => route.startsWith('POST '))).toEqual([]);
});

it('renders a failed definition type read and retries without inventing creation choices', async () => {
  serve({
    'GET /api/work-item-types': [
      () => answerJson(200, { workItemTypes: [story, spike] }),
      () => {
        throw Error('Controlled creation directory failure');
      },
      () => answerJson(200, { workItemTypes: [story, spike] }),
    ],
  });
  mount('/projects/project-a/settings');
  const panel = await screen.findByRole('region', { name: 'Steps' });
  expect(await within(panel).findByRole('alert')).toHaveProperty(
    'textContent',
    'Could not reach the server. Try again.',
  );
  expect(within(panel).queryByRole('form', { name: 'New step definition' })).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Retry definition types' }));
  const form = await within(panel).findByRole('form', { name: 'New step definition' });
  expect(within(form).getByRole('option', { name: 'Story' })).toBeDefined();
});

it('preserves a scoped creation draft when actual project settings permission refuses the write', async () => {
  serve({
    'POST /api/organization/step-bindings': [
      () => answerJson(403, { error: 'forbidden', permission: 'project.manage_settings' }),
    ],
  });
  mount('/projects/project-a/settings');
  const form = await draft('Mars');
  fireEvent.submit(form);
  expect(await within(form).findByRole('alert')).toHaveProperty(
    'textContent',
    'You do not have permission to manage steps at this scope.',
  );
  expect(within(form).getByLabelText('Step name')).toHaveProperty('value', 'Audit');
  expect(within(form).getByLabelText('Step code')).toHaveProperty('value', 'audit');
});

it('withdraws the project editor after current resolved-step admission is refused', async () => {
  serve({
    'GET /api/projects/project-a/steps': [
      () => answerJson(200, untyped),
      () => answerJson(403, { error: 'forbidden', permission: 'project.read' }),
    ],
  });
  mount('/projects/project-a/settings');
  const panel = await screen.findByRole('region', { name: 'Resolved project steps' });
  await within(panel).findByText('Development');
  const selector = within(panel).getByLabelText('Resolve steps for');
  fireEvent.change(selector, {
    target: {
      value: within(selector).getByRole('option', { name: 'Story' }).getAttribute('value'),
    },
  });
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'This project or its selected type is no longer available. Refresh the project.',
  );
  expect(screen.queryByRole('heading', { name: 'Mars', level: 1 })).toBeNull();
  expect(screen.queryByRole('form', { name: 'New step definition' })).toBeNull();
});

it('keeps named-space catalogue settings unavailable to an explicitly inactive resource context', async () => {
  const sent = serve();
  mount('/spaces/space-a', undefined, false);
  await screen.findByText('No projects in this space yet.');
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
  expect(sent.some(({ route }) => route === 'GET /api/organization/steps')).toBe(false);
});

it('routes trusted project faults through the actual sanitized app boundary', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  serve({
    'GET /api/projects/project-a': [
      () => answerJson(200, { project: { ...project, id: 'project-b' } }),
    ],
  });
  mount('/projects/project-a/settings', undefined, true, true);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('The app stopped:');
  expect(alert.querySelector('[data-app-fault-reference]')?.textContent).toMatch(/^Reference /);
  expect(alert.textContent).not.toContain('Unexpected project settings read failure');
  expect(alert.textContent).not.toContain('Project settings read returned another project');
});

it('encodes an observed project id in the settings link without treating path separators as another owner', () => {
  render(
    <ProjectPicker
      choices={{ kind: 'ready', projects: [{ ...project, id: 'project/a' }] }}
      selectedId="project/a"
      onChoose={vi.fn()}
      onRefresh={vi.fn()}
    />,
  );
  expect(screen.getByRole('link', { name: 'Project settings for Mars' }).getAttribute('href')).toBe(
    '/projects/project%2Fa/settings',
  );
});

it('refuses an unlisted resolution type without quietly requesting the untyped default', async () => {
  const sent = serve();
  mount('/projects/project-a/settings');
  const resolved = await screen.findByRole('region', { name: 'Resolved project steps' });
  await within(resolved).findByText('Development');
  const selector = within(resolved).getByLabelText('Resolve steps for');
  const option = document.createElement('option');
  option.value = 'type:foreign';
  option.textContent = 'Unlisted';
  selector.appendChild(option);
  fireEvent.change(selector, { target: { value: 'type:foreign' } });
  expect(await within(resolved).findByRole('alert')).toHaveProperty(
    'textContent',
    'The selected type is no longer listed. Choose a current type.',
  );
  expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a/steps')).toHaveLength(1);
});

it('renames the loaded Project, retaining the draft through a name conflict', async () => {
  const { workPackages: _packages, ...metadata } = project;
  const sent = serve({
    'PATCH /api/projects/project-a': [
      () => answerJson(409, { error: 'name_taken' }),
      () => answerJson(200, { project: { ...metadata, name: 'Jupiter', revision: 2 } }),
    ],
  });
  mount('/projects/project-a/settings');
  const name = await screen.findByRole('textbox', { name: 'Project name' });
  const save = screen.getByRole('button', { name: 'Save project name' });
  expect(save).toHaveProperty('disabled', true);
  fireEvent.change(name, { target: { value: 'Jupiter' } });
  fireEvent.click(save);
  await screen.findByText('A project already uses this name.');
  expect(name).toHaveProperty('value', 'Jupiter');
  expect(screen.getByRole('heading', { name: 'Mars', level: 1 })).toBeDefined();
  fireEvent.click(save);
  await screen.findByRole('heading', { name: 'Jupiter', level: 1 });
  expect(sent.filter(({ route }) => route.startsWith('PATCH '))).toEqual([
    { route: 'PATCH /api/projects/project-a', body: { name: 'Jupiter' } },
    { route: 'PATCH /api/projects/project-a', body: { name: 'Jupiter' } },
  ]);
  expect(screen.getByRole('region', { name: 'Steps' })).toBeDefined();
});

it('requires confirmation and shows a nonempty refusal even when all child IDs are hidden', async () => {
  const sent = serve({
    'DELETE /api/projects/project-a': [
      () => answerJson(409, { error: 'not_empty', workPackageIds: [] }),
    ],
  });
  mount('/projects/project-a/settings');
  const remove = await screen.findByRole('button', { name: 'Delete project' });
  fireEvent.click(remove);
  const prompt = await screen.findByRole('dialog', { name: 'Delete Mars?' });
  expect(sent.some(({ route }) => route.startsWith('DELETE '))).toBe(false);
  fireEvent.click(within(prompt).getByRole('button', { name: 'Cancel' }));
  expect(sent.some(({ route }) => route.startsWith('DELETE '))).toBe(false);
  fireEvent.click(remove);
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  expect(
    await screen.findByText('Move all work packages out of this project before deleting it.'),
  ).toBeDefined();
  expect(sent.filter(({ route }) => route.startsWith('DELETE '))).toEqual([
    { route: 'DELETE /api/projects/project-a', body: undefined },
  ]);
});

it('withdraws Project settings after the mounted delete contract succeeds', async () => {
  serve({ 'DELETE /api/projects/project-a': [() => answerEmpty(204)] });
  mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  await screen.findByRole('heading', { name: 'Project deleted', level: 1 });
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Back to work packages' }).getAttribute('href')).toBe(
    '/',
  );
});

it('ignores a held Project deletion after the route selects another Project', async () => {
  serve({ 'DELETE /api/projects/project-a': [() => answerEmpty(204)] });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let withheld = false;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (init?.method === 'DELETE') {
      withheld = true;
      await held;
    }
    return reply;
  });
  const { history } = mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  await waitFor(() => {
    expect(withheld).toBe(true);
  });
  act(() => {
    history.push('/projects/project-b/settings');
  });
  await screen.findByRole('heading', { name: 'Venus', level: 1 });
  if (release === undefined) throw Error('Held Project deletion missing');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(screen.queryByRole('heading', { name: 'Project deleted', level: 1 })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Venus', level: 1 })).toBeDefined();
});

it('withdraws previously visible Project settings when a mutation returns not found', async () => {
  serve({ 'DELETE /api/projects/project-a': [() => answerJson(404, { error: 'not_found' })] });
  mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  await screen.findByText('This project is no longer available.');
  expect(screen.queryByRole('heading', { name: 'Mars', level: 1 })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Refresh project' })).toHaveProperty('disabled', false);
});

it('allows refresh after held Step availability closes the delete confirmation', async () => {
  serve({ 'GET /api/projects/project-a/steps': [() => answerJson(404, { error: 'not_found' })] });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (input === '/api/projects/project-a/steps') await held;
    return reply;
  });
  mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  await screen.findByRole('dialog');
  if (release === undefined) throw Error('Held Step availability missing');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  await screen.findByText(
    'This project or its selected type is no longer available. Refresh the project.',
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Refresh project' })).toHaveProperty('disabled', false);
});

for (const mismatched of [{ id: 'other-project' }, { organizationId: 'other-organization' }]) {
  it('refuses a PATCH success addressed to another ' + Object.keys(mismatched)[0], async () => {
    const { workPackages: _packages, ...metadata } = project;
    serve({
      'PATCH /api/projects/project-a': [
        () => answerJson(200, { project: { ...metadata, ...mismatched, name: 'Untrusted name' } }),
      ],
    });
    mount(
      '/projects/project-a/settings',
      'Project rename returned another Project or organization',
    );
    fireEvent.change(await screen.findByRole('textbox', { name: 'Project name' }), {
      target: { value: 'Venus' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save project name' }));
    await screen.findByText('Expected owner fault.');
    expect(screen.queryByRole('heading', { name: 'Untrusted name', level: 1 })).toBeNull();
  });
}

it('admits one rename when the form submits twice before the first response', async () => {
  const { workPackages: _packages, ...metadata } = project;
  const sent = serve({
    'PATCH /api/projects/project-a': [
      () => answerJson(200, { project: { ...metadata, name: 'Jupiter' } }),
    ],
  });
  const forwarded = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (init?.method === 'PATCH') await held;
    return reply;
  });
  mount('/projects/project-a/settings');
  const name = await screen.findByRole('textbox', { name: 'Project name' });
  fireEvent.change(name, { target: { value: 'Jupiter' } });
  const form = name.closest('form');
  if (form === null) throw Error('Rename control has no form');
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(sent.filter(({ route }) => route.startsWith('PATCH '))).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Refresh project' })).toHaveProperty('disabled', true);
  if (release === undefined) throw Error('Held Project rename missing');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  await screen.findByRole('heading', { name: 'Jupiter', level: 1 });
});

it('withdraws all Project actions after the write loses organization membership', async () => {
  serve({ 'DELETE /api/projects/project-a': [() => answerJson(403, { error: 'not_a_member' })] });
  const { scope } = mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  await screen.findByText('You no longer have access to this organization.');
  expect(scope.refuse).toHaveBeenCalledWith({ error: 'not_a_member' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull();
});

it('shows the last-super-admin refusal and keeps the Project available', async () => {
  serve({
    'DELETE /api/projects/project-a': [() => answerJson(409, { error: 'last_super_admin' })],
  });
  mount('/projects/project-a/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm deletion' }),
  );
  await screen.findByText(
    'Deleting this project would leave the organization without a super admin.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading', { name: 'Mars', level: 1 })).toBeDefined();
});

const movingPackage = { id: 'moving', name: 'Delivery' };
const occupiedProject = { ...project, workPackageCount: 1, workPackages: [movingPackage] };
const visibleProjects = [
  { id: 'project-a', name: 'Mars' },
  { id: 'project-b', name: 'Venus' },
  { id: 'project-c', name: 'Earth' },
];
const moveRoute = 'POST /api/work-packages/moving/move';
const movedPackage = {
  ...movingPackage,
  projectId: 'project-b',
  abbreviation: 'DELIVERY',
  restricted: false,
  estimateMethod: 'pert',
  depReach: 'whole-item',
  pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
  estimateRounding: 'exact',
  startDate: null,
  solutionRef: null,
  revision: 2,
  optimizationEnabled: false,
  scheduleEngine: 'fast',
  scheduleObjective: 'pri',
  createdAt: 1,
};
const movedReceipt = {
  workPackageId: 'moving',
  projectId: 'project-b',
  revision: 2,
  sourceProject: { id: 'project-a', revision: 2 },
  targetProject: { id: 'project-b', revision: 2 },
};

async function openMove(expectedFault?: string) {
  mount('/projects/project-a/settings', expectedFault);
  fireEvent.click(await screen.findByRole('button', { name: 'Move Delivery' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Move Delivery' }));
  const destination = await dialog.findByLabelText('Destination project');
  return {
    dialog,
    destination,
    choose: (value: string) => fireEvent.change(destination, { target: { value } }),
    preview: dialog.getByRole('button', { name: 'Preview move' }),
    confirm: dialog.getByRole('button', { name: 'Confirm move' }),
  };
}

it('requires a preview of the same source and destination before submitting a Work Package move', async () => {
  const sent = serve({
    'GET /api/projects/project-a': [
      () => answerJson(200, { project: occupiedProject }),
      () => answerJson(200, { project }),
    ],
    'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
    'GET /api/work-packages/moving': [
      () => answerJson(200, { workPackage: movedPackage, steps: [] }),
    ],
    'GET /api/projects/project-b': [
      () =>
        answerJson(200, {
          project: { ...occupiedProject, id: 'project-b', name: 'Renamed Venus' },
        }),
    ],
    [moveRoute]: [
      () => answerJson(200, { wouldRefuse: null }),
      () =>
        answerJson(200, {
          workPackageId: 'moving',
          projectId: 'project-b',
          revision: 2,
          sourceProject: { id: 'project-a', revision: 2 },
          targetProject: { id: 'project-b', revision: 2 },
        }),
    ],
  });
  const { dialog, choose, preview, confirm } = await openMove();
  expect(dialog.queryByRole('option', { name: 'Mars' })).toBeNull();
  expect(preview).toHaveProperty('disabled', true);
  expect(confirm).toHaveProperty('disabled', true);
  choose('project-b');
  expect(confirm).toHaveProperty('disabled', true);
  fireEvent.click(confirm);
  expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(0);
  fireEvent.click(preview);
  await waitFor(() => {
    expect(confirm).toHaveProperty('disabled', false);
  });
  expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(1);
  fireEvent.click(confirm);
  await screen.findByText('Moved Delivery to Renamed Venus.');
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Move Delivery' })).toBeNull();
  });
  expect(sent.filter(({ route }) => route === moveRoute)).toEqual([
    {
      route: moveRoute,
      body: { projectId: 'project-b', expectedSourceProjectId: 'project-a', dryRun: true },
    },
    {
      route: moveRoute,
      body: { projectId: 'project-b', expectedSourceProjectId: 'project-a', dryRun: false },
    },
  ]);
});

it('discards a pending preview when the destination changes and shows crossing dependencies', async () => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sent = serve({
    'GET /api/projects/project-a': [() => answerJson(200, { project: occupiedProject })],
    'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
    [moveRoute]: [
      () => answerJson(200, { wouldRefuse: null }),
      () =>
        answerJson(409, { error: 'dependency_crosses_project', dependencyIds: ['dependency-a'] }),
    ],
  });
  const forwarded = globalThis.fetch;
  let withheld = false;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (!withheld && init?.method === 'POST' && input === '/api/work-packages/moving/move') {
      withheld = true;
      await held;
    }
    return reply;
  });
  const { dialog, choose, preview, confirm } = await openMove();
  choose('project-b');
  fireEvent.click(preview);
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(1);
  });
  choose('project-c');
  choose('project-b');
  if (release === undefined) throw new Error('Held move preview missing');
  const complete = release;
  await act(async () => {
    complete();
    await held;
  });
  expect(confirm).toHaveProperty('disabled', true);
  fireEvent.click(preview);
  await dialog.findByText('A dependency would cross Projects after this move.');
  expect(confirm).toHaveProperty('disabled', true);
  expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(2);
});

it('withdraws a clean preview when apply reports a stale source Project', async () => {
  const sent = serve({
    'GET /api/projects/project-a': [
      () => answerJson(200, { project: occupiedProject }),
      () => answerJson(200, { project }),
    ],
    'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
    [moveRoute]: [
      () => answerJson(200, { wouldRefuse: null }),
      () => answerJson(409, { error: 'source_project_changed' }),
    ],
  });
  const { choose, preview, confirm } = await openMove();
  choose('project-b');
  fireEvent.click(preview);
  await waitFor(() => {
    expect(confirm).toHaveProperty('disabled', false);
  });
  fireEvent.click(confirm);
  await screen.findByText('Delivery is no longer in this Project.');
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Move Delivery' })).toBeNull();
  });
  expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(2);
});

it.each(['preview', 'apply'])(
  'shows protected Step facts and disables confirmation after a %s refusal',
  async (phase) => {
    const usage = {
      count: 1,
      pairs: [
        {
          id: 'node',
          workPackageId: 'moving',
          name: 'Research',
          stepId: 'dev',
          facts: ['estimate'],
        },
      ],
    };
    const sent = serve({
      'GET /api/projects/project-a': [() => answerJson(200, { project: occupiedProject })],
      'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
      [moveRoute]:
        phase === 'preview'
          ? [() => answerJson(200, { wouldRefuse: 'step_nodes_in_use', ...usage })]
          : [
              () => answerJson(200, { wouldRefuse: null }),
              () => answerJson(409, { error: 'step_nodes_in_use', ...usage }),
            ],
    });
    const { dialog, choose, preview, confirm } = await openMove();
    choose('project-b');
    fireEvent.click(preview);
    if (phase === 'apply') {
      await waitFor(() => {
        expect(confirm).toHaveProperty('disabled', false);
      });
      fireEvent.click(confirm);
    }
    const alert = await dialog.findByRole('alert');
    expect(alert.textContent).toContain('1 Step node with protected data');
    expect(alert.textContent).toContain('Research');
    expect(confirm).toHaveProperty('disabled', true);
    expect(sent.filter(({ route }) => route === moveRoute)).toHaveLength(
      phase === 'preview' ? 1 : 2,
    );
  },
);

it.each([
  ['package', { ...movedReceipt, workPackageId: 'different' }],
  ['destination', { ...movedReceipt, projectId: 'different' }],
  ['source receipt', { ...movedReceipt, sourceProject: { id: 'different', revision: 2 } }],
  ['destination receipt', { ...movedReceipt, targetProject: { id: 'different', revision: 2 } }],
] as const)('rejects an applied move receipt with another %s', async (_field, receipt) => {
  const sent = serve({
    'GET /api/projects/project-a': [() => answerJson(200, { project: occupiedProject })],
    'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
    [moveRoute]: [() => answerJson(200, { wouldRefuse: null }), () => answerJson(200, receipt)],
  });
  const { choose, preview, confirm } = await openMove(
    'Move response does not match the requested placement',
  );
  choose('project-b');
  fireEvent.click(preview);
  await waitFor(() => {
    expect(confirm).toHaveProperty('disabled', false);
  });
  fireEvent.click(confirm);
  await screen.findByText('Expected owner fault.');
  expect(sent.some(({ route }) => route === 'GET /api/work-packages/moving')).toBe(false);
  expect(screen.queryByText(/Moved Delivery/)).toBeNull();
});

it.each([
  {
    label: 'package identity',
    current: { ...movedPackage, id: 'other' },
    projectId: 'project-b',
    org: 'org-a',
  },
  { label: 'Project identity', current: movedPackage, projectId: 'other', org: 'org-a' },
  { label: 'organization identity', current: movedPackage, projectId: 'project-b', org: 'other' },
])(
  'rejects another $label during move readback without announcing placement',
  async ({ current, projectId, org }) => {
    serve({
      'GET /api/projects/project-a': [() => answerJson(200, { project: occupiedProject })],
      'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
      [moveRoute]: [
        () => answerJson(200, { wouldRefuse: null }),
        () => answerJson(200, movedReceipt),
      ],
      'GET /api/work-packages/moving': [() => answerJson(200, { workPackage: current, steps: [] })],
      'GET /api/projects/project-b': [
        () =>
          answerJson(200, { project: { ...occupiedProject, id: projectId, organizationId: org } }),
      ],
    });
    const { choose, preview, confirm } = await openMove('Move readback returned another resource');
    choose('project-b');
    fireEvent.click(preview);
    await waitFor(() => {
      expect(confirm).toHaveProperty('disabled', false);
    });
    fireEvent.click(confirm);
    await screen.findByText('Expected owner fault.');
    expect(screen.queryByText(/Moved Delivery/)).toBeNull();
  },
);

it('lists readable Projects and keeps child-derived shells out of Project settings', async () => {
  const { workPackages: _workPackages, ...listed } = project;
  const sent = serve({
    'GET /api/projects': [
      () => answerJson(200, { projects: [listed, { id: 'shell', name: 'Shell Project' }] }),
    ],
  });
  mount('/projects');

  const rows = await screen.findByRole('list', { name: 'Projects' });
  expect(within(rows).getByText('Shell Project')).toBeDefined();
  expect(
    within(rows).queryByRole('link', { name: 'Project settings for Shell Project' }),
  ).toBeNull();
  expect(within(rows).getByRole('link', { name: 'Project settings for Mars' })).toHaveProperty(
    'pathname',
    '/projects/project-a/settings',
  );
  expect(sent.filter(({ route }) => route === 'GET /api/projects')).toHaveLength(1);
});

it('rejects a Projects list containing another organization before publishing any rows', async () => {
  const { workPackages: _workPackages, ...listed } = project;
  serve({
    'GET /api/projects': [
      () => answerJson(200, { projects: [{ ...listed, organizationId: 'org-b' }] }),
    ],
  });
  mount('/projects', 'Projects list returned another organization');

  await screen.findByText('Expected owner fault.');
  expect(screen.queryByText('Mars')).toBeNull();
  expect(screen.queryByRole('button', { name: 'New project' })).toBeNull();
});

it('distinguishes a refused Project list from an empty list with a creation action', async () => {
  const sent = serve({
    'GET /api/projects': [() => answerJson(403, { error: 'not_a_member' })],
  });
  mount('/projects');
  await screen.findByText('You no longer have access to this organization.');
  expect(screen.queryByText('No projects are available to you.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'New project' })).toBeNull();
  expect(sent.filter(({ route }) => route === 'GET /api/projects')).toHaveLength(1);
});

it('opens the legacy Projects address without a Project read or an unavailable organization switch', async () => {
  const sent = serve();
  mount('/projects', undefined, false);
  await screen.findByText('Projects are unavailable in this mode.');
  expect(screen.queryByRole('button', { name: 'New project' })).toBeNull();
  expect(sent.filter(({ route }) => route === 'GET /api/projects')).toEqual([]);
});

async function factorEditor() {
  const panel = await screen.findByRole('region', { name: /^Budget factor$/ });
  const input = await within(panel).findByRole('spinbutton', {
    name: /^Budget factor$/,
  });
  return { panel, input, save: within(panel).getByRole('button', { name: 'Save budget factor' }) };
}

it('clears an explicit Project budget factor of one and retains the default after saving', async () => {
  const sent = serve({
    [`GET ${factorRoute}`]: [() => factorResponse(1, projectProvenance)],
    [`PATCH ${factorRoute}`]: [() => factorResponse(1)],
  });
  mount('/projects/project-a/settings');
  const { panel, input } = await factorEditor();
  expect(input).toHaveProperty('value', '1');
  expect(within(panel).getByText('Project override', { exact: true })).toBeDefined();
  const clear = within(panel).getByRole('button', { name: 'Clear override' });
  expect(clear).toHaveProperty('disabled', false);
  fireEvent.click(clear);
  await within(panel).findByText('Default', { exact: true });
  expect(clear).toHaveProperty('disabled', true);
  expect(sent.filter(({ route }) => route === `PATCH ${factorRoute}`)).toEqual([
    { route: `PATCH ${factorRoute}`, body: { budgetFactor: null } },
  ]);
});

it('withdraws the Project settings on a budget-factor read authority refusal', async () => {
  serve({
    [`PATCH ${factorRoute}`]: [
      () => answerJson(403, { error: 'forbidden', permission: 'project.read' }),
    ],
  });
  mount('/projects/project-a/settings');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  await screen.findByText('You do not have permission to view this project.');
  expect(screen.queryByRole('heading', { name: 'Mars', level: 1 })).toBeNull();
  expect(screen.queryByRole('region', { name: /^Budget factor$/ })).toBeNull();
});

it('keeps the current budget factor readable after a write authority refusal', async () => {
  serve({
    [`GET ${factorRoute}`]: [() => factorResponse(1.5, projectProvenance)],
    [`PATCH ${factorRoute}`]: [
      () => answerJson(403, { error: 'forbidden', permission: 'project.manage_settings' }),
    ],
  });
  mount('/projects/project-a/settings');
  const { input, save, panel } = await factorEditor();
  fireEvent.change(input, { target: { value: '8' } });
  fireEvent.click(save);
  await within(panel).findByText('You do not have permission to change the budget factor.');
  expect(screen.getByRole('heading', { name: 'Mars', level: 1 })).toBeDefined();
  expect(input).toHaveProperty('value', '1.5');
  expect(input).toHaveProperty('readOnly', true);
});

it('reports a fault for foreign Project budget-factor provenance before showing it', async () => {
  serve({
    [`GET ${factorRoute}`]: [() => factorResponse(12, { level: 'project', id: 'project-b' })],
  });
  mount('/projects/project-a/settings', 'Budget factor provenance does not match the Project');
  await screen.findByText('Expected owner fault.');
  expect(screen.queryByRole('spinbutton', { name: /^Budget factor$/ })).toBeNull();
});

it('admits one budget-factor save when the form submits twice before the first response', async () => {
  const sent = serve({
    [`PATCH ${factorRoute}`]: [() => factorResponse(2.5, projectProvenance)],
  });
  const forwarded = globalThis.fetch;
  const delivery = holdFactorPatch();
  const { held, release } = delivery;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (init?.method === 'PATCH') await held;
    return reply;
  });
  mount('/projects/project-a/settings');
  const { input, panel } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  const form = input.closest('form');
  if (form === null) throw Error('Budget factor has no form');
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(sent.filter(({ route }) => route === `PATCH ${factorRoute}`)).toHaveLength(1);
  await act(async () => {
    release();
    await held;
  });
  await within(panel).findByText('Project override', { exact: true });
});

function holdFactorPatch() {
  let resume: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });
  return {
    held,
    release: () => {
      if (resume === undefined) throw new Error('Budget-factor delivery is absent');
      resume();
    },
  };
}

it('settles the pending budget-factor write before refreshing the same Project', async () => {
  let stored = 1;
  const sent = serve({
    [`GET ${factorRoute}`]: [
      () => (stored === 1 ? factorResponse(stored) : factorResponse(stored, projectProvenance)),
    ],
    [`PATCH ${factorRoute}`]: [
      () => {
        stored = 2.5;
        return factorResponse(stored, projectProvenance);
      },
    ],
  });
  const forwarded = globalThis.fetch;
  const { held, release } = holdFactorPatch();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PATCH') await held;
    return forwarded(input, init);
  });
  mount('/projects/project-a/settings');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh project' }));
  });
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a')).toHaveLength(2);
  });
  expect(sent.filter(({ route }) => route === `GET ${factorRoute}`)).toHaveLength(1);
  await act(async () => {
    release();
    await held;
  });
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === `GET ${factorRoute}`)).toHaveLength(2);
  });
  const editor = await factorEditor();
  await waitFor(() => {
    expect(editor.panel.textContent).toContain('Project override');
  });
  expect(editor.input).toHaveProperty('value', '2.5');
  expect(sent.filter(({ route }) => route === `PATCH ${factorRoute}`)).toHaveLength(1);
});

it('keeps the next Project when a held budget-factor write returns an older read refusal', async () => {
  serve({
    [`PATCH ${factorRoute}`]: [
      () => answerJson(403, { error: 'forbidden', permission: 'project.read' }),
    ],
  });
  const forwarded = globalThis.fetch;
  const { held, release } = holdFactorPatch();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (init?.method === 'PATCH') await held;
    return reply;
  });
  const { history } = mount('/projects/project-a/settings');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  act(() => {
    history.push('/projects/project-b/settings');
  });
  await screen.findByRole('heading', { name: 'Venus', level: 1 });
  await act(async () => {
    release();
    await held;
  });
  expect(screen.getByRole('heading', { name: 'Venus', level: 1 })).toBeDefined();
  expect(screen.queryByText('You do not have permission to view this project.')).toBeNull();
});

it('reports a fault when a budget-factor save returns a different owned value', async () => {
  serve({
    [`PATCH ${factorRoute}`]: [() => factorResponse(7, projectProvenance)],
  });
  mount('/projects/project-a/settings', 'Project budget factor write returned a different setting');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  await screen.findByText('Expected owner fault.');
});

it('withdraws the previous move notice when the budget factor loses Project read access', async () => {
  serve({
    'GET /api/projects/project-a': [
      () => answerJson(200, { project: occupiedProject }),
      () => answerJson(200, { project }),
    ],
    'GET /api/projects': [() => answerJson(200, { projects: visibleProjects })],
    'GET /api/work-packages/moving': [
      () => answerJson(200, { workPackage: movedPackage, steps: [] }),
    ],
    'GET /api/projects/project-b': [
      () => answerJson(200, { project: { ...occupiedProject, id: 'project-b', name: 'Venus' } }),
    ],
    [moveRoute]: [
      () => answerJson(200, { wouldRefuse: null }),
      () => answerJson(200, movedReceipt),
    ],
    [`PATCH ${factorRoute}`]: [
      () => answerJson(403, { error: 'forbidden', permission: 'project.read' }),
    ],
  });
  const { choose, preview, confirm } = await openMove();
  choose('project-b');
  fireEvent.click(preview);
  await waitFor(() => {
    expect(confirm).toHaveProperty('disabled', false);
  });
  fireEvent.click(confirm);
  await screen.findByText('Moved Delivery to Venus.');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  await screen.findByText('You do not have permission to view this project.');
  expect(screen.queryByText('Moved Delivery to Venus.')).toBeNull();
});

it('does not revive Project settings when a held owner read predates a budget-factor authority refusal', async () => {
  const sent = serve({
    [`PATCH ${factorRoute}`]: [
      () => answerJson(403, { error: 'forbidden', permission: 'project.read' }),
    ],
  });
  const forwarded = globalThis.fetch;
  const write = holdFactorPatch();
  const read = holdFactorPatch();
  let projectReads = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (init?.method === 'PATCH') await write.held;
    if (
      input === '/api/projects/project-a' &&
      (init?.method ?? 'GET') === 'GET' &&
      ++projectReads === 2
    )
      await read.held;
    return reply;
  });
  mount('/projects/project-a/settings');
  const { input, save } = await factorEditor();
  fireEvent.change(input, { target: { value: '2.5' } });
  fireEvent.click(save);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh project' }));
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a')).toHaveLength(2);
  });
  await act(async () => {
    write.release();
    await write.held;
  });
  await screen.findByText('You do not have permission to view this project.');
  await act(async () => {
    read.release();
    await read.held;
  });
  expect(screen.queryByRole('heading', { name: 'Mars', level: 1 })).toBeNull();
  expect(screen.queryByRole('region', { name: /^Budget factor$/ })).toBeNull();
});

it.each([
  [3, defaultProvenance],
  [1001, projectProvenance],
] as const)('rejects malformed budget-factor read value %s', async (value, provenance) => {
  serve({
    [`GET ${factorRoute}`]: [() => factorResponse(value, provenance)],
  });
  mount('/projects/project-a/settings', 'Project budget factor is invalid');
  await screen.findByText('Expected owner fault.');
  expect(screen.queryByRole('spinbutton', { name: /^Budget factor$/ })).toBeNull();
});

it('reloads the Step panels and withholds rename and deletion during a held Project refresh', async () => {
  const sent = serve();
  const forwarded = globalThis.fetch;
  const { held, release } = holdFactorPatch();
  let projectReads = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = forwarded(input, init);
    if (
      input === '/api/projects/project-a' &&
      (init?.method ?? 'GET') === 'GET' &&
      ++projectReads === 2
    )
      await held;
    return reply;
  });
  mount('/projects/project-a/settings');
  await screen.findByRole('heading', { name: 'Mars', level: 1 });
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a/steps')).toHaveLength(
      1,
    );
  });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh project' }));
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a')).toHaveLength(2);
  });
  expect(screen.queryByRole('textbox', { name: 'Project name' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete project' })).toBeNull();
  expect(screen.getByRole('region', { name: /^Budget factor$/ })).toBeDefined();
  await act(async () => {
    release();
    await held;
  });
  await screen.findByRole('heading', { name: 'Mars', level: 1 });
  await waitFor(() => {
    expect(sent.filter(({ route }) => route === 'GET /api/projects/project-a/steps')).toHaveLength(
      2,
    );
  });
});
