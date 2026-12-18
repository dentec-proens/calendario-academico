import type { CalendarRecord, CalendarState, CalendarSave } from '../types.ts';
import { equalValues } from '#src/shared/equal.ts';
import { createAutosaver } from '../../../autosave.ts';
import type { AutosaveStatus } from '../../../autosave.ts';
import { kinds } from '#src/domain/calendar/offers.ts';
import { isPublished } from '#src/domain/calendar/lifecycle.ts';
import { policyFor, rulesetVersion } from '#src/domain/policies/registry.ts';

export interface EditorSnapshot {
  record: CalendarRecord;
  state: CalendarState;
  dirty: boolean;
  unapplied: boolean;
  /** IDs of the forms with values not yet applied. */
  unappliedForms: readonly string[];
  status: AutosaveStatus | 'idle';
  error: string;
  errorCode?: string;
  remote: CalendarRecord | null;
  formEpoch: number;
  /** Counts the changes to the state, not its confirmation, which an offer to undo depends on. */
  edits: number;
}

/**
 * Indica se o servidor está avaliando o calendário sob uma versão de regras posterior à que este
 * bundle conhece. Calendários publicados congelam a versão da publicação e versões anteriores à do
 * bundle local não são consideradas defasadas.
 */
export function hasNewerServerRules(record: CalendarRecord): boolean {
  if (isPublished(record.status)) return false;
  const server = record.state.rulesetVersion;
  if (!server) return false;
  try {
    const policy = policyFor(record.state.year);
    const local = policy.rulesetVersion(record.state);
    if (server === local) return false;
    const changes = policy.rulesetChanges;
    const serverIndex = changes.findIndex((change) => change.version === server);
    if (serverIndex < 0) return true;
    const localIndex = changes.findIndex((change) => change.version === local);
    return localIndex >= 0 && serverIndex > localIndex;
  } catch {
    return true;
  }
}

function failureCode(detail: unknown) {
  return detail && typeof detail === 'object' && 'code' in detail && typeof detail.code === 'string'
    ? detail.code
    : undefined;
}

/** An expired session is the one refusal that clears by itself, so it says what to do instead. */
function failureMessage(detail: unknown) {
  if (!(detail instanceof Error)) return 'Não foi possível salvar.';
  return 'status' in detail && detail.status === 401
    ? 'Sua sessão expirou. Entre novamente: as alterações continuam nesta página.'
    : detail.message;
}

function withoutStamp(state: CalendarState) {
  const { rulesetVersion: _stamp, ...content } = state;
  return content;
}

