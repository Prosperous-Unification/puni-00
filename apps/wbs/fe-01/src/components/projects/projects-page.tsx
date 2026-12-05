import { Link } from '@tanstack/react-router';
import { Button, CONTROL_HEIGHT } from '@ui/saas-01';
import { type ClientReply, listProjects } from '@wbs/contracts';
import { type ReactNode, useEffect, useState } from 'react';

import { AppHeader } from '@/components/chrome/app-header';
import {
  lostAccess,
  type RefusalOutcome,
  RELOAD,
  said,
} from '@/components/organization/organization-access';
import { OrganizationAccessLoss } from '@/components/organization/organization-access-loss';
import { failureMessage, unreachable } from '@/lib/http';
import { useResourceClient, useResourceScope } from '@/runtime/organization-resources';

const SHAPES = [listProjects] as const;
type ListedProject = Extract<
  ClientReply<typeof listProjects>,
  { kind: 'success' }
>['body']['projects'][number];
type View = { kind: 'loading' } | { kind: 'ready'; projects: ListedProject[] } | RefusalOutcome;

function describeRefusal(
  refusal: Extract<ClientReply<typeof listProjects>, { kind: 'refusal' }>['body'],
): RefusalOutcome {
  switch (refusal.error) {
    case 'unauthenticated':
    case 'organization_context_changed':
    case 'no_active_organization':
    case 'not_a_member':
      return lostAccess(refusal.error);
    case 'sso_required':
    case 'reauthentication_required':
      return lostAccess(refusal);
    case 'invalid_params':
    case 'invalid_query':
    case 'invalid_body':
    case 'invalid_json':
      return said(RELOAD);
    default:
      return unreachable(refusal);
  }
}

interface Props {
  nav: ReactNode;
  account: ReactNode;
  openNewProject: () => Promise<void>;
}

/** Lists the selected organization's visible Projects independently of any open Work Package. */
export function ProjectsPage({ nav, account, openNewProject }: Props): React.JSX.Element {
  const { organization } = useResourceScope();
  return (
    <>
      <AppHeader nav={nav} account={account} />
      <main className="bg-background text-foreground min-h-0 flex-1 overflow-y-auto font-sans">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:p-8">
          <h1 className="text-2xl font-semibold">Projects</h1>
          {organization.kind === 'active' ? (
            <ProjectsList
              key={organization.organizationId}
              organizationId={organization.organizationId}
              openNewProject={openNewProject}
            />
          ) : (
            <p>Projects are unavailable in this mode.</p>
          )}
        </div>
      </main>
    </>
  );
}

function ProjectsList({
  organizationId,
  openNewProject,
}: Pick<Props, 'openNewProject'> & { organizationId: string }): React.JSX.Element {
  const scope = useResourceScope();
  const client = useResourceClient(SHAPES);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [readVersion, setReadVersion] = useState(0);
  const [fault, setFault] = useState<Error | null>(null);
  useEffect(() => {
    let active = true;
    setView({ kind: 'loading' });
    void client
      .getApiProjects({})
      .then((reply) => {
        if (!active || !scope.isCurrent()) return;
        switch (reply.kind) {
          case 'success':
            // Proof: bypassing this guard published a foreign row instead of reaching the Projects owner fault.
            if (
              reply.body.projects.some(
                (project) =>
                  project.organizationId !== undefined && project.organizationId !== organizationId,
              )
            )
              throw new Error('Projects list returned another organization');
            setView({ kind: 'ready', projects: reply.body.projects });
            return;
          case 'failure':
            if (reply.failure.code !== 'cancelled') setView(said(failureMessage(reply.failure)));
            return;
          case 'refusal':
            setView(describeRefusal(reply.body));
            return;
          default:
            return unreachable(reply);
        }
      })
      .catch((cause: unknown) => {
        if (active && scope.isCurrent())
          setFault(new Error('Unexpected Projects list failure', { cause }));
      });
    return () => {
      active = false;
    };
  }, [client, organizationId, readVersion, scope]);

  if (fault !== null) throw fault;
  switch (view.kind) {
    case 'loading':
      return <p role="status">Loading projects…</p>;
    case 'lost':
      return <OrganizationAccessLoss loss={view.loss} />;
    case 'message':
      return (
        <div className="flex flex-col items-start gap-3">
          <p role="alert">{view.text}</p>
          <Button
            type="button"
            variant="outline"
            className={CONTROL_HEIGHT}
            onClick={() => {
              setReadVersion((version) => version + 1);
            }}
          >
            Retry projects
          </Button>
        </div>
      );
    case 'ready':
      return (
        <>
          {view.projects.length === 0 ? (
            <p>No projects are available to you.</p>
          ) : (
            <ul
              aria-label="Projects"
              className="border-border divide-border divide-y rounded-lg border"
            >
              {view.projects.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <span className="min-w-0 break-words">{project.name}</span>
                  {/* Proof: showing settings for every row exposed the shell link in the Projects View test. */}
                  {project.organizationId !== undefined && (
                    <Link
                      className="text-primary underline"
                      to="/projects/$projectId/settings"
                      params={{ projectId: project.id }}
                      aria-label={`Project settings for ${project.name}`}
                    >
                      Project settings
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            className={`self-start ${CONTROL_HEIGHT}`}
            onClick={() => {
              void openNewProject().catch((cause: unknown) => {
                if (scope.isCurrent())
                  setFault(new Error('Could not open project creation', { cause }));
              });
            }}
          >
            New project
          </Button>
        </>
      );
    default:
      return unreachable(view);
  }
}
