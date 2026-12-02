import { reviewStampsCurrent } from '../../src/domain/calendar/base';
import { reviewEditable } from '../../src/domain/calendar/lifecycle';
import {
  equivalentRulesets,
  reopenedCriteria,
  rulesetVersion,
} from '../../src/domain/policies/registry';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { Member } from '../access/contracts';
import type { baseRecord } from '../calendars/record';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria';
import { pendingPart } from '../../src/domain/reviews/reassessment';
import { appendAudit } from '../lib/audit';
import { fail } from '../lib/shared';

type Loaded = Pick<
  Awaited<ReturnType<typeof baseRecord>>,
  'row' | 'record' | 'base' | 'compatibility'
>;

/** A review counts only for the submission it was saved in, besides the content version. */
export function reviewForSubmission(
  review: Doc<'reviews'> | null,
  row: Pick<Doc<'calendars'>, 'currentSubmissionId'>,
) {
  return !!review && !!row.currentSubmissionId && review.submissionId === row.currentSubmissionId;
}

/**
 * Whether the saved parecer still answers the open submission, the calendar version and the base
 * content, rules aside. Otherwise a save keeps the parecer's own stamps: the work is kept, but it
 * only counts again once the reviewer confirms the reassessment.
 */
export function stampsCurrent(
  review: Doc<'reviews'>,
  { row, record, base, compatibility }: Loaded,
) {
  return (
    reviewForSubmission(review, row) &&
    reviewStampsCurrent(review, record.version, {
      revision: base.revision,
      identity: compatibility.identity,
    })
  );
}

/** What ties a parecer to the open submission, the calendar version and the base. */
export function currentStamps({ row, record, base, compatibility }: Loaded) {
  return {
    submissionId: row.currentSubmissionId,
    calendarVersion: record.version,
    catalogueRevision: base.revision,
    baseIdentity: compatibility.identity,
    documentSnapshot: compatibility.snapshot.documents,
  };
}

/**
 * The reviewer confirms that the saved parecer was reassessed after the calendar, its base or its
 * submission changed: it is stamped with the current ones, as a new revision. The rules are not
 * confirmed here, since the criteria they reopened are reassessed one by one, unless they reopened
 * none. On a new submission, the reassessment the parecer carries keeps only the criteria still to
 * assess. An incompatible base still asks for a return: the stamps never make it compatible.
 */
export async function confirmReassessment(
  ctx: MutationCtx,
  user: Member,
  loaded: Loaded,
  review: Doc<'reviews'>,
): Promise<Doc<'reviews'>> {
  const { row, record } = loaded;
  if (!reviewEditable(row.status))
    fail('O parecer só pode ser alterado enquanto o calendário está enviado ou em revisão.', 409);
  if (!row.currentSubmissionId)
    fail('O calendário foi reenviado ou recolhido. Reabra a revisão do envio atual.', 409);
  if (row.assignee && row.assignee.id !== user.id)
    fail(`${row.assignee.name} assumiu este parecer. Assuma-o para confirmar a reavaliação.`, 409);
  const currentRules = rulesetVersion(record.state);
  const fresh = equivalentRulesets(review.rulesetVersion, currentRules)
    ? null
    : reopenedCriteria(review.rulesetVersion, currentRules);
  // New rules that reopened nothing leave nothing to reassess one by one.
  const adoptsRules = fresh !== null && fresh !== 'all' && !fresh.length;
  if (stampsCurrent(review, loaded) && !adoptsRules) return review;
  const stamps = currentStamps(loaded);
  const { _id, _creationTime, reassessment, ...fields } = review;
  const kept =
    review.submissionId === stamps.submissionId
      ? reassessment
      : pendingPart(reassessment, reviewCriteriaFor(record.state.year), review.entries);
  const next = {
    ...fields,
    ...stamps,
    ...(adoptsRules ? { rulesetVersion: currentRules } : {}),
    ...(kept ? { reassessment: kept } : {}),
    revision: review.revision + 1,
    reviewer: { id: user.id, name: user.name },
    updatedAt: Date.now(),
  };
  await ctx.db.insert('reviewVersions', {
    reviewId: _id,
    ...fields,
    ...(reassessment ? { reassessment } : {}),
  });
  await ctx.db.replace(_id, next);
  await appendAudit(
    ctx,
    user,
    'CONFIRM_REVIEW_REASSESSMENT',
    { type: 'calendar', id: row._id },
    { calendarId: row._id, campusId: row.campusId, version: record.version },
  );
  return { ...next, _id, _creationTime };
}
