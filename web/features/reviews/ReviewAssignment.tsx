import { useState } from 'react';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { Button } from '../../components/ui/Button.tsx';
import { Notice, type NoticeTone } from '../../components/ui/Notice.tsx';
import { PersonTag } from '../../components/ui/PersonTag.tsx';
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
  ) : assignee ? (
    <button
      id="assume-review"
      type="button"
      className="review-summary__action"
      disabled={pending}
      onClick={() => void assumeReview(calendarId, assignee)}
    >
      Assumir parecer
    </button>
  ) : (
    // Without a holder, assuming is the way in: the one action in evidence at the top.
    <Button
      type="button"
      id="assume-review"
      disabled={pending}
      onClick={() => void run(() => reviews.assume(calendarId, null), 'Parecer assumido.')}
    >
      Assumir parecer
    </Button>
  );
  // Held by someone else, the parecer is read only: said once, as the warning that offers the way
  // out, rather than as one more line of context.
  if (assignee && !mine)
    return (
      <Notice tone="warning" id="review-held-notice" actions={action}>
        Parecer com{' '}
        <PersonTag
          inline
          name={assignee.name}
          personId={assignee.id}
          emphasis="strong"
          nameProps={{ id: 'review-assignee' }}
        />{' '}
        desde {updatedLabel(assignee.at)}: fica em consulta até que você o assuma.
      </Notice>
    );
  // Nobody's yet, the parecer is read only as well: the same kind of notice, without the warning.
  if (!assignee)
    return (
      <Notice
        tone="info"
        id="review-unassigned-notice"
        title="Sem responsável"
        titleProps={{ id: 'review-assignee' }}
        actions={action}
      >
        Assuma o parecer para avaliá-lo.
      </Notice>
    );
  return (
    <p className="review-summary__holder">
      <span>
        Parecer com{' '}
        <PersonTag
          inline
          name={assignee.name}
          personId={assignee.id}
          isSelf
          label="você"
          emphasis="strong"
          nameProps={{ id: 'review-assignee' }}
        />{' '}
        desde {updatedLabel(assignee.at)}
      </span>
      {action}
    </p>
  );
}
