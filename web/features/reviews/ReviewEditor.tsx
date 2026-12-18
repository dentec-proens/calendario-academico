import { reviewIsCurrent } from '#src/domain/calendar/base.ts';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { calendarSchemaVersion } from '#src/domain/calendar/model.ts';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useQueries, type RequestForQueries } from 'convex/react';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { functions } from '../../shared/convex/client.ts';
import { equalValues } from '#src/shared/equal.ts';
import { autosaveDelay } from '../../autosave.ts';
import { useFormDrafts } from '../../shared/forms/drafts.tsx';
import { reviews } from '../../shared/convex/reviews.ts';
import { nativeError } from '../../shared/convex/errors.ts';
import { useDraftForm } from '../../shared/forms/useDraftForm.ts';
import { updateConclusion } from '#src/domain/reviews/conclusion.ts';
import { reviewNorm } from '#src/domain/reviews/citation.ts';
import ReviewFormView from './ReviewFormView.tsx';
import { SeiProcess } from '../lifecycle/SeiProcess.tsx';
import { downloadDocument } from './review-export.tsx';
import {
  adoptWithEdits,
  assumeSaved,
  initialDraft,
  reassessmentToConfirm,
  type ReviewSupport,
  type ReturnedRound,
  type ReviewDraft,
  type ReviewEntry,
  type ReviewDocument,
} from './review-values.ts';
import { Notice, type NoticeTone } from '../../components/ui/Notice.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { confirmAction } from '../../components/confirmation.ts';

/** What the reviewer fills in; `opened` is where it came from, never part of what was typed. */
const filled = ({ entries, conclusion }: ReviewDraft) => ({ entries, conclusion });

/**
 * The parts of the page: assessing the criteria, what changed between submissions, and the
 * document that leaves for the SEI.
 */
export type ReviewTab = 'revisao' | 'envios' | 'exportar';

/** The saved parecer as a document, or why there is none to export now. */
export interface ReviewExport {
  document: ReviewDocument | null;
  /** The document shown is not the saved parecer yet, or anymore: nothing is copied or downloaded. */
  waiting: boolean;
  /** Why nothing can be exported until the reviewer acts. */
  problem: string;
}

export type ReviewSaveState = 'saved' | 'saving' | 'scheduled' | 'failed';

/** What the lifecycle actions wait for: a save on its way, a failed one or a change elsewhere. */
export type ReviewWork = '' | 'saving' | 'failed' | 'remote';

/** Why `action` must wait for the parecer, or nothing when it need not. */
export function reviewWorkReason(work: ReviewWork, action: string) {
  return work === ''
    ? ''
    : {
        saving: `Aguarde o parecer ser salvo antes de ${action}.`,
        failed: `Tente salvar o parecer novamente antes de ${action}.`,
        remote: `O parecer mudou em outra sessão: use “Descartar e usar a versão atual”, no aviso acima, antes de ${action}.`,
      }[work];
}

/** The summary the page renders, given what the form knows. */
function Summary({
  render,
  confirmReassessment,
  notice,
}: {
  render: (confirmReassessment: (() => void) | undefined, notice: ReactNode) => ReactNode;
  confirmReassessment?: () => void;
  notice: ReactNode;
}) {
  return render(confirmReassessment, notice);
}

