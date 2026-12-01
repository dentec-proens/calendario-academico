import type { Doc, Id } from '../_generated/dataModel';
import { documentDto } from '../documents/model';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria';
import { reviewEditable } from '../../src/domain/calendar/lifecycle';
import { assessed, carryOver } from '../../src/domain/reviews/carry-over';
import {
  equivalentRulesets,
  reopenedCriteria,
  rulesetVersionOfKinds,
} from '../../src/domain/policies/registry';
import type { Context } from '../lib/shared';
import { iso } from '../lib/shared';

export function reviewDto(row: Doc<'reviews'>) {
  const { _id, _creationTime, ...fields } = row;
  return {
    ...fields,
    updatedAt: iso(row.updatedAt),
    documentSnapshot: row.documentSnapshot.map(documentDto),
    officialApproval: false as const,
  };
}

export async function reviewRow(ctx: Context, id: Id<'calendars'>) {
  return ctx.db
    .query('reviews')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
    .unique();
}

/** The holder counts only while the parecer can change; afterwards the saved author tells it. */
export function reviewAssignee(row: Doc<'calendars'>) {
  return row.assignee && reviewEditable(row.status)
    ? { id: row.assignee.id, name: row.assignee.name, at: iso(row.assignee.at) }
    : null;
}

/**
 * What the review list shows without rebuilding the analysis: progress, calendar drift and the
 * criteria the rules reopened. The current rules come from the offer kinds the row mirrors, so the
 * list never reads the calendar content. A parecer that can no longer change reopens nothing: as
 * on its page, it counts what was saved.
 */
export function reviewProgress(row: Doc<'reviews'>, calendar: Doc<'calendars'>) {
  const criteria = reviewCriteriaFor(calendar.year);
  const currentRules = rulesetVersionOfKinds(calendar.year, calendar.offerKinds);
  const reopened =
    !reviewEditable(calendar.status) || equivalentRulesets(row.rulesetVersion, currentRules)
      ? null
      : reopenedCriteria(row.rulesetVersion, currentRules);
  const carried = carryOver(criteria, row.entries, reopened);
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
    reopened:
      reopened === null || reopened === 'all'
        ? reopened
        : carried.filter((item) => item.outcome === 'reopened').length,
  };
}
