import { Link } from '@tanstack/react-router';
import { Button, CONTROL_HEIGHT, Input, Label } from '@ui/saas-01';
import { type ClientReply, deleteProject, readProject, renameProject } from '@wbs/contracts';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { AppHeader } from '@/components/chrome/app-header';
import {
  type AccessLoss,
  lostAccess,
  READ_ONLY,
  type RefusalOutcome,
  RELOAD,
  said,
} from '@/components/organization/organization-access';
import { OrganizationAccessLoss } from '@/components/organization/organization-access-loss';
import { ScopedSteps } from '@/components/organization/scoped-steps';
import { resolveStepWriteRefusal } from '@/components/organization/step-catalogue-access';
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTrigger,
} from '@/components/wbs/modal';
import { failureMessage, unreachable } from '@/lib/http';
import { useResourceClient, useResourceScope } from '@/runtime/organization-resources';

import { ProjectBudgetFactor } from './project-budget-factor';
import { ProjectPackageMove } from './project-package-move';
import { ProjectResolvedSteps } from './project-resolved-steps';

const SHAPES = [readProject, renameProject, deleteProject] as const;
type Project = Extract<ClientReply<typeof readProject>, { kind: 'success' }>['body']['project'];
type View =
  | { kind: 'loading'; budgetProjectId?: string }
  | { kind: 'failure'; message: string }
  | { kind: 'ready'; project: Project }
  | { kind: 'deleted' };
type Mutation = { kind: 'rename'; name: string } | { kind: 'delete' };
type MutationRefusal = Extract<
  ClientReply<typeof renameProject | typeof deleteProject>,
  { kind: 'refusal' }
>['body'];

/** Keeps nonempty refusals independent of how many child IDs the caller can see. */
function describeRefusal(
  refusal: MutationRefusal,
): RefusalOutcome | { kind: 'unavailable'; text: string } {
  switch (refusal.error) {
    case 'unauthenticated':
    case 'organization_context_changed':
    case 'no_active_organization':
    case 'not_a_member':
      return lostAccess(refusal.error);
    case 'sso_required':
    case 'reauthentication_required':
      return lostAccess(refusal);
    case 'forbidden':
      return said('You do not have permission to manage this project.');
    case 'insufficient_scope':
      return said(READ_ONLY);
    case 'name_taken':
      return said('A project already uses this name.');
    case 'not_empty':
      return said('Move all work packages out of this project before deleting it.');
    case 'last_super_admin':
      return said('Deleting this project would leave the organization without a super admin.');
    case 'not_found':
      return { kind: 'unavailable', text: 'This project is no longer available.' };
    case 'invalid_params':
    case 'invalid_query':
    case 'invalid_body':
    case 'invalid_json':
    case 'invalid_origin':
      return said(RELOAD);
    default:
      return unreachable(refusal);
  }
}
interface Props {
  projectId: string;
  nav: ReactNode;
  account: ReactNode;
}

/** Route ids address an actual admitted read; neither a picker shell nor a package supplies project authority. */
export function ProjectSettingsPage(props: Props): React.JSX.Element {
  const { organization } = useResourceScope();
  // Proof: inverting admission lost the explicit inactive state in scoped-step-settings.test.tsx.
  return organization.kind === 'active' ? (
    <ProjectSettingsReader
      key={organization.organizationId}
      {...props}
      organizationId={organization.organizationId}
    />
  ) : (
    <>
      <AppHeader nav={props.nav} account={props.account} />
      <main className="p-6">
        <p>Choose an organization to view project settings.</p>
      </main>
    </>
  );
}

