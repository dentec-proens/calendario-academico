import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import {
  comparisonHeadline,
  type SubmissionComparisonState,
} from '../lifecycle/SubmissionComparison.tsx';
import { reviewTitle, staleReason, type ReviewSupport } from './review-values.ts';

/**
 * Which calendar, how far the assessment has gone and which submission, kept at the top once the
 * summary scrolls away along the criteria. It repeats what the page already says, so it stays out
 * of the accessibility tree.
 */
function ReviewBand({
  watched,
  title,
  reviewedCount,
  total,
  round,
}: {
  watched: RefObject<HTMLElement | null>;
  title: string;
  reviewedCount: number;
  total: number;
  round: string;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const summary = watched.current;
    if (!summary || typeof IntersectionObserver === 'undefined') return;
    // Only once the summary has gone above the top, not while the page has yet to reach it.
    const observer = new IntersectionObserver(([entry]) =>
      setShown(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0),
    );
    observer.observe(summary);
    return () => observer.disconnect();
  }, [watched]);
  return (
    <div
      id="review-band"
      className="review-band"
      data-shown={shown || undefined}
      aria-hidden="true"
    >
      <div className="review-band__bar">
        <strong className="review-band__title" title={title}>
          {title}
        </strong>
        <span className="review-band__progress">
          <span className="review-band__meter">
            <span style={{ inlineSize: `${total ? (reviewedCount / total) * 100 : 0}%` }} />
          </span>
          <span className="review-band__count">
            <strong>{reviewedCount}</strong> de {total}{' '}
            <span className="review-band__noun">critérios</span> avaliados
          </span>
        </span>
        {round ? <span className="review-band__round">{round}</span> : null}
      </div>
    </div>
  );
}

/**
 * What the reviewer needs before the criteria: who holds the parecer and, on a resubmission, what
 * this round answers. The criteria index below is the only score; a problem gets a notice and a
 * clean state stays quiet.
 */
export default function ReviewSummary({
  opened,
  reviewedCount,
  assignment,
  comparison,
  returned,
  comparisonOpen,
  onToggleComparison,
  onConfirmReassessment,
  children,
}: {
  opened: ReviewSupport;
  /** Counted from the form, so it follows what the reviewer confirms before saving. */
  reviewedCount: number;
  assignment: ReactNode;
  comparison: SubmissionComparisonState | null;
  /** The return this submission answers: its submission and how many unmet criteria it carried. */
  returned?: { submissionId: string; count: number };
  comparisonOpen: boolean;
  onToggleComparison: () => void;
  /**
   * "Confirmo que reavaliei", when only a confirmation keeps the saved parecer outdated and the
   * reviewer may give it now.
   */
  onConfirmReassessment?: () => void;
  /** The comparison panel, right below the line that opens it. */
  children?: ReactNode;
}) {
  const total = opened.criteria.length;
  const conflicts = opened.conflicts.length;
  const editable = reviewEditable(opened.status);
  const headline = comparison ? comparisonHeadline(comparison) : null;
  const summaryRef = useRef<HTMLDivElement>(null);
  // Which submission comes from the record, so it never blinks while a comparison loads; what
  // changed since the base joins it once known.
  const sequence = opened.submission?.sequence;
  const compared = !!comparison?.base && comparison.base !== comparison.target;
  const changes = headline && compared && comparison.diff ? headline.value : '';
  const round = sequence
    ? [sequence === 1 ? 'Primeiro envio' : `Envio ${sequence}`, changes].filter(Boolean).join(' · ')
    : '';
  // The line shows once there is something behind its button: a comparison, or a history with
  // more than the submission the header already tells.
  const roundShown =
    !!comparison?.listing &&
    (compared ||
      comparison.hasDefaultBase ||
      comparison.page.length > 1 ||
      comparison.page.some((submission) => submission.decisions.length > 0) ||
      comparisonOpen);
  return (
    <>
      <ReviewBand
        watched={summaryRef}
        title={reviewTitle(opened.calendar)}
        reviewedCount={reviewedCount}
        total={total}
        round={round}
      />
      <div id="review-summary" className="review-summary" ref={summaryRef}>
        {editable ? assignment : null}
        {roundShown && headline ? (
          <p id="review-round" className="review-summary__round">
            <span>
              <strong id="review-comparison-headline">{headline.value}</strong>
              {headline.detail ? ` ${headline.detail}` : ''}
              {/* Only of the base it belongs to: another pair chosen says nothing of that return. */}
              {returned && comparison.base === returned.submissionId
                ? `, devolvido com ${returned.count} ${returned.count === 1 ? 'critério não atendido' : 'critérios não atendidos'}`
                : ''}
            </span>
            <button
              id="toggle-comparison"
              type="button"
              className="review-summary__action"
              aria-expanded={comparisonOpen}
              aria-controls="review-comparison-panel"
              onClick={onToggleComparison}
            >
              {comparisonOpen
                ? 'Ocultar detalhes'
                : comparison.base
                  ? 'Ver alterações'
                  : 'Ver histórico'}
            </button>
          </p>
        ) : null}
      </div>
      {children}
      {opened.stale ? (
        <Notice
          tone="warning"
          id="review-stale-notice"
          actions={
            onConfirmReassessment ? (
              <Button
                type="button"
                id="review-confirm-reassessment"
                variant="secondary"
                onClick={onConfirmReassessment}
              >
                Confirmo que reavaliei
              </Button>
            ) : undefined
          }
        >
          {staleReason(opened)}
        </Notice>
      ) : null}
      {conflicts ? (
        <Notice tone="warning" id="review-conflicts-notice">
          Conflitos de inclusão/exclusão em{' '}
          {opened.conflicts.map((conflict) => conflict.date).join(', ')}. Confira no editor.
        </Notice>
      ) : opened.countError ? (
        <Notice tone="warning" id="review-conflicts-notice">
          {opened.countError}
        </Notice>
      ) : null}
    </>
  );
}
