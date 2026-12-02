import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import {
  defaultChanges,
  type SubmissionComparisonState,
} from '../lifecycle/SubmissionComparison.tsx';
import { reviewTitle, staleReason, type ReviewSupport } from './review-values.ts';

/**
 * Which calendar, how far the assessment has gone and which submission, kept at the top once the
 * card of context scrolls away along the criteria. It repeats what the page already says, so it
 * stays out of the accessibility tree.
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
    const context = watched.current;
    if (!context || typeof IntersectionObserver === 'undefined') return;
    // Only once the context has gone above the top, not while the page has yet to reach it.
    const observer = new IntersectionObserver(([entry]) =>
      setShown(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0),
    );
    observer.observe(context);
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
 * Whether the submissions have more to show than the header already tells: a comparison, or a
 * history with another submission or a decision. Only then do they get a tab.
 */
export function roundsHaveDetails(comparison: SubmissionComparisonState) {
  return (
    !!comparison.listing &&
    (!!comparison.base ||
      !!comparison.defaultBase ||
      comparison.page.length > 1 ||
      comparison.page.some((submission) => submission.decisions.length > 0))
  );
}

/**
 * The card of context, apart from the card of work below it: which calendar, who holds the parecer
 * and what concerns the parecer as a whole, whichever tab is open. The criteria index is the only
 * score; a problem gets a notice and a clean state stays quiet. The band goes before the card, not
 * inside it, to stick along the whole page.
 */
export default function ReviewSummary({
  opened,
  reviewedCount,
  header,
  assignment,
  comparison,
  onConfirmReassessment,
}: {
  opened: ReviewSupport;
  /** Counted from the form, so it follows what the reviewer confirms before saving. */
  reviewedCount: number;
  /** Which calendar and submission, and the notices that come before who holds the parecer. */
  header: ReactNode;
  assignment: ReactNode;
  comparison: SubmissionComparisonState | null;
  /**
   * "Confirmo que reavaliei", when only a confirmation keeps the saved parecer outdated and the
   * reviewer may give it now.
   */
  onConfirmReassessment?: () => void;
}) {
  const total = opened.criteria.length;
  const conflicts = opened.conflicts.length;
  const editable = reviewEditable(opened.status);
  const contextRef = useRef<HTMLDivElement>(null);
  // Which submission comes from the record, so it never blinks while a comparison loads; what
  // changed since the default base joins it once known.
  const sequence = opened.submission?.sequence;
  const changes = comparison ? defaultChanges(comparison) : '';
  const round = sequence
    ? [sequence === 1 ? 'Primeiro envio' : `Envio ${sequence}`, changes].filter(Boolean).join(' · ')
    : '';
  return (
    <>
      <ReviewBand
        watched={contextRef}
        title={reviewTitle(opened.calendar)}
        reviewedCount={reviewedCount}
        total={total}
        round={round}
      />
      <div className="panel review-context" ref={contextRef}>
        {header}
        <div id="review-summary" className="review-summary">
          {editable ? assignment : null}
        </div>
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
            {opened.baseChanges.length ? (
              <>
                <p>{staleReason(opened)}</p>
                <p>
                  A base institucional mudou desde o envio, e o calendário já segue a base vigente:
                </p>
                <ul id="review-base-changes">
                  {opened.baseChanges.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            ) : (
              staleReason(opened)
            )}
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
      </div>
    </>
  );
}
