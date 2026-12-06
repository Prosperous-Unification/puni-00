import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  type RouterHistory,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { PageNav } from '@/components/chrome/page-nav';
import { OrganizationPage } from '@/components/organization/organization-page';
import { usePersonBindings } from '@/components/organization/person-binding';
import { usePeopleCredentials } from '@/components/organization/person-credentials';
import { loadWindowFrom, localToday } from '@/components/people/load-window';
import { PersonLoadSummary, usePeopleLoad } from '@/components/people/people-load-summary';
import type { Roster } from '@/components/presence/presence-panel';
import { SpacePage } from '@/components/spaces/space-page';
import { SpacesPage } from '@/components/spaces/spaces-page';
import { WorkPackagePage } from '@/components/wbs/work-package-page';
import type { ResourceScope } from '@/lib/organization-context';
import { OrganizationResourcesProvider } from '@/runtime/organization-resources';
import type { SessionRuntime } from '@/runtime/session-runtime';

/**
 * What the signed-in region is given by the gate above it.
 *
 * These are the session's, not any page's: its runtime — the directory, the
 * work package catalog and the work package owner, and nothing else of it — the presence
 * slot that needs the account's own username, and the account menu that signs
 * out. No credential and no client: the session holds those. They reach the pages as **router
 * context** rather than as props threaded through routes, because a route
 * component takes no props — anything else would be a closure captured at
 * route-creation time, which is a second place the session would live.
 */
export interface SignedInRegion {
  session: SessionRuntime;
  presence: (roster: Roster) => ReactNode;
  account: ReactNode;
}

/** The region, plus the navigation both pages draw and neither owns. */
interface RouteContext extends SignedInRegion {
  nav: ReactNode;
  issueProjectDraft: () => string | null;
  takeProjectDraft: (id: string) => boolean;
}

/** A Projects action can open an edit surface once in this router lifetime. */
declare module '@tanstack/history' {
  interface HistoryState {
    projectDraft?: string;
  }
}

const rootRoute = createRootRouteWithContext<RouteContext>()({ component: Outlet });

/**
 * The work package, at `/`.
 *
 * The header is **this page's**, not the root's. `WorkPackagePage` holds the
 * picker's list, its selection and the rename in progress, and a bar drawn once
 * above both routes would have to reach back in here for all three. What the
 * two pages share — the account, the presence slot, the navigation — arrives
 * through the context instead.
 */
const workPackageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: function WorkPackageRoute() {
    const { session, presence, account, nav, takeProjectDraft } =
      workPackageRoute.useRouteContext();
    const projectDraft = useLocation({ select: (location) => location.state.projectDraft });
    const consumeProjectDraft = useCallback(
      () => projectDraft !== undefined && takeProjectDraft(projectDraft),
      [projectDraft, takeProjectDraft],
    );
    return (
      <WorkPackagePage
        // Proof: on 2026-09-24, handing the page an owner of its own (r1) failed `opens the
        // selected work package through the signed-in session’s own work package owner`: expected 'empty'
        // to be 'p1', the session's owner never opened the work package.
        workPackages={session.workPackages}
        catalog={session.catalog}
        presence={presence}
        account={account}
        nav={nav}
        viewerAccountId={session.userId}
        {...(projectDraft === undefined ? {} : { takeProjectDraft: consumeProjectDraft })}
      />
    );
  },
});

/**
 * The directory page, fetched when somebody asks for it.
 *
 * **Its own chunk**, and it is the one route that can have one honestly: it is
 * a whole page — six vocabularies, their cards, their pickers — that a reader
 * who came to look at a plan never opens, and it was in the single 797 kB
 * bundle the sign-in form waits for. `app.tsx` blocks on `fetchMe()` before it
 * draws anything, so every byte in that bundle is a byte in front of the login
 * box.
 *
 * The plan's own big components — `GanttPanel`, `PlanCards` — are **not** split
 * here, and the reason is not bundle size: they are rendered inside `WbsTable`,
 * which 2,061 jsdom tests render synchronously and then assert on. A `lazy()`
 * boundary there turns every one of those assertions into a `waitFor`, which is
 * a decision about the shape of the whole suite rather than a chunk boundary,
 * and it belongs to a change that says so.
 */