export function createEditorSession(
  record: CalendarRecord,
  write: (body: { state: CalendarState; version: number }) => Promise<CalendarSave>,
  readOnly = false,
  canEdit = () => true,
  onSaveFailure: (error: unknown) => void = () => undefined,
) {
  let current: EditorSnapshot = {
    record: structuredClone(record),
    state: structuredClone(record.state),
    dirty: false,
    unapplied: false,
    unappliedForms: [],
    status: 'idle',
    error: '',
    errorCode: undefined,
    remote: null,
    formEpoch: 0,
    edits: 0,
  };
  let active = true;
  let abandoned = false;
  let accessSuspended = false;
  let suspendedStatus: Pick<EditorSnapshot, 'status' | 'error' | 'errorCode'> | null = null;
  const listeners = new Set<() => void>();
  const forms = new Set<string>();
  function publish(update: Partial<EditorSnapshot>) {
    if (!active) return;
    current = { ...current, ...update };
    for (const listener of listeners) listener();
  }
  const saver = createAutosaver({
    isDirty: () => current.dirty,
    snapshot: () => ({ state: current.state, version: current.record.version }),
    write: async (sent) => {
      try {
        return await write(sent);
      } catch (cause) {
        onSaveFailure(cause);
        throw cause;
      }
    },
    onSaved: (saved, sent) => {
      const unchanged = equalValues(current.state, sent.state);
      // Tabs opened before a save stopped recording the base read it here; this one reads the base
      // from the calendar, which the subscription keeps current.
      const { base: _base, unchanged: _unchanged, ...value } = saved;
      // The save result has no identity; a snapshot received meanwhile carries the latest one, and
      // the latest base with it.
      const described =
        current.remote && current.remote.version <= saved.version ? current.remote : current.record;
      const confirmed = {
        ...current.record,
        courses: described.courses,
        classes: described.classes,
        shifts: described.shifts,
        label: described.label,
        name: described.name,
        currentCatalogueRevision: described.currentCatalogueRevision,
        institutionalEvents: described.institutionalEvents,
        ...value,
        offerKinds: kinds(saved.state),
      };
      publish({
        record: confirmed,
        ...(unchanged ? { state: structuredClone(saved.state) } : {}),
        dirty: !unchanged,
        remote: current.remote && current.remote.version <= saved.version ? null : current.remote,
      });
    },
    onStatus: (status, detail) => {
      const failed = status === 'error' || status === 'blocked';
      const update = {
        status,
        error: failed ? failureMessage(detail) : '',
        errorCode: failed ? failureCode(detail) : undefined,
      };
      if (accessSuspended) suspendedStatus = update;
      else publish(update);
    },
  });
  function assertEditing() {
    if (!canEdit()) throw new Error('Aguarde a atualização do portal.');
    if (abandoned || !active) throw new Error('A sessão de edição foi encerrada.');
    if (accessSuspended) throw new Error('Entre novamente para salvar as alterações.');
    if (readOnly) throw new Error('Consulta em modo somente leitura.');
  }
  return {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    apply(command: (state: CalendarState) => CalendarState) {
      assertEditing();
      if (current.status === 'blocked')
        throw new Error(current.error || 'Resolva o conflito antes de aplicar alterações.');
      const changed = command(structuredClone(current.state));
      const state = { ...structuredClone(changed), rulesetVersion: rulesetVersion(changed) };
      // The stamp follows real changes: on its own it does not make a new version.
      const dirty = !equalValues(withoutStamp(state), withoutStamp(current.record.state));
      publish({
        state,
        dirty,
        edits: current.edits + 1,
        status: !dirty && current.status === 'scheduled' ? 'saved' : current.status,
      });
      saver.schedule();
    },
    setFormDirty(key: string, dirty: boolean) {
      if (dirty) forms.add(key);
      else forms.delete(key);
      if (
        forms.size !== current.unappliedForms.length ||
        dirty !== current.unappliedForms.includes(key)
      )
        publish({ unapplied: forms.size > 0, unappliedForms: [...forms] });
    },
    receive(fresh: CalendarRecord) {
      const newest = current.remote ?? current.record;
      if (
        fresh.version < newest.version ||
        fresh.currentCatalogueRevision < newest.currentCatalogueRevision
      )
        return;
      const changed =
        fresh.version !== current.record.version ||
        fresh.currentCatalogueRevision !== current.record.currentCatalogueRevision;
      if (!changed) {
        if (!equalValues(fresh, current.record)) publish({ record: fresh });
        return;
      }
      if (fresh.version < current.record.version) return;
      // A new catalogue reaches the open editor as it is: only another person's version waits.
      if (fresh.version === current.record.version) {
        const syncedState =
          fresh.state.rulesetVersion === current.record.state.rulesetVersion
            ? current.record.state
            : { ...current.record.state, rulesetVersion: fresh.state.rulesetVersion };
        publish({ record: { ...fresh, state: syncedState }, remote: null });
      } else if (current.dirty || current.unapplied || current.status === 'saving')
        publish({ remote: fresh });
      else {
        publish({
          record: fresh,
          state: structuredClone(fresh.state),
          remote: null,
          edits: current.edits + 1,
        });
      }
    },
    async retry() {
      if (readOnly) return;
      assertEditing();
      await saver.save(true);
    },
    async flush() {
      if (!readOnly) await saver.flush();
      return current.record;
    },
    /** What a submission sends: the version just saved, after flushing what is pending. */
    async prepareSubmission() {
      await saver.flush();
      return { version: current.record.version };
    },
    reopenRemote() {
      if (!active || abandoned || !canEdit())
        throw new Error('A sessão de edição não está disponível.');
      if (current.status === 'saving') throw new Error('Aguarde a confirmação do salvamento.');
      const fresh = current.remote ?? current.record;
      forms.clear();
      saver.resume();
      publish({
        record: structuredClone(fresh),
        state: structuredClone(fresh.state),
        dirty: false,
        unapplied: false,
        unappliedForms: [],
        status: 'idle',
        error: '',
        errorCode: undefined,
        remote: null,
        formEpoch: current.formEpoch + 1,
        edits: current.edits + 1,
      });
    },
    setAccessSuspended(value: boolean) {
      if (accessSuspended === value) return;
      accessSuspended = value;
      if (value) {
        suspendedStatus = {
          status: current.status,
          error: current.error,
          errorCode: current.errorCode,
        };
        publish({
          status: 'blocked',
          error: 'Edição pausada. Aguarde a liberação do acesso para continuar.',
          errorCode: undefined,
        });
      } else {
        publish(suspendedStatus ?? { status: 'idle', error: '', errorCode: undefined });
        suspendedStatus = null;
      }
      saver.setSuspended(value);
    },
    abandon() {
      abandoned = true;
      saver.dispose();
      forms.clear();
      publish({
        state: structuredClone(current.record.state),
        dirty: false,
        unapplied: false,
        unappliedForms: [],
        status: 'idle',
        error: '',
        errorCode: undefined,
        formEpoch: current.formEpoch + 1,
        edits: current.edits + 1,
      });
    },
    dispose() {
      active = false;
      saver.dispose();
      listeners.clear();
    },
  };
}

export type EditorSession = ReturnType<typeof createEditorSession>;
