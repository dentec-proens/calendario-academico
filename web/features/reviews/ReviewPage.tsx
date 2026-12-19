import { LoadingIndicator } from '../../components/ui/LoadingIndicator.tsx';
import { ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueries, type RequestForQueries } from 'convex/react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useFeatureRoute } from '../../app/navigation.ts';
import { functions } from '../../shared/convex/client.ts';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { updatedLabel, waitingLabel } from '../../shared/dates.ts';
import { useNow } from '../../shared/useNow.ts';
import ReviewEditor, {
  reviewWorkReason,
  type ReviewTab,
  type ReviewWork,
} from './ReviewEditor.tsx';
import {
  reassessmentStatement,
  reassessmentToConfirm,
  reviewTitle,
  type ReviewSupport,
} from './review-values.ts';
import { useFormDrafts } from '../../shared/forms/drafts.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { Notice, type NoticeTone } from '../../components/ui/Notice.tsx';
import { useAppSession } from '../../app/session.tsx';
import LifecycleActions, { CalendarStatusBadge } from '../lifecycle/LifecycleActions.tsx';
import SubmissionComparison, {
  defaultChanges,
  useSubmissionComparison,
} from '../lifecycle/SubmissionComparison.tsx';
import { statusLabels } from '#src/domain/calendar/lifecycle.ts';
import { conclusionBlock, onlyReturnRemains } from '#src/domain/reviews/conclusion-block.ts';
import { pendencyNote } from '#src/domain/reviews/pendency-note.ts';
import { criteriaToReturn } from '#src/domain/reviews/returned-criteria.ts';
import { editorUrl } from '#src/app/routes.ts';
import ReviewAssignment from './ReviewAssignment.tsx';
import ReviewSummary, { roundsHaveDetails } from './ReviewSummary.tsx';
import './reviews.css';
import { AppBar } from '../../app/AppBar.tsx';
import { ReviewNoteSlotProvider } from './ReviewNoteSlot.tsx';
import { createPortal } from 'react-dom';

export default function ReviewPage() {
  const calendarId = useFeatureRoute().calendarId || '';
  const [message, setMessage] = useState<{ text: string; tone: NoticeTone }>({
    text: '',
    tone: 'success',
  });
  const report = useCallback(
    (text: string, tone: NoticeTone = 'success') => setMessage({ text, tone }),
    [],
  );
  const clearConfirmation = useCallback(
    () =>
      setMessage((current) => (current.tone === 'success' ? { ...current, text: '' } : current)),
    [],
  );
  const drafts = useFormDrafts();
  // useQueries reports a removed calendar as a value instead of throwing to the error boundary.
  const requests = useMemo<RequestForQueries>(
    () => ({
      review: { query: functions.reviews.review, args: { id: calendarId as Id<'calendars'> } },
    }),
    [calendarId],
  );
  const result = useQueries(requests).review as ReviewSupport | Error | undefined;
  const opened = result instanceof Error ? undefined : result;
  useEffect(() => {
    if (result instanceof Error && /removido|não encontrado|disponível/i.test(result.message))
      drafts?.clear(`review:${calendarId}`);
  }, [calendarId, result, drafts]);
  // Stays in view while the long form scrolls, so an outcome is never out of sight: at the top of
  // the page, or in the place the bench offers beside the criteria.
  const [noteSlot, setNoteSlot] = useState<HTMLElement | null>(null);
  const note = (
    <div id="review-message" role="status" aria-live="polite">
      {result instanceof Error ? (
        <Notice tone="danger">
          {/removido|disponível/i.test(result.message)
            ? 'O calendário deixou de estar disponível para revisão. Volte à lista para escolher outro calendário.'
            : result.message}
        </Notice>
      ) : message.text ? (
        <Notice
          tone={message.tone}
          elevated
          onDismiss={() => setMessage({ text: '', tone: 'success' })}
        >
          {message.text}
        </Notice>
      ) : null}
    </div>
  );
  return (
    <section id="review-panel" className="page" aria-busy={!result}>
      {/* One card while there is no parecer to show; opened, the parecer brings its own two. */}
      <div className={opened ? undefined : 'panel'}>
        {/* Until the parecer names its calendar, the bar says which page this is. */}
        {opened ? null : (
          <AppBar>
            <div className="bar-identity" aria-hidden="true">
              <span className="bar-identity__name">Parecer do calendário</span>
            </div>
          </AppBar>
        )}
        {!result ? <LoadingIndicator label="Carregando parecer…" /> : null}
        {noteSlot ? createPortal(note, noteSlot) : note}
        {opened ? (
          <ReviewNoteSlotProvider value={setNoteSlot}>
            <OpenedReview
              key={opened.calendar.id}
              opened={opened}
              onMessage={report}
              onClearConfirmation={clearConfirmation}
            />
          </ReviewNoteSlotProvider>
        ) : null}
      </div>
    </section>
  );
}

