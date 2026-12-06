import { Button, CONTROL_HEIGHT, Input, Label } from '@ui/saas-01';
import { type ClientReply, patchProjectSettings, readProjectSettings } from '@wbs/contracts';
import { settingCatalogue } from '@wbs/domain/settings/catalogue';
import { useEffect, useId, useRef, useState } from 'react';

import {
  type AccessLoss,
  lostAccess,
  READ_ONLY,
  type RefusalOutcome,
  RELOAD,
  said,
} from '@/components/organization/organization-access';
import { failureMessage, unreachable } from '@/lib/http';
import { useResourceClient, useResourceScope } from '@/runtime/organization-resources';

const SHAPES = [readProjectSettings, patchProjectSettings] as const;
const catalogue = settingCatalogue.budgetFactor;
type Reply = ClientReply<(typeof SHAPES)[number]>;
type Factor = Extract<Reply, { kind: 'success' }>['body']['settings']['budgetFactor'];
type Refusal = Extract<Reply, { kind: 'refusal' }>['body'];
type View =
  | { kind: 'loading' }
  | { kind: 'failure'; message: string }
  | { kind: 'ready'; factor: Factor; readOnly: boolean };

/** A Project factor can only come from the catalogue default or the addressed Project. */
function verifyFactor(factor: Factor, projectId: string): void {
  const source = factor.provenance;
  // Proof: bypassing the owner check rendered a foreign Project's factor.
  if (source.level !== 'default' && (source.level !== 'project' || source.id !== projectId))
    throw new Error('Budget factor provenance does not match the Project');
  // Proof: bypassing validation rendered an invented default and an out-of-range override.
  if (
    !catalogue.value.allows(factor.value) ||
    (source.level === 'default' && factor.value !== catalogue.defaultValue)
  )
    throw new Error('Project budget factor is invalid');
}

function describeRefusal(
  refusal: Refusal,
): RefusalOutcome | { kind: 'unavailable' | 'read_only'; text: string } {
  switch (refusal.error) {
    case 'unauthenticated':
    case 'organization_context_changed':
    case 'no_active_organization':
    case 'not_a_member':
      return lostAccess(refusal.error);
    case 'sso_required':
    case 'reauthentication_required':
      return lostAccess(refusal);
    case 'not_found':
      return { kind: 'unavailable', text: 'This project is no longer available.' };
    case 'forbidden':
      return refusal.permission === 'project.read'
        ? { kind: 'unavailable', text: 'You do not have permission to view this project.' }
        : { kind: 'read_only', text: 'You do not have permission to change the budget factor.' };
    case 'insufficient_scope':
      return { kind: 'read_only', text: READ_ONLY };
    case 'invalid_value':
      return said('Enter a number greater than 0 and no more than 1,000.');
    case 'not_overridable_here':
      return said('The budget factor cannot be changed here.');
    case 'taken':
    case 'malformed':
    case 'contrast':
    case 'invalid_params':
    case 'invalid_query':
    case 'invalid_json':
    case 'invalid_body':
    case 'invalid_origin':
      return said(RELOAD);
    default:
      return unreachable(refusal);
  }
}

interface Props {
  projectId: string;
  readVersion: number;
  onRefresh: () => void;
  onAccessLost: (loss: AccessLoss) => void;
  onUnavailable: (message: string) => void;
}

