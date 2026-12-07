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
  return (
    <section id="review-panel" className="page" aria-busy={!result}>
      {/* One card while there is no parecer to show; opened, the parecer brings its own two. */}
      <div className={opened ? undefined : 'panel'}>
        {!result ? <LoadingIndicator label="Carregando parecer…" /> : null}
        {/* Stays in view while the long form scrolls, so an outcome is never out of sight. */}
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
        {opened ? (
          <OpenedReview
            key={opened.calendar.id}
            opened={opened}
            onMessage={report}
            onClearConfirmation={clearConfirmation}
          />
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
  const comparison = useSubmissionComparison(opened.calendar.id, opened.submission?.id);
  // The submissions get a tab only with something to compare or a history to tell.
  const rounds = !!opened.submission && roundsHaveDetails(comparison);
  const changes = defaultChanges(comparison);
  // The tab is in the address, so a reload or a shared link opens the same part of the parecer.
  const { aba } = useSearch({ strict: false });
  const tab: ReviewTab = aba === 'exportar' ? aba : aba === 'envios' && rounds ? aba : 'revisao';
  const navigate = useNavigate();
  const selectTab = (next: ReviewTab) =>
    void navigate({
      to: '.',
      search: (current) => ({ ...current, aba: next === 'revisao' ? undefined : next }),
      replace: true,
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
  const workReason = reviewWorkReason(reviewWork, 'encaminhar para publicação');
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
  // Which calendar and which submission, and what its situation allows: the top of the context.
  const header = (
    <>
      <div className="review-header">
        <div className="review-header__identity">
          <h2 id="review-heading">{reviewTitle(opened.calendar)}</h2>
          {opened.calendar.courses.trim() ? (
            <ReviewCourses key={opened.calendar.courses} courses={opened.calendar.courses} />
          ) : null}
          <p id="review-status">
            <CalendarStatusBadge status={opened.status} />
            {submission ? (
              <span>
                Envio {submission.sequence} · {updatedLabel(submission.submittedAt)} · por{' '}
                {submission.submittedBy}
                {opened.status === 'enviado'
                  ? ` · ${waitingLabel(submission.submittedAt, now)}`
                  : ''}
              </span>
            ) : null}
          </p>
        </div>
        <a
          id="review-editor"
          className="ui-button ui-button--secondary"
          href={editorUrl(opened.calendar.id, 'calendar')}
          target="_blank"
          rel="noopener"
          aria-label="Abrir calendário em outra aba"
        >
          <ExternalLink size={18} aria-hidden="true" /> Abrir calendário
        </a>
      </div>
      {opened.status === 'rascunho' ? (
        <Notice tone="info" id="review-draft-notice">
          Calendário em rascunho: o parecer só pode ser registrado depois do envio pelo campus.
        </Notice>
      ) : opened.status !== 'enviado' && opened.status !== 'em_revisao' ? (
        <Notice tone="info" id="review-locked-notice">
          Calendário {statusLabels[opened.status].toLowerCase()}: o parecer está disponível para
          consulta e exportação.
          {opened.status === 'revisado'
            ? ' Reabra a revisão para alterá-lo.'
            : opened.status === 'devolvido'
              ? ' Ele volta a ser editável quando o campus reenviar o calendário.'
              : ''}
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
      returned={returned}
      tab={tab}
      onTab={selectTab}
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
      // The decisions sit in the bar, beside the state of the save they wait for.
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
          // Concluding or returning always acts on the saved review, never on unsaved edits.
          guard={() => reviewWorkReason(reviewWork, 'mudar a situação do calendário') || undefined}
          unavailable={{ conclude: workReason || block?.message || undefined }}
          returnCriteria={criteriaToReturn(opened.criteria, opened.review, {
            submissionId: submission?.id,
            rulesetVersion: opened.rulesetVersion,
          })}
          returnNote={pendencyNote(opened.contentIssues)}
          returnCriteriaWait={
            opened.review && opened.reopenedCriteria !== null && !toConfirm
              ? 'As regras mudaram depois do parecer salvo: os critérios não atendidos só entram depois de o parecer ser salvo com os critérios reabertos avaliados.'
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
          menuActions={['withdraw']}
          primaryActions={['submit', returnOnly ? 'return' : 'conclude', 'publish']}
        />
      }
      renderSummary={(reviewedCount, confirmReassessment, notice) => (
        <ReviewSummary
          opened={opened}
          reviewedCount={reviewedCount}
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
          comparison={submission ? comparison : null}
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
