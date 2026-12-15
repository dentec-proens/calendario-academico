import type { Doc, Id } from '../_generated/dataModel';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria';
import { reviewEditable } from '../../src/domain/calendar/lifecycle';
import { assessed, carryOver } from '../../src/domain/reviews/carry-over';
import { pendingReassessment } from '../../src/domain/reviews/reassessment';
import {
  equivalentRulesets,
  reopenedCriteria,
  rulesetVersionOfKinds,
} from '../../src/domain/policies/registry';
import type { Member } from '../access/contracts';
import type { Context } from '../lib/shared';
import { fail, iso } from '../lib/shared';

export function reviewDto(row: Doc<'reviews'>) {
  // `processNumber` stays only until the contraction of `clearReviewProcess`.
  const { _id, _creationTime, processNumber: _processNumber, ...fields } = row;
  return {
    ...fields,
    updatedAt: iso(row.updatedAt),
    officialApproval: false as const,
  };
}

export async function reviewRow(ctx: Context, id: Id<'calendars'>) {
  return ctx.db
    .query('reviews')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
    .unique();
}

/** Who holds or held the parecer, exposed across every stage so returned and closed rows keep their reviewer. */
export function reviewAssignee(row: Doc<'calendars'>) {
  return row.assignee
    ? { id: row.assignee.id, name: row.assignee.name, at: iso(row.assignee.at) }
    : null;
}

/** Returns the user as an assignee when they are still an active reviewer or administrator. */
export async function activeReviewer(
  ctx: Context,
  candidate: { id: Id<'users'>; name: string },
): Promise<{ id: Id<'users'>; name: string } | null> {
  const person = await ctx.db.get(candidate.id);
  if (!person || !person.active || person.removedAt) return null;
  if (person.role !== 'PARECERISTA' && person.role !== 'ADMIN') return null;
  return { id: person._id, name: person.name };
}

/**
 * Only who holds the parecer changes it. One without a holder is first assumed, as one held by
 * someone else is: nothing written makes a person its holder but assuming it.
 */
export function assertHolder(row: Doc<'calendars'>, user: Member, purpose: string) {
  if (!row.assignee) fail(`Este parecer está sem responsável. Assuma-o para ${purpose}.`, 409);
  if (row.assignee.id !== user.id)
    fail(`${row.assignee.name} assumiu este parecer. Assuma-o para ${purpose}.`, 409);
}

/**
 * What the review list shows without rebuilding the analysis: progress, calendar drift and the
 * criteria still to reassess, those the rules reopened since the parecer was saved and those of
 * the reassessment it carries not assessed yet. The current rules come from the offer kinds the row
 * mirrors, so the list never reads the calendar content. A parecer that can no longer change
 * reopens nothing: as on its page, it counts what was saved.
 */
export function reviewProgress(row: Doc<'reviews'>, calendar: Doc<'calendars'>) {
  const criteria = reviewCriteriaFor(calendar.year);
  const currentRules = rulesetVersionOfKinds(calendar.year, calendar.offerKinds);
  const editable = reviewEditable(calendar.status);
  const reopened =
    !editable || equivalentRulesets(row.rulesetVersion, currentRules)
      ? null
      : reopenedCriteria(row.rulesetVersion, currentRules);
  const carried = carryOver(criteria, row.entries, reopened);
  const persisted = editable ? row.reassessment?.reopened : undefined;
  const pending = new Set([
    ...carried.filter((item) => item.outcome === 'reopened').map((item) => item.id),
    ...(persisted ? pendingReassessment(criteria, row.entries, persisted) : []).map(
      (criterion) => criterion.id,
    ),
  ]);
  return {
    revision: row.revision,
    reviewerName: row.reviewer.name,
    updatedAt: iso(row.updatedAt),
    reviewed: carried.filter((item) => item.outcome === 'kept' && assessed(item.saved)).length,
    total: criteria.length,
    calendarChanged: row.calendarVersion !== calendar.version,
    // A review of another round never counts for the open submission, even without edits.
    otherSubmission:
      !!calendar.currentSubmissionId && row.submissionId !== calendar.currentSubmissionId,
    rulesChanged: reopened !== null,
    reopened:
      reopened === 'all' ? reopened : reopened === null && !pending.size ? null : pending.size,
  };
}
