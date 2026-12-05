import { Button, CONTROL_HEIGHT, SELECT_CLASS } from '@ui/saas-01';
import {
  type Client,
  type ClientReply,
  listProjects,
  moveWorkPackage,
  readProject,
  readWorkPackage,
  type StepNodesInUseDetails,
} from '@wbs/contracts';
import { useEffect, useRef, useState } from 'react';

import {
  type AccessLoss,
  lostAccess,
  READ_ONLY,
  RELOAD,
  said,
} from '@/components/organization/organization-access';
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
import { useResourceClient } from '@/runtime/organization-resources';

const SHAPES = [listProjects, moveWorkPackage, readProject, readWorkPackage] as const;
interface Named {
  id: string;
  name: string;
}
type Destinations =
  | { kind: 'loading' }
  | { kind: 'ready'; projects: readonly Named[] }
  | { kind: 'failed'; message: string };
type Preview = { kind: 'idle' | 'checking' | 'clear' } | { kind: 'blocked'; message: string };
type MoveRefusal = Extract<ClientReply<typeof moveWorkPackage>, { kind: 'refusal' }>['body'];
interface Props {
  source: Named & { organizationId: string };
  workPackage: Named;
  onRefresh: (message: string) => void;
  onAccessLost: (loss: AccessLoss) => void;
}

function protectedMessage(usage: StepNodesInUseDetails): string {
  const example = usage.pairs
    .slice(0, 1)
    .map(({ name, stepId }) => ` For example, “${name}” (Step ${stepId}).`);
  return `This move would make ${String(usage.count)} Step ${usage.count === 1 ? 'node' : 'nodes'} with protected data unavailable.${example.join('')}`;
}

function describeRefusal(refusal: Exclude<MoveRefusal, { error: 'source_project_changed' }>) {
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
      return said('You do not have permission to move this work package.');
    case 'insufficient_scope':
      return said(READ_ONLY);
    case 'not_found':
      return said('The work package or destination is no longer available.');
    case 'dependency_crosses_project':
      return said('A dependency would cross Projects after this move.');
    case 'type_not_allowed_in_project':
      return said('The destination Project excludes work item types used in this work package.');
    case 'step_nodes_in_use':
      return said(protectedMessage(refusal));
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

/** A committed move and the later placement are separate observations. */
async function readPlacement(
  client: Client<typeof SHAPES>,
  organizationId: string,
  packageId: string,
  targetId: string,
  movedName: string,
) {
  const [current, destination] = await Promise.all([
    client.getApiWorkPackagesById({ params: { id: packageId } }),
    client.getApiProjectsById({ params: { id: targetId } }),
  ]);
  if (current.kind !== 'success' || destination.kind !== 'success')
    return `Moved ${movedName}. Current placement could not be loaded.`;
  const { workPackage } = current.body;
  const { project } = destination.body;
  // Proof: removing the identity check passed three foreign readbacks into the success notice.
  if (
    workPackage.id !== packageId ||
    project.id !== targetId ||
    project.organizationId !== organizationId
  )
    throw new Error('Move readback returned another resource');
  if (
    workPackage.projectId !== targetId ||
    !project.workPackages.some(({ id }) => id === packageId)
  )
    return `Moved ${workPackage.name}. Its current placement has changed.`;
  return `Moved ${workPackage.name} to ${project.name}.`;
}

/** Each opening owns its destination reads, previews and confirmation. */
export function ProjectPackageMove(props: Props): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const applying = useRef(false);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!applying.current) setOpen(next);
      }}
    >
      <ModalTrigger asChild>
        <Button type="button" variant="outline" className={CONTROL_HEIGHT}>
          Move {props.workPackage.name}
        </Button>
      </ModalTrigger>
      {open && (
        <MoveDialog
          {...props}
          applying={applying}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </Modal>
  );
}