const DirectoryPage = lazy(async () => ({
  default: (await import('@/components/directory/directory-page')).DirectoryPage,
}));

/** The directory, at `/directory`. No work package controls: see {@link DirectoryPage}. */
const directoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/directory',
  component: function DirectoryRoute() {
    const { session, account, nav } = directoryRoute.useRouteContext();
    const [window] = useState(() => loadWindowFrom(localToday(new Date())));
    const load = usePeopleLoad(window, session.directory);
    const credentialsOf = usePeopleCredentials(session.userId);
    const bindingOf = usePersonBindings(session.userId);
    return (
      // Nothing rather than a spinner: the chunk is fetched from the same
      // origin that just served the document, and a flash of "loading…"
      // between two paints is worse than the paint arriving a frame later. The
      // page reads on arrival anyway, so its own empty states are what a reader
      // sees first.
      <Suspense fallback={null}>
        <DirectoryPage
          directory={session.directory}
          nav={nav}
          account={account}
          loadOf={(person) => (
            <PersonLoadSummary view={load} personId={person.id} personName={person.name} />
          )}
          {...(credentialsOf === null ? {} : { credentialsOf })}
          {...(bindingOf === null ? {} : { bindingOf })}
        />
      </Suspense>
    );
  },
});

/**
 * Organization administration, at `/organization`. Reached by address only:
 * the page answers only after activation and a bound active organization, so
 * {@link PageNav} gains its link with the organization switcher (task 2.4).
 */
const organizationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/organization',
  component: function OrganizationRoute() {
    const { account, nav, session } = organizationRoute.useRouteContext();
    return <OrganizationPage nav={nav} account={account} userId={session.userId} />;
  },
});

/** The organization's spaces, at `/spaces` (`add-spaces`). */
const spacesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/spaces',
  component: function SpacesRoute() {
    const { account, nav } = spacesRoute.useRouteContext();
    return <SpacesPage nav={nav} account={account} />;
  },
});

/** One space, at `/spaces/$spaceId`; `all` is the virtual All work packages. */
const spaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/spaces/$spaceId',
  component: function SpaceRoute() {
    const { account, nav } = spaceRoute.useRouteContext();
    const { spaceId } = spaceRoute.useParams();
    return <SpacePage key={spaceId} spaceId={spaceId} nav={nav} account={account} />;
  },
});

const PersonLoadPage = lazy(async () => ({
  default: (await import('@/components/people/person-load-page')).PersonLoadPage,
}));

/**
 * One person's bookings across work packages, at `/people/:personId/load`, over the
 * eight weeks from the Monday of the viewer's current week. Its own chunk for
 * {@link DirectoryPage}'s reason: a page most sessions never open.
 */
const personLoadRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/people/$personId/load',
  component: function PersonLoadRoute() {
    const { account, nav } = personLoadRoute.useRouteContext();
    const { personId } = personLoadRoute.useParams();
    const [window] = useState(() => loadWindowFrom(localToday(new Date())));
    return (
      <Suspense fallback={null}>
        <PersonLoadPage personId={personId} window={window} nav={nav} account={account} />
      </Suspense>
    );
  },
});

const ProjectSettingsPage = lazy(async () => ({
  default: (await import('@/components/projects/project-settings-page')).ProjectSettingsPage,
}));

/** Reads the actual project owner before showing settings, including projects without a work package. */
const projectSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/settings',
  component: function ProjectSettingsRoute() {
    const { account, nav } = projectSettingsRoute.useRouteContext();
    const { projectId } = projectSettingsRoute.useParams();
    return (
      <Suspense fallback={<p>Loading project settings…</p>}>
        <ProjectSettingsPage key={projectId} projectId={projectId} nav={nav} account={account} />
      </Suspense>
    );
  },
});

