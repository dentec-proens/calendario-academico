import { useState } from 'react';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { Notice, type NoticeTone } from '../../components/ui/Notice.tsx';
import { nativeError } from '../../shared/convex/errors.ts';
import { reviews } from '../../shared/convex/reviews.ts';
import { updatedLabel } from '../../shared/dates.ts';
import { assumeReview } from './review-assignment.ts';
import type { ReviewSupport } from './review-values.ts';

/** Who holds the parecer now. It reads the live query, so a change never touches a draft. */
export default function ReviewAssignment({
  calendarId,
  assignee,
  userId,
  busyReason,
  onMessage,
}: {
  calendarId: string;
  assignee: ReviewSupport['assignee'];
  userId: Id<'users'>;
  /** Why releasing must wait, such as unsaved work that would be left without a holder. */
  busyReason: string;
  onMessage: (message: string, tone?: NoticeTone) => void;
}) {
  const [pending, setPending] = useState(false);
  async function run(operation: () => Promise<unknown>, done: string) {
    setPending(true);
    try {
      await operation();
      onMessage(done);
    } catch (cause) {
      onMessage(nativeError(cause).message, 'danger');
    } finally {
      setPending(false);
    }
  }
  const mine = assignee?.id === userId;
  const action = mine ? (
    <button
      id="release-review"
      type="button"
      className="review-summary__action"
      disabled={pending}
      onClick={() => {
        if (busyReason) onMessage(busyReason, 'warning');
        else void run(() => reviews.release(calendarId), 'Parecer liberado.');
      }}
    >
      Liberar parecer
    </button>
  ) : (
    <button
      id="assume-review"
      type="button"
      className="review-summary__action"
      disabled={pending}
      onClick={() => {
        if (assignee) void assumeReview(calendarId, assignee);
        else void run(() => reviews.assume(calendarId, null), 'Parecer assumido.');
      }}
    >
      Assumir parecer
    </button>
  );
  // Held by someone else, the parecer is read only: said once, as the warning that offers the way
  // out, rather than as one more line of context.
  if (assignee && !mine)
    return (
      <Notice tone="warning" id="review-held-notice" actions={action}>
        Parecer com <strong id="review-assignee">{assignee.name}</strong> desde{' '}
        {updatedLabel(assignee.at)}: fica em consulta até que você o assuma.
      </Notice>
    );
  return (
    <p className="review-summary__holder">
      <span>
        {assignee ? (
          <>
            Parecer com <strong id="review-assignee">você</strong> desde {updatedLabel(assignee.at)}
          </>
        ) : (
          <>
            <strong id="review-assignee">Sem responsável</strong>: quem salvar o parecer assume
          </>
        )}
      </span>
      {action}
    </p>
  );
}
