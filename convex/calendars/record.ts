import { readActivityDates } from '../../src/domain/calendar/civil-dates.ts';
import { calendarName } from '../../src/domain/calendar/label';
import { matchesSearch } from '../../src/shared/search-text';
import { frozenBase, inspectBase } from './base';
import { isPublished, officialApproval } from '../../src/domain/calendar/lifecycle';
import { lastReturn, outcome } from './lifecycle';
import { contentReadiness, releaseReadiness } from '../../src/domain/calendar/readiness';
import type { Doc, Id } from '../_generated/dataModel';
import type { Member } from '../access/contracts';
import { catalogue } from '../catalogue/model';
import type * as contracts from '../contracts';
import { documentDto } from '../documents/model';
import { assertCampus, ownsCampus } from '../lib/authorization';
import type { Context } from '../lib/shared';
import { fail, iso, clean } from '../lib/shared';
import { reviewRow, reviewDto } from '../reviews/model';
import { calendarRow, contents, domainState, readableCalendarRow, summary } from './model';
import type { Infer } from 'convex/values';

export async function baseRecord(ctx: Context, user: Member, id: Id<'calendars'>) {
  return loadRecord(ctx, await calendarRow(ctx, user, id), true);
}

/**
 * The record and its readiness. For another campus (`own` false) the review stays out: neither
 * the reviewer's progress nor the pendencies only the review resolves, just content and base.
 */
async function loadRecord(ctx: Context, row: Doc<'calendars'>, own: boolean) {
  const id = row._id,
    status = row.status,
    [content, campus, base, review] = await Promise.all([
      contents(ctx, id),
      ctx.db.get(row.campusId),
      catalogue(ctx, row.year),
      own ? reviewRow(ctx, id) : null,
    ]);
  if (!campus) fail('Campus não encontrado.', 404);
  const stored = {
    ...(await summary(ctx, row, campus, own)),
    state: domainState(row, campus, content.state),
    catalogueRevision: content.catalogueRevision,
    documentSnapshot: content.documentSnapshot.map(documentDto),
    institutionalSnapshot: content.institutionalSnapshot.map(readActivityDates),
  };
  // Until publication the calendar follows the base in force; a later change never alters one
  // published, which reads the copy frozen then.
  const compatibility = isPublished(status)
    ? frozenBase(stored.state, content)
    : inspectBase(stored.state, content, base);
  // The rules stamp a calendar shows is the one it is assessed under. Before publication the stored
  // one is whatever an earlier save left, and nothing reads it.
  const record = {
    ...stored,
    state: { ...stored.state, rulesetVersion: compatibility.snapshot.rulesetVersion },
  };
  const assessed = { ...record, institutionalSnapshot: compatibility.snapshot.events };
  const readiness = {
    ...(own
      ? releaseReadiness(assessed, {
          base: {
            identity: compatibility.identity,
            rulesetVersion: compatibility.snapshot.rulesetVersion,
          },
          reviews: review ? [reviewDto(review)] : [],
          submissionId: row.currentSubmissionId ?? null,
        })
      : contentReadiness(assessed)),
    officialApproval: officialApproval(status),
  } as Infer<typeof contracts.readiness>;
  return { row, status, content, record, base, review, readiness, compatibility };
}

export async function submissionSummary(ctx: Context, user: Member, row: Doc<'calendars'>) {
  const submission = row.currentSubmissionId ? await ctx.db.get(row.currentSubmissionId) : null;
  const returned =
    submission && outcome(submission) === 'returned' ? submission : await lastReturn(ctx, row._id);
  const decision = returned?.decisions.at(-1);
  return {
    submission: submission
      ? {
          id: submission._id,
          sequence: submission.sequence,
          submittedAt: iso(submission.submittedAt),
          submittedBy: submission.submittedBy.name,
          submittedFrom: submission.submittedFrom,
          ...(submission.previousSubmissionId
            ? { previousSubmissionId: submission.previousSubmissionId }
            : {}),
          outcome: outcome(submission),
        }
      : null,
    lastReturn:
      returned && decision
        ? {
            submissionId: returned._id,
            sequence: returned.sequence,
            at: iso(decision.at),
            note: decision.note ?? '',
            ...(user.role === 'CAMPUS' ? {} : { by: decision.by.name }),
            ...(decision.returnedCriteria?.length
              ? { returnedCriteria: decision.returnedCriteria }
              : {}),
          }
        : null,
  };
}

/** The calendar as the editor reads it; another campus gets it without submissions or returns. */
export async function fullRecord(
  ctx: Context,
  user: Member,
  id: Id<'calendars'>,
): Promise<Infer<typeof contracts.calendarDto>> {
  const row = await readableCalendarRow(ctx, id);
  const own = ownsCampus(user, row.campusId);
  const { record, readiness, compatibility } = await loadRecord(ctx, row, own);
  return clean({
    ...record,
    ...(own ? await submissionSummary(ctx, user, row) : { submission: null, lastReturn: null }),
    readiness,
    institutionalEvents: compatibility.snapshot.events,
    currentCatalogueRevision: compatibility.snapshot.revision,
  });
}

/** The calendars of the person's work: a campus account's workspace and trash list only its own. */
export async function calendarSummaries(ctx: Context, user: Member, deleted = false) {
  const rows = await calendarQuery(ctx, user, deleted).order('desc').take(100);
  return Promise.all(
    rows
      .filter((row) => !!row.deletedAt === deleted)
      .map(async (row) => {
        const campus = await ctx.db.get(row.campusId);
        if (!campus) fail('Campus não encontrado.', 404);
        return summary(ctx, row, campus, true);
      }),
  );
}

/**
 * Live calendars come from the most recently changed in descending order; the trash, whose range
 * is on `deletedAt`, from the most recently deleted.
 */
export function calendarQuery(
  ctx: Context,
  user: Member,
  deleted: boolean,
  requestedCampus?: Id<'campuses'>,
) {
  // A campus lists the live calendars of another campus it names; the trash stays its own.
  if (requestedCampus && deleted) assertCampus(user, requestedCampus);
  const campusId =
    user.role === 'CAMPUS' && (deleted || !requestedCampus) ? user.campusId! : requestedCampus;
  return campusId
    ? ctx.db.query('calendars').withIndex('by_campusId_and_deletedAt_and_updatedAt', (q) => {
        const scoped = q.eq('campusId', campusId);
        return deleted ? scoped.gt('deletedAt', 0) : scoped.eq('deletedAt', undefined);
      })
    : ctx.db
        .query('calendars')
        .withIndex('by_deletedAt_and_updatedAt', (q) =>
          deleted ? q.gt('deletedAt', 0) : q.eq('deletedAt', undefined),
        );
}

/** The generated name already holds the year, the campus and the label. */
export function calendarMatchesSearch(
  row: Doc<'calendars'>,
  campus: Doc<'campuses'>,
  query: string,
) {
  return matchesSearch(
    query,
    calendarName(row.year, campus.name, row.label),
    row.courses,
    row.classes,
    row.shifts,
  );
}
