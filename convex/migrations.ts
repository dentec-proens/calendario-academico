import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { reviewEditable } from '../src/domain/calendar/lifecycle';
import { reviewCriteriaFor } from '../src/domain/reviews/criteria';
import { criteriaToReturn } from '../src/domain/reviews/returned-criteria';
import { equalValues } from '../src/shared/equal';
import { components, internal } from './_generated/api';
import { internalMutation, internalQuery } from './_generated/server';
import { activeReviewer } from './reviews/model';
import {
  jsonBytes,
  maximumReturnedCriteriaBytes,
  maximumSubmissionDocumentBytes,
} from './calendars/lifecycle';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/**
 * The patch that removes the SEI process a parecer kept, or `undefined` when it has none. The
 * process lives in `calendars.seiProcess`; the inventory of the production data before the change
 * found every filled value repeating the calendar's, so nothing is lost.
 */
export function withoutReviewProcess(row: { processNumber?: string }) {
  return row.processNumber === undefined ? undefined : { processNumber: undefined };
}

export const clearReviewProcess = migrations.define({
  table: 'reviews',
  migrateOne: (_ctx, row) => withoutReviewProcess(row),
});

/** After `clearReviewProcess`, so no save copies the field back into an archived revision. */
export const clearReviewVersionProcess = migrations.define({
  table: 'reviewVersions',
  migrateOne: (_ctx, row) => withoutReviewProcess(row),
});

/**
 * Populates `returnedCriteria` on existing return decisions with every criterion that had
 * observations (not only "Não atendido") plus each criterion's status, reading the archived review
 * revision that accompanied the return.
 */
export const backfillReturnedCriteria = migrations.define({
  table: 'calendarSubmissions',
  migrateOne: async (ctx, submission) => {
    const hasReturned = submission.decisions.some(
      (decision) => decision.action === 'returned' && decision.reviewRevision !== undefined,
    );
    if (!hasReturned) return undefined;
    const calendar = await ctx.db.get(submission.calendarId);
    if (!calendar) return undefined;
    const currentReview = await ctx.db
      .query('reviews')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', submission.calendarId))
      .unique();
    if (!currentReview) return undefined;
    const criteria = reviewCriteriaFor(calendar.year);
    let changed = false;
    const decisions = [];
    for (const decision of submission.decisions) {
      if (decision.action !== 'returned' || decision.reviewRevision === undefined) {
        decisions.push(decision);
        continue;
      }
      const snapshot =
        currentReview.revision === decision.reviewRevision
          ? currentReview
          : await ctx.db
              .query('reviewVersions')
              .withIndex('by_reviewId_and_revision', (q) =>
                q.eq('reviewId', currentReview._id).eq('revision', decision.reviewRevision!),
              )
              .unique();
      if (!snapshot) {
        decisions.push(decision);
        continue;
      }
      // The return decision already recorded `reviewRevision` for this submission; the review may
      // have been saved under newer rules than when the campus submitted, so pass the snapshot's
      // own rulesetVersion rather than `submission.state.rulesetVersion`.
      const next = criteriaToReturn(criteria, snapshot, {
        submissionId: submission._id,
        rulesetVersion: snapshot.rulesetVersion,
      });
      const prev = decision.returnedCriteria ?? [];
      if (!next.length && prev.length) {
        decisions.push(decision);
        continue;
      }
      if (equalValues(prev, next) || jsonBytes(next) > maximumReturnedCriteriaBytes) {
        decisions.push(decision);
        continue;
      }
      changed = true;
      const { returnedCriteria: _dropped, ...rest } = decision;
      decisions.push(next.length ? { ...rest, returnedCriteria: next } : rest);
    }
    if (!changed) return undefined;
    if (jsonBytes({ ...submission, decisions }) > maximumSubmissionDocumentBytes) return undefined;
    return { decisions };
  },
});

/**
 * Populates `calendars.assignee` from the latest saved parecer for returned or concluded calendars
 * (`devolvido`, `revisado`, `vigente`, `arquivado`) without a holder recorded. Skips editable
 * queue stages (`enviado`, `em_revisao`) so explicit releases are never undone, and skips inactive
 * reviewers on `devolvido` so resubmissions stay unassigned for redistribution.
 */
export const backfillCalendarAssignee = migrations.define({
  table: 'calendars',
  migrateOne: async (ctx, calendar) => {
    if (
      calendar.assignee ||
      calendar.deletedAt !== undefined ||
      calendar.status === 'rascunho' ||
      reviewEditable(calendar.status)
    )
      return undefined;
    const review = await ctx.db
      .query('reviews')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', calendar._id))
      .unique();
    if (!review) return undefined;
    if (calendar.status === 'devolvido') {
      const active = await activeReviewer(ctx, review.reviewer);
      if (!active) return undefined;
      return { assignee: { ...active, at: review.updatedAt } };
    }
    return {
      assignee: {
        id: review.reviewer.id,
        name: review.reviewer.name,
        at: review.updatedAt,
      },
    };
  },
});

/**
 * Copies legacy `calendars.seiProcess` into the single-source-of-truth `campusYears` table so
 * every campus/year carries one SEI process regardless of how many calendars exist, and clears
 * the legacy field on each processed calendar. When calendars of the same `(campus, year)` carry
 * different legacy numbers, a published (`vigente`) calendar takes precedence over drafts/other
 * statuses.
 */
export const backfillCampusYearSei = migrations.define({
  table: 'calendars',
  migrateOne: async (ctx, calendar) => {
    const sei = calendar.seiProcess?.trim();
    if (!sei) return undefined;
    if (calendar.deletedAt !== undefined) return { seiProcess: undefined };
    const existing = await ctx.db
      .query('campusYears')
      .withIndex('by_campusId_and_year', (q) =>
        q.eq('campusId', calendar.campusId).eq('year', calendar.year),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert('campusYears', {
        campusId: calendar.campusId,
        year: calendar.year,
        seiProcess: sei,
        manualFlow: false,
      });
    } else if (
      !existing.seiProcess ||
      (calendar.status === 'vigente' && existing.seiProcess !== sei)
    ) {
      await ctx.db.patch(existing._id, { seiProcess: sei });
    }
    return { seiProcess: undefined };
  },
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.clearReviewProcess,
  internal.migrations.clearReviewVersionProcess,
  internal.migrations.backfillReturnedCriteria,
  internal.migrations.backfillCalendarAssignee,
  internal.migrations.backfillCampusYearSei,
];

export const start = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await migrations.runSerially(ctx, pending);
    return null;
  },
});

export const status = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      name: v.string(),
      state: v.union(
        v.literal('inProgress'),
        v.literal('success'),
        v.literal('failed'),
        v.literal('canceled'),
        v.literal('unknown'),
      ),
      processed: v.number(),
      error: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    if (!pending.length) return [];
    const statuses = await migrations.getStatus(ctx, { migrations: pending });
    // In the order of `pending`, the order they run in.
    const order = pending.map((reference) => getFunctionName(reference));
    statuses.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    return statuses.map(({ name, state, processed, error }) => ({
      name,
      state,
      processed,
      error: error ?? null,
    }));
  },
});