function ProjectSettingsReader({
  projectId,
  organizationId,
  nav,
  account,
}: Props & { organizationId: string }): React.JSX.Element {
  const client = useResourceClient(SHAPES);
  const submitting = useRef(false);
  const readEpoch = useRef(0);
  const [view, setView] = useState<View>({ kind: 'loading' }),
    [readVersion, setReadVersion] = useState(0),
    [stepsVersion, setStepsVersion] = useState(0),
    [loss, setLoss] = useState<AccessLoss | null>(null),
    [fault, setFault] = useState<Error | null>(null),
    [nameDraft, setNameDraft] = useState<string | null>(null),
    [confirmDelete, setConfirmDelete] = useState(false),
    [pending, setPending] = useState(false),
    [feedback, setFeedback] = useState<string | null>(null),
    [moveNotice, setMoveNotice] = useState<string | null>(null);
  const refreshAfterMove = useCallback((message: string) => {
    setMoveNotice(message);
    setReadVersion((version) => version + 1);
  }, []);
  const changed = useCallback(() => {
    setStepsVersion((version) => version + 1);
  }, []);
  const refresh = useCallback(() => {
    setReadVersion((version) => version + 1);
  }, []);
  const unavailable = useCallback((message: string) => {
    // Proof: an older held Project response restored the withdrawn editor without this fence.
    readEpoch.current += 1;
    // Proof: retaining confirmation on withdrawal left Refresh disabled after the dialog unmounted.
    setConfirmDelete(false);
    setNameDraft(null);
    setFeedback(null);
    setView({ kind: 'failure', message });
  }, []);
  useEffect(() => {
    let owned = true;
    const epoch = ++readEpoch.current;
    const isCurrent = () => owned && readEpoch.current === epoch;
    // Proof: unmounting the budget editor on refresh left the old factor after the held write committed.
    // The other settings remount after the Project read, preserving their existing refresh behavior.
    setView((current) => {
      if (current.kind === 'loading' && current.budgetProjectId === projectId) return current;
      if (
        current.kind === 'ready' &&
        current.project.id === projectId &&
        current.project.organizationId === organizationId
      )
        return { kind: 'loading', budgetProjectId: projectId };
      return { kind: 'loading' };
    });
    async function readProjectOwner() {
      const reply = await client.getApiProjectsById({ params: { id: projectId } });
      // Proof: omitting this fence let the held older project replace Newer project in scoped-step-settings.test.tsx.
      if (!isCurrent()) return;
      switch (reply.kind) {
        case 'success':
          // Proof: omitting this guard failed the precise another-project fault case in scoped-step-settings.test.tsx.
          if (reply.body.project.id !== projectId)
            throw new Error('Project settings read returned another project');
          // Proof: omitting this guard failed the precise another-organization fault case in scoped-step-settings.test.tsx.
          if (reply.body.project.organizationId !== organizationId)
            throw new Error('Project settings read returned another organization');
          setView({ kind: 'ready', project: reply.body.project });
          return;
        case 'failure':
          if (reply.failure.code !== 'cancelled')
            setView({ kind: 'failure', message: failureMessage(reply.failure) });
          return;
        case 'refusal': {
          if (reply.body.error === 'forbidden') {
            setView({
              kind: 'failure',
              message: 'You do not have permission to view this project.',
            });
            return;
          }
          if (reply.body.error === 'not_found') {
            setView({ kind: 'failure', message: 'This project is no longer available.' });
            return;
          }
          const outcome = resolveStepWriteRefusal(reply.body);
          if (outcome.kind === 'lost') setLoss(outcome.loss);
          else setView({ kind: 'failure', message: outcome.text });
          return;
        }
        default:
          return unreachable(reply);
      }
    }
    void readProjectOwner().catch((cause: unknown) => {
      if (isCurrent()) setFault(new Error('Unexpected project settings read failure', { cause }));
    });
    return () => {
      owned = false;
    };
  }, [client, projectId, organizationId, readVersion]);
  function mutate(mutation: Mutation) {
    // Proof: dropping the synchronous guard sent two PATCH requests before the held response.
    if (view.kind !== 'ready' || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFeedback(null);
    const params = { id: projectId };
    async function submit() {
      try {
        const reply =
          mutation.kind === 'rename'
            ? await client.patchApiProjectsById({ params, body: { name: mutation.name } })
            : await client.deleteApiProjectsById({ params });
        switch (reply.kind) {
          case 'failure':
            if (reply.failure.code !== 'cancelled') setFeedback(failureMessage(reply.failure));
            return;
          case 'refusal': {
            const outcome = describeRefusal(reply.body);
            if (outcome.kind === 'lost') setLoss(outcome.loss);
            // Proof: keeping a write-time 404 inline retained the deleted Project's settings.
            else if (outcome.kind === 'unavailable') unavailable(outcome.text);
            else setFeedback(outcome.text);
            return;
          }
          case 'success': {
            if (reply.representation === 'empty') {
              setView({ kind: 'deleted' });
              return;
            }
            const renamed = reply.body.project;
            // Proof: removing either identity check published the corresponding foreign PATCH success.
            if (renamed.id !== projectId || renamed.organizationId !== organizationId)
              throw new Error('Project rename returned another Project or organization');
            setView((current) =>
              current.kind === 'ready'
                ? { kind: 'ready', project: { ...current.project, ...renamed } }
                : current,
            );
            setNameDraft(null);
            return;
          }
          default:
            return unreachable(reply);
        }
      } finally {
        submitting.current = false;
        setPending(false);
      }
    }
    void submit().catch((cause: unknown) => {
      setFault(new Error('Unexpected Project settings write failure', { cause }));
    });
  }
  if (fault !== null) throw fault;
  const name = nameDraft ?? (view.kind === 'ready' ? view.project.name : '');
  const showBudget =
    (view.kind === 'ready' && view.project.id === projectId) ||
    (view.kind === 'loading' && view.budgetProjectId === projectId);
  const canRename =
    view.kind === 'ready' && name.trim() !== '' && name.trim() !== view.project.name && !pending;
  const notice =
    feedback === null ? null : (
      <p role="alert" className="text-destructive text-sm">
        {feedback}
      </p>
    );
  return (
    <>
      <AppHeader nav={nav} account={account} />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
        {loss !== null ? (
          <OrganizationAccessLoss loss={loss} />
        ) : view.kind === 'deleted' ? (
          <>
            <h1
              className="m-0 text-2xl font-semibold"
              tabIndex={-1}
              ref={(heading) => {
                heading?.focus();
              }}
            >
              Project deleted
            </h1>
            <Link to="/" className="self-start underline">
              Back to work packages
            </Link>
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">Project settings</p>
            <h1 className="m-0 text-2xl font-semibold">
              {view.kind === 'ready' ? view.project.name : 'Project settings'}
            </h1>
            <Button
              type="button"
              variant="outline"
              className={`self-start ${CONTROL_HEIGHT}`}
              disabled={pending || confirmDelete}
              onClick={() => {
                if (submitting.current) return;
                setNameDraft(null);
                setFeedback(null);
                setMoveNotice(null);
                setReadVersion((version) => version + 1);
              }}
            >
              Refresh project
            </Button>
            {/* Proof: a budget-factor authority loss left the moved Work Package name visible without this fence. */}
            {view.kind === 'ready' && moveNotice !== null && <p role="status">{moveNotice}</p>}
            {view.kind === 'loading' && <p>Loading project…</p>}
            {view.kind === 'failure' && (
              <p role="alert" className="text-destructive text-sm">
                {view.message}
              </p>
            )}
            {showBudget && (
              <ProjectBudgetFactor
                key={projectId}
                projectId={projectId}
                onAccessLost={setLoss}
                onUnavailable={unavailable}
                readVersion={readVersion}
                onRefresh={refresh}
              />
            )}
            {view.kind === 'ready' && (
              <>
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canRename) mutate({ kind: 'rename', name: name.trim() });
                  }}
                >
                  <Label className="grid gap-2">
                    Project name
                    <Input
                      value={name}
                      className={CONTROL_HEIGHT}
                      disabled={pending}
                      required
                      onChange={(event) => {
                        setNameDraft(event.currentTarget.value);
                      }}
                    />
                  </Label>
                  <Button type="submit" className={CONTROL_HEIGHT} disabled={!canRename}>
                    Save project name
                  </Button>
                </form>
                {!confirmDelete && notice}
                <Modal
                  open={confirmDelete}
                  onOpenChange={(open) => {
                    if (submitting.current) return;
                    setFeedback(null);
                    setConfirmDelete(open);
                  }}
                >
                  {/* Proof: issuing DELETE from the trigger failed the confirmation and cancel case. */}
                  <ModalTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      className={`self-start ${CONTROL_HEIGHT}`}
                      disabled={pending}
                    >
                      Delete project
                    </Button>
                  </ModalTrigger>
                  <ModalContent closeButton={false}>
                    <ModalHeader>
                      <ModalTitle>Delete {view.project.name}?</ModalTitle>
                      <ModalDescription>
                        Only an empty project can be deleted. This action cannot be undone.
                      </ModalDescription>
                    </ModalHeader>
                    {notice}
                    <ModalFooter>
                      <Button
                        type="button"
                        variant="outline"
                        className={CONTROL_HEIGHT}
                        disabled={pending}
                        onClick={() => {
                          setFeedback(null);
                          setConfirmDelete(false);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        className={CONTROL_HEIGHT}
                        disabled={pending}
                        onClick={() => {
                          if (confirmDelete) mutate({ kind: 'delete' });
                        }}
                      >
                        Confirm deletion
                      </Button>
                    </ModalFooter>
                  </ModalContent>
                </Modal>
                {view.project.workPackages.length > 0 && (
                  <section aria-label="Work packages" className="flex flex-col gap-2">
                    <h2 className="text-lg font-semibold">Work packages</h2>
                    <ul className="flex flex-wrap gap-2">
                      {view.project.workPackages.map((workPackage) => (
                        <li key={workPackage.id}>
                          <ProjectPackageMove
                            source={view.project}
                            workPackage={workPackage}
                            onRefresh={refreshAfterMove}
                            onAccessLost={setLoss}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <ScopedSteps
                  scope={{
                    scopeKind: 'project',
                    scopeId: view.project.id,
                    name: view.project.name,
                  }}
                  onChanged={changed}
                  onAccessLost={setLoss}
                />
                <ProjectResolvedSteps
                  projectId={view.project.id}
                  version={stepsVersion}
                  onAccessLost={setLoss}
                  onUnavailable={unavailable}
                />
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