function OpenedReview({
  opened,
  onMessage,
  onClearConfirmation,
}: {
  opened: ReviewSupport;
  onMessage: (text: string, tone?: NoticeTone) => void;
  onClearConfirmation: () => void;
}) {
  const { info } = useAppSession();
  const now = useNow();
  const [reviewWork, setReviewWork] = useState<ReviewWork>('');
  // Transitions initiated here (such as concluding with `reassessed: true` or unpublishing) can
  // bump `review.revision` or unfreeze the base on the same round; consume the flag once when the
  // editor syncs so it never overwrites the outcome message with a false "other session" notice.
  const ownTransition = useRef(false);
  const consumeOwnTransition = useCallback(() => {
    if (!ownTransition.current) return false;
    ownTransition.current = false;
    return true;
  }, []);
  const comparison = useSubmissionComparison(opened.calendar.id, opened.submission?.id);
  // The submissions get a tab only with something to compare or a history to tell.
  const rounds = !!opened.submission && roundsHaveDetails(comparison);
  const changes = defaultChanges(comparison);
  // The tab is in the address, so a reload or a shared link opens the same part of the parecer.
  const { aba, criterio } = useSearch({ strict: false });
  const tab: ReviewTab = aba === 'exportar' ? aba : aba === 'envios' && rounds ? aba : 'revisao';
  const navigate = useNavigate();
  const selectTab = (next: ReviewTab) =>
    void navigate({
      to: '.',
      search: (current) => ({ ...current, aba: next === 'revisao' ? undefined : next }),
      replace: true,
    });
  // So is the criterion open in the list. Opening one is no new place: the page stays where it is.
  const selectCriterion = (id: string) =>
    void navigate({
      to: '.',
      search: (current) => ({ ...current, criterio: id }),
      replace: true,
      resetScroll: false,
    });
  // A confirmation is about what the reviewer did before: a new edit retires it, rather than leave
  // it over the form while it scrolls.
  useEffect(() => {
    if (reviewWork) onClearConfirmation();
  }, [reviewWork, onClearConfirmation]);
  const { submission } = opened;
  // Only a confirmation keeps the saved parecer outdated, and this reviewer may give it, as its
  // holder: concluding or returning asks for it, and the decision records it.
  const mine = opened.assignee?.id === info.user.id;
  const toConfirm = reassessmentToConfirm(opened) && mine;
  // What the return this submission answers carried: the criteria the reviewer looks at first. A
  // draft restored from a return still answers it, so the link counts, not where it was sent from.
  const previous = comparison.page.find((item) => item.id === submission?.previousSubmissionId);
  const answered = previous?.decisions.at(-1)?.action === 'returned' ? previous : undefined;
  const returned = useMemo(() => {
    const criteria =
      answered?.decisions.findLast((decision) => decision.action === 'returned')
        ?.returnedCriteria ?? [];
    const current = new Set(opened.criteria.map((criterion) => criterion.id));
    return answered && criteria.some((criterion) => current.has(criterion.criterionId))
      ? {
          submissionId: answered.id,
          sequence: answered.sequence,
          criteria: criteria.filter((criterion) => current.has(criterion.criterionId)),
        }
      : undefined;
  }, [answered, opened.criteria]);
  const workReason = reviewWorkReason(reviewWork, 'concluir a revisão');
  const block = conclusionBlock({
    contentIssues: opened.contentIssues,
    reviewCurrent: !!opened.review && (!opened.stale || toConfirm),
    reassessmentToConfirm: reassessmentToConfirm(opened),
    holder: mine,
    criteria: opened.criteria,
    entries: opened.review?.entries ?? [],
  });
  // Both buttons stay where they are; only the emphasis moves to returning, and only once the
  // saved parecer leaves it as the one decision, never while it is still being filled in.
  const returnOnly = !workReason && !!block && onlyReturnRemains(block.kind);
  // Which calendar and which submission: what the bar at the top says of the parecer.
  const identity = (
    <div className="bar-identity">
      <h2 id="review-heading" className="bar-identity__name" title={reviewTitle(opened.calendar)}>
        {reviewTitle(opened.calendar)}
      </h2>
      <p id="review-status" className="bar-identity__status">
        <CalendarStatusBadge status={opened.status} />
        {submission ? (
          <span className="bar-identity__detail">
            Envio {submission.sequence} · {updatedLabel(submission.submittedAt)} · por{' '}
            {submission.submittedBy}
            {opened.status === 'enviado' ? ` · ${waitingLabel(submission.submittedAt, now)}` : ''}
          </span>
        ) : null}
      </p>
    </div>
  );
  const calendarLink = (
    <a
      id="review-editor"
      className="ui-button ui-button--secondary"
      href={editorUrl(opened.calendar.id, 'calendar')}
      target="_blank"
      rel="noopener"
      aria-label="Abrir calendário em outra aba"
      title="Abrir calendário em outra aba"
    >
      <span className="review-editor__label">Calendário</span>{' '}
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
  // What its situation allows, and the courses it covers: context below the bar.
  const header = (
    <>
      {opened.calendar.courses.trim() ? (
        <ReviewCourses key={opened.calendar.courses} courses={opened.calendar.courses} />
      ) : null}
      {/* All of them, where there is room to read: the bar only counts them. */}
      {block?.kind === 'content' ? (
        <Notice
          tone="warning"
          id="review-content-issues"
          title={
            opened.contentIssues.length === 1
              ? 'Pendência que só o campus corrige'
              : `${opened.contentIssues.length} pendências que só o campus corrige`
          }
        >
          <ul>
            {opened.contentIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {opened.status === 'rascunho' ? (
        <Notice tone="info" id="review-draft-notice">
          Calendário em rascunho: o parecer só pode ser registrado depois do envio pelo campus.
        </Notice>
      ) : opened.status !== 'enviado' && opened.status !== 'em_revisao' ? (
        <Notice
          tone="info"
          id="review-locked-notice"
          actions={
            tab !== 'exportar' &&
            opened.review &&
            !opened.stale &&
            (opened.status === 'revisado' ||
              opened.status === 'vigente' ||
              opened.status === 'arquivado') ? (
              <Button
                type="button"
                id="review-go-export"
                variant="secondary"
                onClick={() => selectTab('exportar')}
              >
                Ver parecer para o SEI
              </Button>
            ) : undefined
          }
        >
          {opened.status === 'revisado'
            ? opened.stale
              ? 'Calendário revisado: o parecer está desatualizado. Reabra a revisão para reavaliar os critérios antes de exportar ou publicar.'
              : 'Calendário revisado: os critérios estão fechados (reabra a revisão para alterá-los). Você ainda pode ajustar a conclusão, informar o processo SEI e exportar o parecer antes da publicação.'
            : `Calendário ${statusLabels[opened.status].toLowerCase()}: o parecer está disponível para consulta e exportação.${
                opened.status === 'devolvido'
                  ? ' Ele volta a ser editável quando o campus reenviar o calendário.'
                  : ''
              }`}
        </Notice>
      ) : null}
    </>
  );
  return (
    <ReviewEditor
      key={`${opened.calendar.id}:${opened.submission?.id ?? ''}`}
      opened={opened}
      userId={info.user.id}
      onMessage={onMessage}
      onWorkChange={setReviewWork}
      consumeOwnTransition={consumeOwnTransition}
      returned={returned}
      tab={tab}
      onTab={selectTab}
      criterion={criterio}
      onCriterion={selectCriterion}
      identity={identity}
      calendarLink={calendarLink}
      rounds={
        rounds
          ? {
              // What changed since the default base is the one figure worth a glance.
              label: changes ? `Envios · ${changes}` : 'Envios',
              content: (
                <SubmissionComparison
                  calendarId={opened.calendar.id}
                  status={opened.status}
                  comparison={comparison}
                />
              ),
            }
          : undefined
      }
      // The decisions sit in the bar at the foot, beside the state of the save they wait for.
      actions={
        <LifecycleActions
          className="review-lifecycle"
          formsIn="dialog"
          calendar={{
            id: opened.calendar.id,
            name: opened.calendar.name,
            status: opened.status,
            statusRevision: opened.statusRevision,
          }}
          role={info.user.role}
          notify={(text, error) => onMessage(text, error ? 'danger' : 'success')}
          onTransition={(phase) => {
            ownTransition.current = phase === 'start';
          }}
          onCompleted={(action) => {
            if (action !== 'conclude') return;
            selectTab('exportar');
            onMessage(
              'Revisão concluída. Ajuste a conclusão e o processo SEI abaixo, se necessário, e copie ou baixe o parecer para inserir no SEI.',
            );
            window.scrollTo?.({ top: 0 });
          }}
          // Concluding or returning always acts on the saved review, never on unsaved edits.
          guard={() => reviewWorkReason(reviewWork, 'mudar a situação do calendário') || undefined}
          unavailable={{ conclude: workReason || block?.brief || undefined }}
          returnCriteria={criteriaToReturn(opened.criteria, opened.review, {
            submissionId: submission?.id,
            rulesetVersion: opened.rulesetVersion,
          })}
          returnNote={pendencyNote(opened.contentIssues)}
          returnCriteriaWait={
            opened.review && opened.reopenedCriteria !== null && !toConfirm
              ? 'As regras mudaram depois do parecer salvo: os apontamentos do parecer só entram depois de o parecer ser salvo com os critérios reabertos avaliados.'
              : undefined
          }
          reassessment={
            toConfirm && opened.review
              ? {
                  statement: reassessmentStatement,
                  reviewRevision: opened.review.revision,
                  // As the server, which stamps the parecer before reading them.
                  returnCriteria: criteriaToReturn(
                    opened.criteria,
                    {
                      ...opened.review,
                      submissionId: submission?.id,
                      rulesetVersion: opened.rulesetVersion,
                    },
                    { submissionId: submission?.id, rulesetVersion: opened.rulesetVersion },
                  ),
                }
              : undefined
          }
          actors={['reviewer', 'admin']}
          primaryActions={[returnOnly ? 'return' : 'conclude', 'publish']}
        />
      }
      renderSummary={(confirmReassessment, notice) => (
        <ReviewSummary
          opened={opened}
          header={
            <>
              {header}
              {notice}
            </>
          }
          assignment={
            <ReviewAssignment
              calendarId={opened.calendar.id}
              assignee={opened.assignee}
              userId={info.user.id}
              busyReason={reviewWorkReason(reviewWork, 'liberar o parecer')}
              onMessage={onMessage}
            />
          }
          onConfirmReassessment={confirmReassessment}
        />
      )}
    />
  );
}

/** Courses covered by the calendar, clamped to two lines when a long list would push the form down. */
function ReviewCourses({ courses }: { courses: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [courses, expanded]);

  return (
    <div className="review-courses-block">
      <p
        ref={ref}
        id="review-courses"
        className="review-courses"
        data-clamped={expanded ? undefined : 'true'}
      >
        {courses}
      </p>
      {overflows || expanded ? (
        <button
          type="button"
          className="review-courses__toggle"
          aria-expanded={expanded}
          aria-controls="review-courses"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? 'Recolher' : 'Ver todos os cursos'}
        </button>
      ) : null}
    </div>
  );
}