/** Edits the Project-owned override and shows the effective default or Project value. */
export function ProjectBudgetFactor({
  projectId,
  readVersion,
  onRefresh,
  onAccessLost,
  onUnavailable,
}: Props): React.JSX.Element {
  const title = useId();
  const client = useResourceClient(SHAPES);
  const scope = useResourceScope();
  const lifetime = useRef(0);
  const pending = useRef(false);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const lastRead = useRef<{ version: number; client: typeof client } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [fault, setFault] = useState<Error | null>(null);

  useEffect(() => {
    setSaving(false);
    return () => {
      lifetime.current += 1;
      pending.current = false;
    };
  }, [client, projectId]);

  useEffect(() => {
    // Proof: omitting saving issued a second settings GET before the held PATCH was delivered.
    if (saving || (lastRead.current?.version === readVersion && lastRead.current.client === client))
      return;
    let owned = true;
    setView({ kind: 'loading' });
    setDraft(null);
    setNotice(null);
    const isCurrent = () => owned && scope.isCurrent();
    async function read() {
      const reply = await client.getApiProjectsByIdSettings({ params: { id: projectId } });
      if (!isCurrent()) return;
      lastRead.current = { version: readVersion, client };
      if (reply.kind === 'success') {
        const factor = reply.body.settings.budgetFactor;
        verifyFactor(factor, projectId);
        setView({ kind: 'ready', factor, readOnly: false });
      } else if (reply.kind === 'failure') {
        if (reply.failure.code !== 'cancelled')
          setView({ kind: 'failure', message: failureMessage(reply.failure) });
      } else {
        const refusal = describeRefusal(reply.body);
        if (refusal.kind === 'lost') onAccessLost(refusal.loss);
        else if (refusal.kind === 'unavailable') onUnavailable(refusal.text);
        else setView({ kind: 'failure', message: refusal.text });
      }
    }
    void read().catch((cause: unknown) => {
      if (isCurrent())
        setFault(new Error('Unexpected Project budget factor read failure', { cause }));
    });
    return () => {
      owned = false;
    };
  }, [client, onAccessLost, onUnavailable, projectId, readVersion, saving, scope]);

  function save(value: number | null) {
    // Proof: removing the synchronous pending check admitted two PATCH requests from one render.
    if (view.kind !== 'ready' || view.readOnly || pending.current || !scope.isCurrent()) return;
    const epoch = lifetime.current;
    const isCurrent = () => lifetime.current === epoch && scope.isCurrent();
    pending.current = true;
    setSaving(true);
    setNotice(null);
    async function write() {
      try {
        const reply = await client.patchApiProjectsByIdSettings({
          params: { id: projectId },
          body: { budgetFactor: value },
        });
        if (!isCurrent()) return;
        if (reply.kind === 'success') {
          const factor = reply.body.settings.budgetFactor;
          verifyFactor(factor, projectId);
          // Proof: dropping the value check published a response that differed from the requested factor.
          if (
            value === null
              ? factor.provenance.level !== 'default'
              : factor.provenance.level !== 'project' || factor.value !== value
          )
            throw new Error('Project budget factor write returned a different setting');
          setView({ kind: 'ready', factor, readOnly: false });
          setDraft(null);
        } else if (reply.kind === 'failure') {
          if (reply.failure.code !== 'cancelled') setNotice(failureMessage(reply.failure));
        } else {
          const refusal = describeRefusal(reply.body);
          if (refusal.kind === 'lost') onAccessLost(refusal.loss);
          else if (refusal.kind === 'unavailable') onUnavailable(refusal.text);
          else {
            if (refusal.kind === 'read_only') {
              setView((current) =>
                current.kind === 'ready' ? { ...current, readOnly: true } : current,
              );
              setDraft(null);
            }
            setNotice(refusal.text);
          }
        }
      } finally {
        if (isCurrent()) {
          pending.current = false;
          setSaving(false);
        }
      }
    }
    void write().catch((cause: unknown) => {
      if (isCurrent())
        setFault(new Error('Unexpected Project budget factor write failure', { cause }));
    });
  }

  if (fault !== null) throw fault;
  const factor = view.kind === 'ready' ? view.factor : null;
  const field = draft ?? (factor === null ? '' : String(factor.value));
  const value = Number(field);
  const canSave =
    view.kind === 'ready' &&
    !view.readOnly &&
    !saving &&
    catalogue.value.allows(value) &&
    (view.factor.provenance.level === 'default' || value !== view.factor.value);
  return (
    <section aria-labelledby={title} className="flex flex-col gap-2">
      <h2 id={title} className="text-lg font-semibold">
        Budget factor
      </h2>
      {view.kind === 'loading' && <p role="status">Loading budget factor…</p>}
      {view.kind === 'failure' && (
        <>
          <p role="alert" className="text-destructive text-sm">
            {view.message}
          </p>
          <Button
            type="button"
            variant="outline"
            className={`self-start ${CONTROL_HEIGHT}`}
            onClick={onRefresh}
          >
            Retry budget factor
          </Button>
        </>
      )}
      {view.kind === 'ready' && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) save(value);
          }}
        >
          <div className="flex flex-col gap-2">
            <Label className="grid gap-2">
              Budget factor
              <Input
                type="number"
                step="any"
                value={field}
                readOnly={view.readOnly}
                disabled={saving}
                required
                onChange={(event) => {
                  setDraft(event.currentTarget.value);
                }}
              />
            </Label>
            <p className="text-muted-foreground text-sm">
              {view.factor.provenance.level === 'project' ? 'Project override' : 'Default'}
            </p>
          </div>
          <Button type="submit" className={CONTROL_HEIGHT} disabled={!canSave}>
            Save budget factor
          </Button>
          <Button
            type="button"
            variant="outline"
            className={CONTROL_HEIGHT}
            disabled={saving || view.readOnly || view.factor.provenance.level !== 'project'}
            onClick={() => {
              save(null);
            }}
          >
            Clear override
          </Button>
        </form>
      )}
      {notice !== null && (
        <p role="alert" className="text-destructive text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