export default function ReviewEditor({
  opened,
  userId,
  onMessage,
  onWorkChange,
  consumeOwnTransition,
  renderSummary,
  returned,
  identity,
  calendarLink,
  actions,
  tab,
  onTab,
  criterion,
  onCriterion,
  rounds,
}: {
  opened: ReviewSupport;
  userId: string;
  /** Reports work not yet saved, which the lifecycle actions must not skip over. */
  onWorkChange?: (work: ReviewWork) => void;
  /** Reports an outcome; confirmations are the default tone. */
  onMessage: (message: string, tone?: NoticeTone) => void;
  /** Returns true once when a live update came from a lifecycle transition started in this tab. */
  consumeOwnTransition?: () => boolean;
  /**
   * What precedes the form: how to confirm the reassessment of the saved parecer, absent while
   * there is nothing to confirm or work to save, and the notice of a change from another session,
   * which belongs with the rest of the context.
   */
  renderSummary: (confirmReassessment: (() => void) | undefined, notice: ReactNode) => ReactNode;
  returned?: ReturnedRound;
  /** Which calendar and submission, and the way to the calendar itself: the bar names them. */
  identity: ReactNode;
  calendarLink: ReactNode;
  /** The decisions about the calendar, shown in the bar at the foot beside the state of the save. */
  actions?: ReactNode;
  tab: ReviewTab;
  onTab: (tab: ReviewTab) => void;
  /** The criterion the address asks to open, and how the list asks for another. */
  criterion?: string;
  onCriterion: (id: string) => void;
  /** The comparison and history of the submissions, when there is something to compare. */
  rounds?: { label: string; content: ReactNode };
}) {
  const [conclusionEditable, setConclusionEditable] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const protection = useFormDrafts()?.protection;
  const active = useRef(true);
  const conclusionRef = useRef<HTMLTextAreaElement>(null);
  const latestOpened = useRef(opened);
  useLayoutEffect(() => {
    latestOpened.current = opened;
  });
  const { form, values, submitNow, pending, error, clearDraft } = useDraftForm({
    draftKey: `review:${opened.calendar.id}`,
    defaultValues: { draft: initialDraft(opened) },
    onSubmit: async ({ draft }, { isCurrent }) => {
      const base = draft.opened;
      const { revision } =
        base.status === 'revisado'
          ? await reviews.saveConclusion(base.calendar.id, {
              revision: base.review?.revision || 0,
              conclusion: draft.conclusion,
            })
          : await reviews.save(base.calendar.id, {
              schemaVersion: calendarSchemaVersion,
              entries: draft.entries,
              conclusion: draft.conclusion,
              revision: base.review?.revision || 0,
              calendarVersion: base.calendar.version,
              catalogueRevision: base.catalogueRevision,
              baseIdentity: base.baseIdentity,
              rulesetVersion: base.rulesetVersion,
              ...(base.submission ? { submissionId: base.submission.id } : {}),
            });
      const updated = await reload(draft, revision);
      if (isCurrent()) adopt(updated, draft);
      return { updated, sent: draft };
    },
    // Left and opened again while saving: this form takes in the parecer the save created, even
    // with edits since, so it never sees its own save as a change from another session.
    onSavedElsewhere: ({ updated, sent }) => adopt(updated, sent),
    onError: (message) => onMessage(message, 'danger'),
  });
  /**
   * The parecer a save created. The live query usually shows it already, since a save returns only
   * after the queries reflect it: reading it back is then needless. The save went through, so a
   * failed read never becomes a failed save: the next save goes against the revision it returned,
   * from the live query when it shows it by then, or from what was sent.
   */
  async function reload(sent: ReviewDraft, revision: number) {
    const base = sent.opened;
    const live = () =>
      latestOpened.current.calendar.id === base.calendar.id &&
      latestOpened.current.review?.revision === revision
        ? latestOpened.current
        : null;
    const shown = live();
    if (shown) return shown;
    try {
      return await reviews.get(base.calendar.id);
    } catch (cause) {
      const shownSince = live();
      if (shownSince) return shownSince;
      const assumed = assumeSaved(base, sent, revision);
      if (assumed) return assumed;
      // A first save has no parecer to start from: one more read, or the failure is told.
      try {
        return await reviews.get(base.calendar.id);
      } catch {
        throw new Error(
          `O parecer foi salvo (rev. ${revision}), mas não pôde ser lido de volta: ${nativeError(cause).message} Recarregue a página antes de continuar.`,
        );
      }
    }
  }
  /**
   * Takes in the parecer a save created. A save keeps the round, so the filtered list holds still,
   * and keeps the reassessment. The fields stay open while saving: what was typed meanwhile goes in
   * the next save, against the revision this one created. A save never waits for a confirmation:
   * when the calendar, its base or the rules changed meanwhile, the reviewer is told, and the
   * criteria the rules reopened start over.
   */
  function adopt(updated: ReviewSupport, sent: ReviewDraft) {
    const latest = form.state.values.draft;
    const stillEditing = !equalValues(filled(latest), filled(sent));
    if (!stillEditing) {
      form.reset({ draft: initialDraft(updated, latest.round, latest.reassessment) });
      clearDraft();
    } else form.setFieldValue('draft', (current) => adoptWithEdits(current, updated));
    const before = sent.opened;
    if (
      before.calendar.version !== updated.calendar.version ||
      before.baseIdentity !== updated.baseIdentity ||
      before.rulesetVersion !== updated.rulesetVersion ||
      before.submission?.id !== updated.submission?.id
    )
      onMessage(
        'O calendário, a base institucional ou as regras mudaram enquanto o parecer era salvo. O que foi preenchido está salvo; confira os critérios e o aviso de revisão desatualizada.',
        'warning',
      );
    else if (stillEditing && before.status !== updated.status)
      onMessage(
        'A situação do calendário mudou enquanto o parecer era salvo. As alterações digitadas durante o salvamento não foram gravadas.',
        'warning',
      );
  }
  const draft = values.draft;
  const dirty = draft.dirty;
  // While under review, only who holds the parecer changes it; without a holder or with someone
  // else it is read only until assumed. Once `revisado`, criteria stay locked, while any reviewer
  // or ADMIN may still refine the conclusion text until publication (unless the parecer went stale).
  const heldBy =
    opened.assignee && opened.assignee.id !== userId ? opened.assignee.name : undefined;
  const locked = !reviewEditable(opened.status);
  const conclusionOnly = opened.status === 'revisado' && !!opened.review && !opened.stale;
  const criteriaReadOnly = locked || opened.assignee?.id !== userId;
  const conclusionReadOnly = locked ? !conclusionOnly : opened.assignee?.id !== userId;
  const readOnly = criteriaReadOnly && conclusionReadOnly;
  const busy = pending || confirming;
  const setDraft = (update: SetStateAction<ReviewDraft>) =>
    form.setFieldValue('draft', (current) =>
      typeof update === 'function' ? update(current) : update,
    );
  const statusChanged = opened.status !== draft.opened.status;
  const contentRemoteChanged =
    !reviewIsCurrent(
      {
        calendarVersion: draft.opened.calendar.version,
        baseIdentity: draft.opened.baseIdentity,
        rulesetVersion: draft.opened.rulesetVersion,
      },
      opened.calendar.version,
      { identity: opened.baseIdentity, rulesetVersion: opened.rulesetVersion },
    ) ||
    (opened.review?.revision || 0) !== (draft.opened.review?.revision || 0) ||
    // A round opened before a withdrawal or resubmission never writes to the new one.
    opened.submission?.id !== draft.opened.submission?.id;
  // A status transition in another session while edits are unsaved (e.g. `revisado` <-> `em_revisao`)
  // also invalidates the mutation the draft started against, so it waits for the reviewer instead
  // of looping on 409 or dropping unsaved criteria edits.
  const remoteChanged = contentRemoteChanged || statusChanged;
  // While its own save runs or is being taken in, the live query may already show the revision it
  // created before the draft does: that is never a change from another session.
  // Nor is the revision the reviewer's own confirmation creates.
  const remote = remoteChanged && !pending && !confirming;
  useEffect(() => {
    if (!contentRemoteChanged || dirty || pending || confirming) return;
    form.reset({ draft: initialDraft(opened, draft.round + 1) });
    if (!consumeOwnTransition?.())
      onMessage('O parecer foi atualizado com as alterações recebidas de outra sessão.');
  }, [
    contentRemoteChanged,
    dirty,
    pending,
    confirming,
    opened,
    form,
    onMessage,
    draft.round,
    consumeOwnTransition,
  ]);
  // Status transitions (such as concluding, reopening or publishing) change what may be saved
  // without changing the parecer revision; keep the draft's base aligned silently when clean.
  useEffect(() => {
    if (
      contentRemoteChanged ||
      dirty ||
      pending ||
      confirming ||
      (!statusChanged && opened.stale === draft.opened.stale)
    )
      return;
    consumeOwnTransition?.();
    form.reset({ draft: initialDraft(opened, draft.round + 1, draft.reassessment) });
  }, [
    contentRemoteChanged,
    statusChanged,
    dirty,
    pending,
    confirming,
    opened,
    draft.opened.stale,
    draft.round,
    draft.reassessment,
    form,
    consumeOwnTransition,
  ]);
  // Only what the reviewer did is saved by itself: opening a parecer never marks it changed. A
  // refusal waits for the next edit or "Tentar novamente", and a remote change for the reviewer to
  // discard the draft for the current version. A draft kept while the parecer is read only, not
  // held by the reviewer or out of review, waits for it to become editable again. An outdated
  // parecer is saved all the same: its stamps tell what it still answers. A draft kept while the
  // parecer is read only waits without asking for a retry it cannot offer.
  const saveState: ReviewSaveState = pending
    ? 'saving'
    : !dirty || readOnly
      ? 'saved'
      : error || remote
        ? 'failed'
        : 'scheduled';
  const work: ReviewWork =
    saveState === 'saving' || saveState === 'scheduled'
      ? 'saving'
      : saveState === 'failed'
        ? remote
          ? 'remote'
          : 'failed'
        : '';
  useEffect(() => {
    onWorkChange?.(work);
  }, [work, onWorkChange]);
  useEffect(() => () => onWorkChange?.(''), [onWorkChange]);
  const submitLater = useRef(submitNow);
  useLayoutEffect(() => {
    submitLater.current = submitNow;
  });
  // A save refused for now, as while an update holds the work or another instance still saves this
  // draft, is tried again after the same wait, whether refused at once or after it started.
  useEffect(() => {
    if (saveState !== 'scheduled') return;
    let cancelled = false;
    const later = () => {
      if (!cancelled) timer = setTimeout(attempt, autosaveDelay);
    };
    function attempt() {
      if (!submitLater.current(later)) later();
    }
    let timer = setTimeout(attempt, autosaveDelay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [saveState, draft]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  // The document of the saved parecer, read while its tab is open and again at each save. The
  // server refuses one that no longer answers the calendar, and useQueries hands the refusal over
  // as a value, to be told in the tab instead of offering buttons that would fail.
  const savedRevision = draft.opened.review?.revision;
  const exportRequests = useMemo(() => {
    const requests: RequestForQueries = {};
    if (tab === 'exportar' && savedRevision)
      requests.document = {
        query: functions.reviews.exportReview,
        args: { id: opened.calendar.id as Id<'calendars'>, revision: savedRevision },
      };
    return requests;
  }, [tab, savedRevision, opened.calendar.id]);
  const exported = useQueries(exportRequests).document as ReviewDocument | Error | undefined;
  // While the next revision loads, the last document stays, so the tab never blinks at each save.
  const [lastDocument, setLastDocument] = useState<ReviewDocument | null>(null);
  if (exported && !(exported instanceof Error) && exported !== lastDocument)
    setLastDocument(exported);
  const exportProblem = !savedRevision
    ? ''
    : work === 'failed' || work === 'remote'
      ? reviewWorkReason(work, 'exportar')
      : exported instanceof Error && !work && !remoteChanged
        ? nativeError(exported).message
        : '';
  const reviewExport: ReviewExport = {
    document: savedRevision && !exportProblem ? lastDocument : null,
    waiting: !!work || remoteChanged || !exported || exported instanceof Error,
    problem: exportProblem,
  };
  useEffect(() => {
    if (conclusionEditable) conclusionRef.current?.focus();
  }, [conclusionEditable]);

  function withConclusion(current: ReviewDraft, changes: Partial<ReviewDraft>) {
    const next = { ...current, ...changes, dirty: true };
    return {
      ...next,
      conclusion: updateConclusion(
        next.conclusion,
        next.opened.criteria,
        next.entries,
        reviewNorm(next.opened.calendar.year, next.opened.source.norm),
      ),
    };
  }
  function changeConclusion(conclusion: string) {
    setDraft((current) => withConclusion(current, { conclusion }));
  }
  function changeEntry<K extends 'status' | 'notes'>(id: string, field: K, value: ReviewEntry[K]) {
    setDraft((current) =>
      withConclusion(current, {
        entries: current.entries.map((entry) =>
          entry.id !== id
            ? entry
            : {
                ...entry,
                [field]: value,
                // Choosing is the assessment; writing an observation does not change it.
                reviewed: field === 'status' ? value !== 'PENDENTE' : entry.reviewed,
              },
        ),
        changed: { ...current.changed, [id]: true },
      }),
    );
  }
  /** Copies or downloads the document the tab shows, which is the saved parecer. */
  async function exportReview(action: 'copy' | 'html' | 'txt') {
    const document = reviewExport.document;
    if (!document || reviewExport.waiting) return;
    if (action !== 'copy') {
      downloadDocument(document, draft, action);
      onMessage('Download solicitado. Confira a minuta e a formatação antes de inserir no SEI.');
      return;
    }
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new window.ClipboardItem({
            'text/html': new Blob([document.body], { type: 'text/html' }),
            'text/plain': new Blob([document.text], { type: 'text/plain' }),
          }),
        ]);
      } else await navigator.clipboard.writeText(document.text);
      if (active.current)
        onMessage(
          'Parecer copiado para a área de transferência. Cole no editor do SEI e confira a tabela e o texto.',
        );
    } catch {
      if (active.current)
        onMessage(
          'O navegador não permitiu copiar automaticamente. Selecione o parecer exibido abaixo e use Ctrl+C, ou baixe o HTML.',
          'warning',
        );
    }
  }
  /**
   * "Confirmo que reavaliei": stamps the saved parecer with the calendar, base and submission this
   * page shows. Offered only with nothing left to save, so the new revision is taken in as this
   * form's own, never as a change from another session.
   */
  async function confirmReassessment() {
    const base = draft.opened;
    if (busy || work || dirty || remoteChanged || !base.review || !base.submission) return;
    const operation = protection?.begin();
    setConfirming(true);
    try {
      const { revision } = await reviews.confirmReassessment(base.calendar.id, {
        revision: base.review.revision,
        submissionId: base.submission.id,
        calendarVersion: base.calendar.version,
        baseIdentity: base.baseIdentity,
      });
      const updated = await reload(form.state.values.draft, revision);
      if (!active.current) return;
      const latest = form.state.values.draft;
      form.reset({ draft: initialDraft(updated, latest.round, latest.reassessment) });
      onMessage('Reavaliação confirmada: o parecer vale para a situação atual do calendário.');
    } catch (cause) {
      if (active.current) onMessage(nativeError(cause).message, 'danger');
    } finally {
      if (operation) protection?.finish(operation);
      if (active.current) setConfirming(false);
    }
  }
  function discardForCurrent() {
    void confirmAction({
      title: 'Descartar as alterações deste parecer?',
      description:
        'O parecer passa a mostrar a versão atual, salva depois das alterações recebidas de outra sessão.',
      consequence:
        'O que foi preenchido aqui e não foi salvo será perdido. Copie antes as observações que quiser manter.',
      intent: 'danger',
      confirmLabel: 'Descartar e usar a versão atual',
    }).then((confirmed) => {
      if (!confirmed || !active.current) return;
      form.reset({
        draft: initialDraft(latestOpened.current, form.state.values.draft.round + 1),
      });
      clearDraft();
      onMessage('O parecer mostra a versão atual.');
    });
  }
  // Said with the rest of the context, above the tabs, whichever of them is open.
  const remoteNotice =
    remote && dirty ? (
      <Notice
        tone="warning"
        announce="polite"
        id="review-remote-notice"
        actions={
          <Button
            type="button"
            id="review-discard-remote"
            variant="secondary"
            disabled={busy}
            onClick={discardForCurrent}
          >
            Descartar e usar a versão atual
          </Button>
        }
      >
        O calendário, a base institucional ou o parecer mudou em outra sessão. Suas alterações foram
        preservadas, mas não serão salvas sobre a versão atual. Copie as observações que quiser
        manter e use “Descartar e usar a versão atual”.
      </Notice>
    ) : null;
  // Derived from live `opened`, never from `draft.opened`, so status transitions in another session
  // (such as publishing while an edit is unsaved) report the current calendar state accurately.
  const lockedMessage =
    locked && !conclusionOnly
      ? opened.status === 'revisado' && opened.stale
        ? 'Parecer desatualizado: reabra a revisão.'
        : opened.status === 'vigente' || opened.status === 'arquivado'
          ? 'Parecer em consulta: o calendário já foi publicado.'
          : opened.status === 'devolvido'
            ? 'Parecer em consulta: aguardando reenvio do campus.'
            : opened.status === 'rascunho'
              ? 'Parecer em consulta: aguardando envio do campus.'
              : 'Parecer em consulta.'
      : null;
  return (
    <ReviewFormView
      summary={
        <Summary
          render={renderSummary}
          confirmReassessment={
            reassessmentToConfirm(draft.opened) && !readOnly && !work && !dirty && !remoteChanged
              ? () => {
                  void confirmReassessment();
                }
              : undefined
          }
          notice={remoteNotice}
        />
      }
      draft={draft}
      returned={returned}
      busy={busy}
      saveState={saveState}
      locked={locked}
      lockedMessage={lockedMessage}
      criteriaReadOnly={criteriaReadOnly}
      conclusionReadOnly={conclusionReadOnly}
      readOnly={readOnly}
      heldBy={heldBy}
      pending={pending ? 'save' : confirming ? 'confirm' : ''}
      tab={tab}
      onTab={onTab}
      criterion={criterion}
      onCriterion={onCriterion}
      rounds={rounds}
      identity={identity}
      calendarLink={calendarLink}
      actions={actions}
      reviewExport={reviewExport}
      conclusionRef={conclusionRef}
      retry={saveState === 'failed' && !!error && !remote ? () => submitNow() : undefined}
      conclusionEditable={conclusionEditable}
      onEditConclusion={() => setConclusionEditable(true)}
      changeConclusion={changeConclusion}
      // The calendar's process, live: changing it touches neither the parecer nor its draft.
      sei={
        <SeiProcess
          calendarId={opened.calendar.id}
          status={opened.status}
          seiProcess={opened.calendar.seiProcess}
        />
      }
      changeEntry={changeEntry}
      exportReview={exportReview}
    />
  );
}
