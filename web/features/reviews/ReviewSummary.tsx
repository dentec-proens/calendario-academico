import { CheckCircle2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { updatedLabel } from '../../shared/dates.ts';
import {
  comparisonHeadline,
  type SubmissionComparisonState,
} from '../lifecycle/SubmissionComparison.tsx';
import { reviewTitle, staleReason, type ReviewSupport } from './review-values.ts';

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="review-summary__item">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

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

/** The state of the parecer at a glance. A problem also gets a notice; a clean state stays quiet. */
export default function ReviewSummary({
  opened,
  userId,
  reviewedCount,
  assignment,
  comparison,
  comparisonOpen,
  onToggleComparison,
  onConfirmReassessment,
}: {
  opened: ReviewSupport;
  userId: string;
  /** Counted from the form, so it follows what the reviewer confirms before saving. */
  reviewedCount: number;
  assignment: ReactNode;
  comparison: SubmissionComparisonState | null;
  comparisonOpen: boolean;
  onToggleComparison: () => void;
  /**
   * "Confirmo que reavaliei", when only a confirmation keeps the saved parecer outdated and the
   * reviewer may give it now.
   */
  onConfirmReassessment?: () => void;
}) {
  const total = opened.criteria.length;
  const conflicts = opened.conflicts.length;
  const editable = reviewEditable(opened.status);
  const heldBy =
    editable && opened.assignee && opened.assignee.id !== userId ? opened.assignee.name : null;
  const headline = comparison ? comparisonHeadline(comparison) : null;
  const summaryRef = useRef<HTMLDListElement>(null);
  // Which submission comes from the record, so it never blinks while a comparison loads; what
  // changed since the base joins it once known.
  const sequence = opened.submission?.sequence;
  const changes =
    headline && comparison?.base && comparison.base !== comparison.target && comparison.diff
      ? headline.value
      : '';
  const round = sequence
    ? [sequence === 1 ? 'Primeiro envio' : `Envio ${sequence}`, changes].filter(Boolean).join(' · ')
    : '';
  return (
    <>
      <ReviewBand
        watched={summaryRef}
        title={reviewTitle(opened.calendar)}
        reviewedCount={reviewedCount}
        total={total}
        round={round}
      />
      <dl id="review-summary" className="review-summary" ref={summaryRef}>
        {editable ? <SummaryItem label="Responsável">{assignment}</SummaryItem> : null}
        <SummaryItem label="Critérios avaliados">
          <span id="review-progress" className="review-summary__value">
            {reviewedCount} de {total}
          </span>
          <progress value={reviewedCount} max={total} aria-label="Critérios avaliados" />
        </SummaryItem>
        <SummaryItem label="Inclusão/exclusão">
          <span
            id="review-conflicts"
            className="review-summary__value"
            data-tone={conflicts || opened.countError ? 'warning' : 'success'}
          >
            {conflicts ? (
              `${conflicts} ${conflicts === 1 ? 'conflito' : 'conflitos'}`
            ) : opened.countError ? (
              'A conferir'
            ) : (
              <>
                <CheckCircle2 size={16} aria-hidden="true" /> Sem conflitos
              </>
            )}
          </span>
        </SummaryItem>
        {headline ? (
          <SummaryItem label="Comparação">
            <span id="review-comparison-headline" className="review-summary__value">
              {headline.value}
            </span>
            {headline.detail ? <small>{headline.detail}</small> : null}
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
                : comparison?.base
                  ? 'Ver alterações'
                  : 'Ver histórico'}
            </button>
          </SummaryItem>
        ) : null}
        {opened.review ? (
          <SummaryItem label="Último registro">
            <span id="review-author" className="review-summary__value">
              Revisão {opened.review.revision}
            </span>
            <small>
              {opened.review.reviewer.name} · {updatedLabel(opened.review.updatedAt)}
            </small>
          </SummaryItem>
        ) : null}
      </dl>
      {heldBy ? (
        <Notice tone="warning" id="review-held-notice">
          Parecer com {heldBy}: fica em consulta até que você o assuma.
        </Notice>
      ) : null}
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