function MoveDialog({
  source,
  workPackage,
  onRefresh,
  onAccessLost,
  applying,
  onClose,
}: Props & {
  applying: React.RefObject<boolean>;
  onClose: () => void;
}): React.JSX.Element {
  const client = useResourceClient(SHAPES);
  const lifetime = useRef(0);
  const [version, setVersion] = useState(0);
  const [destinations, setDestinations] = useState<Destinations>({ kind: 'loading' });
  const [selectedId, setSelectedId] = useState('');
  const [preview, setPreview] = useState<Preview>({ kind: 'idle' });
  const [sending, setSending] = useState(false);
  const [fault, setFault] = useState<Error | null>(null);

  useEffect(() => {
    let current = true;
    async function read() {
      const reply = await client.getApiProjects({});
      if (!current) return;
      if (reply.kind === 'success') {
        setDestinations({
          kind: 'ready',
          projects: reply.body.projects.filter(({ id }) => id !== source.id),
        });
        return;
      }
      if (reply.kind === 'failure') {
        setDestinations({ kind: 'failed', message: failureMessage(reply.failure) });
        return;
      }
      const refusal = describeRefusal(reply.body);
      if (refusal.kind === 'lost') onAccessLost(refusal.loss);
      else setDestinations({ kind: 'failed', message: refusal.text });
    }
    void read().catch((cause: unknown) => {
      if (current) setFault(new Error('Unexpected move destination read failure', { cause }));
    });
    return () => {
      current = false;
      lifetime.current += 1;
    };
  }, [client, onAccessLost, source.id, version]);

  const destination =
    destinations.kind === 'ready'
      ? destinations.projects.find(({ id }) => id === selectedId)
      : undefined;

  function request(dryRun: boolean) {
    // Proof: removing the preview gate also enabled Confirm for a destination with no preview.
    if (
      destination === undefined ||
      applying.current ||
      (dryRun ? preview.kind === 'checking' : preview.kind !== 'clear')
    )
      return;
    const target = destination;
    const intent = ++lifetime.current;
    if (dryRun) setPreview({ kind: 'checking' });
    else {
      applying.current = true;
      setSending(true);
    }
    async function submit() {
      try {
        const reply = await client.postApiWorkPackagesByIdMove({
          params: { id: workPackage.id },
          body: { projectId: target.id, expectedSourceProjectId: source.id, dryRun },
        });
        // Proof: dropping this fence admitted a held preview after the selection changed and returned.
        if (lifetime.current !== intent) return;
        if (reply.kind === 'failure') {
          setPreview({ kind: 'blocked', message: failureMessage(reply.failure) });
          return;
        }
        if (reply.kind === 'refusal') {
          if (reply.body.error === 'source_project_changed') {
            onClose();
            onRefresh(`${workPackage.name} is no longer in this Project.`);
            return;
          }
          const refusal = describeRefusal(reply.body);
          if (refusal.kind === 'lost') onAccessLost(refusal.loss);
          else setPreview({ kind: 'blocked', message: refusal.text });
          return;
        }
        const moved = reply.body;
        if ('wouldRefuse' in moved) {
          if (!dryRun) throw new Error('Move apply returned a preview');
          setPreview(
            moved.wouldRefuse === null
              ? { kind: 'clear' }
              : { kind: 'blocked', message: protectedMessage(moved) },
          );
          return;
        }
        // Proof: omitting receipt validation failed four precise identity faults in the mounted View.
        if (
          dryRun ||
          moved.workPackageId !== workPackage.id ||
          moved.projectId !== target.id ||
          moved.sourceProject.id !== source.id ||
          moved.targetProject.id !== target.id
        )
          throw new Error('Move response does not match the requested placement');
        const message = await readPlacement(
          client,
          source.organizationId,
          workPackage.id,
          target.id,
          workPackage.name,
        );
        if (lifetime.current !== intent) return;
        onClose();
        onRefresh(message);
      } finally {
        if (!dryRun) {
          applying.current = false;
          if (lifetime.current === intent) setSending(false);
        }
      }
    }
    void submit().catch((cause: unknown) => {
      if (lifetime.current === intent)
        setFault(new Error('Unexpected work package move failure', { cause }));
    });
  }

  if (fault !== null) throw fault;
  return (
    <ModalContent closeButton={false}>
      <ModalHeader>
        <ModalTitle>Move {workPackage.name}</ModalTitle>
        <ModalDescription>
          Choose a destination for this work package from {source.name}.
        </ModalDescription>
      </ModalHeader>
      {destinations.kind === 'loading' && <p role="status">Loading projects…</p>}
      {destinations.kind === 'failed' && (
        <>
          <p role="alert">{destinations.message}</p>
          <Button
            type="button"
            variant="outline"
            className={CONTROL_HEIGHT}
            onClick={() => {
              setDestinations({ kind: 'loading' });
              setVersion((current) => current + 1);
            }}
          >
            Retry projects
          </Button>
        </>
      )}
      {destinations.kind === 'ready' &&
        (destinations.projects.length === 0 ? (
          <p role="status">No other projects are available.</p>
        ) : (
          <label className="grid gap-2">
            Destination project
            <select
              className={SELECT_CLASS}
              value={selectedId}
              disabled={sending}
              onChange={(event) => {
                if (applying.current) return;
                lifetime.current += 1;
                setSelectedId(event.currentTarget.value);
                setPreview({ kind: 'idle' });
              }}
            >
              <option value="">Choose a project</option>
              {destinations.projects.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
      {preview.kind === 'checking' && <p role="status">Checking the move…</p>}
      {preview.kind === 'clear' && destination !== undefined && (
        <p role="status">Ready to move to {destination.name}.</p>
      )}
      {preview.kind === 'blocked' && (
        <p role="alert" className="text-destructive">
          {preview.message}
        </p>
      )}
      <ModalFooter>
        <Button
          type="button"
          variant="outline"
          className={CONTROL_HEIGHT}
          disabled={sending}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          className={CONTROL_HEIGHT}
          disabled={destination === undefined || sending || preview.kind === 'checking'}
          onClick={() => {
            request(true);
          }}
        >
          Preview move
        </Button>
        <Button
          type="button"
          className={CONTROL_HEIGHT}
          disabled={destination === undefined || sending || preview.kind !== 'clear'}
          onClick={() => {
            request(false);
          }}
        >
          Confirm move
        </Button>
      </ModalFooter>
    </ModalContent>
  );
}