const ProjectsPage = lazy(async () => ({
  default: (await import('@/components/projects/projects-page')).ProjectsPage,
}));

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: function ProjectsRoute() {
    const { account, nav, issueProjectDraft, takeProjectDraft } = projectsRoute.useRouteContext();
    const navigate = projectsRoute.useNavigate();
    const openNewProject = async () => {
      const id = issueProjectDraft();
      if (id === null) return;
      try {
        await navigate({ to: '/', state: { projectDraft: id } });
      } catch (cause) {
        takeProjectDraft(id);
        throw cause;
      }
    };
    return (
      <Suspense fallback={<p>Loading projects…</p>}>
        <ProjectsPage account={account} nav={nav} openNewProject={openNewProject} />
      </Suspense>
    );
  },
});

const routeTree = rootRoute.addChildren([
  projectsRoute,
  projectSettingsRoute,
  workPackageRoute,
  directoryRoute,
  organizationRoute,
  spacesRoute,
  spaceRoute,
  personLoadRoute,
]);

/**
 * The router for the signed-in region, built in code rather than generated.
 *
 * Two pages do not pay for a file-based generator and the watched artifact it
 * puts in the Vite build; ADR 0004 has the rest of that argument.
 *
 * `history` is a seam for tests, which enter at an address with
 * `createMemoryHistory`. Left out, the router takes the browser's own — which
 * is what makes a reload land on the page it was reloaded from.
 */
export function createAppRouter(context: RouteContext, history?: RouterHistory) {
  // Route render faults belong to AppFaultBoundary's sanitized disclosure; the router's global debug fallback would intercept them.
  // Proof: restoring the router debug catch hid four precise owner faults and bypassed
  // AppFaultBoundary sanitization; all five cases failed in scoped-step-settings.test.tsx.
  return createRouter({ routeTree, context, history, disableGlobalCatchBoundary: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

/**
 * Mounts the router **below** the auth gate.
 *
 * Nothing routed is reachable without a session, because this component is only
 * rendered by the branch `app.tsx` already chose: the sign-in form is not an
 * address, there is no redirect to get wrong, and a signed-out `/directory` is
 * simply the form with the address left alone — so signing in continues to the
 * page that was asked for. That is the whole of ADR 0004's second half, and
 * `app.test.tsx`'s `honours the address it was opened at, once the account is
 * in` is watched failing with the router hoisted above the gate.
 *
 * The router instance is created once and its **context** is refreshed on every
 * render, because the account menu and the presence slot are elements the gate
 * rebuilds when the session changes. A router recreated with them would throw
 * the current address away on a re-render. The session's runtime is context
 * too. A confirmed organization transition retires the previous resource region
 * and mounts a new router for the same account and the new organization.
 */
export function AppRouter({
  history,
  ...region
}: SignedInRegion & { history?: RouterHistory }): React.JSX.Element {
  const { session, presence, account } = region;
  const draft = useRef<{ id: string; scope: ResourceScope } | null>(null);
  const context = useMemo<RouteContext>(
    () => ({
      session,
      presence,
      account,
      nav: <PageNav organization={session.organization.kind === 'active'} />,
      issueProjectDraft: () => {
        const scope = session.resourceScope;
        if (scope.organization.kind !== 'active' || !scope.isCurrent()) return null;
        const id = crypto.randomUUID();
        draft.current = { id, scope };
        return id;
      },
      takeProjectDraft: (id) => {
        const pending = draft.current;
        // Proof: accepting an exhausted intent reopened the native dialog on browser Forward.
        if (pending?.id !== id) return false;
        draft.current = null;
        return pending.scope === session.resourceScope && pending.scope.isCurrent();
      },
    }),
    [session, presence, account],
  );
  const [router] = useState(() => createAppRouter(context, history));
  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ toLocation }) => {
        if (
          draft.current !== null &&
          (toLocation.pathname !== '/' || toLocation.state.projectDraft !== draft.current.id)
        )
          draft.current = null;
      }),
    [router],
  );
  return (
    <OrganizationResourcesProvider scope={session.resourceScope}>
      <RouterProvider router={router} context={context} />
    </OrganizationResourcesProvider>
  );
}
