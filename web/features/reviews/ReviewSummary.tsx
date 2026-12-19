import type { ReactNode } from 'react';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import type { SubmissionComparisonState } from '../lifecycle/SubmissionComparison.tsx';
import { staleReason, type ReviewSupport } from './review-values.ts';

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
 * The context of the parecer, below the bar that names it: who holds it and what concerns it as a
 * whole, whichever tab is open. The criteria index is the only score; a problem gets a notice and
 * a clean state stays quiet.
 */
export default function ReviewSummary({
  opened,
  header,
  assignment,
  onConfirmReassessment,
}: {
  opened: ReviewSupport;
  /** The courses of the calendar and the notices that come before who holds the parecer. */
  header: ReactNode;
  assignment: ReactNode;
  /**
   * "Confirmo que reavaliei", when only a confirmation keeps the saved parecer outdated and the
   * reviewer may give it now.
   */
  onConfirmReassessment?: () => void;
}) {
  const conflicts = opened.conflicts.length;
  const editable = reviewEditable(opened.status);
  return (
    <div className="review-context">
      <div id="review-summary" className="review-summary">
        {editable ? assignment : null}
      </div>
      {header}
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
  );
}
