import { reviewIsCurrent, sameBaseEvents } from '../src/domain/calendar/base';
import { contentIssues } from '../src/domain/calendar/readiness';
import { changesSinceSubmission } from '../src/domain/calendar/base-changes';
import { readActivityDates } from '../src/domain/calendar/civil-dates.ts';
import {
  equivalentRulesets,
  reopenedCriteria,
  rulesetVersion,
} from '../src/domain/policies/registry';
import { assertWritesOpen } from './lib/maintenance';
import { reviewSupport } from '../src/domain/reviews/technical-support';
import { projectDates } from '../src/domain/calendar/model';
import { reviewCriteriaFor, reviewSourceFor } from '../src/domain/reviews/criteria';
import { initialConclusion } from '../src/domain/reviews/conclusion';
import { updateConclusion } from '../src/domain/reviews/conclusion';
import { reviewDocument } from '../src/printing/review-export';
import { reviewNorm } from '../src/domain/reviews/citation';
import { query, mutation, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Member } from './access/contracts';
import { requireNativeUser } from './access/identity';
import { calendarRow, summary } from './calendars/model';
import { baseRecord, submissionSummary } from './calendars/record';
import { applyTransition } from './calendars/transitions';
import { lineage } from './calendars/lifecycle';
import { calendarStatus } from './validators';
import { officialApproval, reviewEditable } from '../src/domain/calendar/lifecycle';
import type { Doc, Id } from './_generated/dataModel';
import * as contracts from './contracts';
import { appendAudit } from './lib/audit';
import { assertCampus, reviewer } from './lib/authorization';
import { pageBound } from './lib/pagination';
import { fail, iso, clean } from './lib/shared';
import {
  assertHolder,
  reviewAssignee,
  reviewRow,
  reviewDto,
  reviewProgress,
} from './reviews/model';
import {
  confirmReassessment,
  currentStamps,
  reviewForSubmission,
  stampsCurrent,
} from './reviews/stamp';
import { mergeReassessment, pendingPart } from '../src/domain/reviews/reassessment';
import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import type { Infer } from 'convex/values';
import { v } from 'convex/values';

const idArgs = { id: v.id('calendars') };
const queueStatus = v.union(
  ...calendarStatus.members.filter((member) => member.value !== 'rascunho'),
);

/**
 * One situation of the queue, in the order the calendars entered it. The holder filter reads the
 * longer index, which still ends in that time because the holder is fixed by equality.
 */
function queueRows(
  ctx: QueryCtx,
  status: Infer<typeof queueStatus>,
  campusId: Id<'campuses'> | undefined,
  holder: { id: Id<'users'> | undefined } | undefined,
) {
  const calendars = ctx.db.query('calendars');
  if (campusId && holder)
    return calendars.withIndex(
      'by_campusId_and_status_and_deletedAt_and_assigneeId_and_statusAt',
      (q) =>
        q
          .eq('campusId', campusId)
          .eq('status', status)
          .eq('deletedAt', undefined)
          .eq('assignee.id', holder.id),
    );
  if (campusId)
    return calendars.withIndex('by_campusId_and_status_and_deletedAt_and_statusAt', (q) =>
      q.eq('campusId', campusId).eq('status', status).eq('deletedAt', undefined),
    );
  if (holder)
    return calendars.withIndex('by_status_and_deletedAt_and_assigneeId_and_statusAt', (q) =>
      q.eq('status', status).eq('deletedAt', undefined).eq('assignee.id', holder.id),
    );
  return calendars.withIndex('by_status_and_deletedAt_and_statusAt', (q) =>
    q.eq('status', status).eq('deletedAt', undefined),
  );
}

/**
 * A submission still waiting is served first come, first served, so the oldest leads the tab.
 * In the other tabs the reviewer looks for what just moved, so the newest leads.
 */
function queueOrder(status: Infer<typeof queueStatus>) {
  return status === 'enviado' ? 'asc' : 'desc';
}

/** One row of the review lists: the calendar, who holds its parecer, the submission and progress. */
async function queueItem(ctx: QueryCtx, row: Doc<'calendars'>) {
  const [campus, review, submission] = await Promise.all([
    ctx.db.get(row.campusId),
    reviewRow(ctx, row._id),
    row.currentSubmissionId ? ctx.db.get(row.currentSubmissionId) : null,
  ]);
  if (!campus) fail('Campus não encontrado.', 404);
  return {
    // Only the administration and the reviewers reach the queue: every campus is theirs.
    ...(await summary(ctx, row, campus, true)),
    assignee: reviewAssignee(row),
    submission: submission
      ? {
          id: submission._id,
          sequence: submission.sequence,
          submittedAt: iso(submission.submittedAt),
          resubmission: submission.previousSubmissionId !== undefined,
        }
      : null,
    review: review ? reviewProgress(review, row) : null,
  };
}

/** The reviewer works by status; drafts never reach the queue. */
export const reviewQueue = query({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.optional(queueStatus),
    campusId: v.optional(v.id('campuses')),
    holder: v.optional(v.union(v.literal('mine'), v.literal('none'))),
  },
  returns: paginationResultValidator(contracts.reviewQueueItem),
  handler: async (ctx, { paginationOpts, status = 'enviado', campusId, holder }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    pageBound(paginationOpts.numItems);
    if (campusId) assertCampus(user, campusId);
    const result = await queueRows(
      ctx,
      status,
      campusId,
      holder && { id: holder === 'mine' ? user.id : undefined },
    )
      .order(queueOrder(status))
      .paginate(paginationOpts);
    const page = await Promise.all(result.page.map((row) => queueItem(ctx, row)));
    return { ...result, page };
  },
});

/** Bounded on purpose: past this, the tabs say "99+" and the exact number changes nothing. */
const queueCountCap = 99;

/**
 * How many calendars await a reviewer in the two tabs that ask for action, under the same filters
 * as the list. These calendars are locked, so an autosave elsewhere does not invalidate the count.
 */
export const reviewQueueCounts = query({
  args: {
    campusId: v.optional(v.id('campuses')),
    holder: v.optional(v.union(v.literal('mine'), v.literal('none'))),
  },
  returns: v.object({ enviado: contracts.queueCount, em_revisao: contracts.queueCount }),
  handler: async (ctx, { campusId, holder }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    if (campusId) assertCampus(user, campusId);
    const count = async (status: 'enviado' | 'em_revisao') => {
      const rows = await queueRows(
        ctx,
        status,
        campusId,
        holder && { id: holder === 'mine' ? user.id : undefined },
      ).take(queueCountCap + 1);
      return { count: Math.min(rows.length, queueCountCap), more: rows.length > queueCountCap };
    };
    const [enviado, em_revisao] = await Promise.all([count('enviado'), count('em_revisao')]);
    return { enviado, em_revisao };
  },
});

/** The situations in the order the review tabs show them, which also orders "Meus pareceres". */
const queueStatuses = [
  'enviado',
  'em_revisao',
  'revisado',
  'devolvido',
  'vigente',
  'arquivado',
] as const satisfies readonly Infer<typeof queueStatus>[];

/** Per situation; one person's pareceres rarely reach it, and the tab says when they do. */
const myReviewsCap = 50;

/**
 * Every parecer the person holds, in any situation. The holder stays recorded after the parecer
 * closes, so a concluded, returned or published calendar still belongs to whoever held it.
 */
export const myReviews = query({
  args: { campusId: v.optional(v.id('campuses')) },
  returns: v.array(
    v.object({
      status: queueStatus,
      items: v.array(contracts.reviewQueueItem),
      more: v.boolean(),
    }),
  ),
  handler: async (ctx, { campusId }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    if (campusId) assertCampus(user, campusId);
    const groups = await Promise.all(
      queueStatuses.map(async (status) => {
        const rows = await queueRows(ctx, status, campusId, { id: user.id })
          .order(queueOrder(status))
          .take(myReviewsCap + 1);
        const items = await Promise.all(
          rows.slice(0, myReviewsCap).map((row) => queueItem(ctx, row)),
        );
        return { status, items, more: rows.length > myReviewsCap };
      }),
    );
    return groups.filter((group) => group.items.length);
  },
});

export const reviewHistory = query({
  args: { ...idArgs, paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(contracts.reviewDto),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { id, paginationOpts }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    pageBound(paginationOpts.numItems);
    await calendarRow(ctx, user, id);
    const review = await reviewRow(ctx, id);
    if (!review) return { page: [], isDone: true, continueCursor: '' };
    const result = await ctx.db
      .query('reviewVersions')
      .withIndex('by_reviewId_and_revision', (q) => q.eq('reviewId', review._id))
      .order('desc')
      .paginate(paginationOpts);
    return {
      page: result.page.map(
        // `processNumber` and `documentSnapshot` stay only until the contraction of their
        // migrations.
        ({
          _id,
          _creationTime,
          reviewId: _reviewId,
          processNumber: _processNumber,
          documentSnapshot: _documents,
          ...fields
        }) => ({
          ...fields,
          updatedAt: iso(fields.updatedAt),
          officialApproval: false as const,
        }),
      ),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

export const review = query({
  args: idArgs,
  returns: contracts.reviewSupportDto,
  handler: async (ctx, { id }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const { row, status, record, compatibility, review: prior } = await baseRecord(ctx, user, id);
    const support = reviewSupport(
      record,
      projectDates(compatibility.snapshot.events, record.state.events),
    );
    // The rules that assess the calendar: those in force until its publication, then the frozen ones.
    const currentRules = compatibility.snapshot.rulesetVersion;
    const submitted = row.currentSubmissionId ? await ctx.db.get(row.currentSubmissionId) : null;
    return clean({
      ...support,
      assignee: reviewAssignee(row),
      officialApproval: officialApproval(status),
      status,
      statusRevision: row.statusRevision,
      submission: (await submissionSummary(ctx, user, row)).submission,
      calendar: {
        ...support.calendar,
        id: record.id,
        campus: record.state.campus,
        ...(row.seiProcess ? { seiProcess: row.seiProcess } : {}),
      },
      initialConclusion: initialConclusion(support),
      catalogueRevision: compatibility.snapshot.revision,
      // What the base in force changed since the copy the current submission keeps.
      baseChanges: submitted
        ? changesSinceSubmission(
            record.state,
            submitted.institutionalSnapshot.map(readActivityDates),
            compatibility.snapshot.events,
          )
        : [],
      contentIssues: contentIssues(record.state, compatibility.snapshot.events).map(
        (issue) => issue.message,
      ),
      review: prior ? reviewDto(prior) : null,
      baseIdentity: compatibility.identity,
      rulesetVersion: currentRules,
      // Decided here, so a client never reopens criteria with an outdated history.
      reopenedCriteria:
        prior && !equivalentRulesets(prior.rulesetVersion, currentRules)
          ? reopenedCriteria(prior.rulesetVersion, currentRules)
          : null,
      stale:
        !!prior &&
        (!reviewForSubmission(prior, row) ||
          !reviewIsCurrent(prior, record.version, {
            identity: compatibility.identity,
            rulesetVersion: currentRules,
          })),
    }) as Infer<typeof contracts.reviewSupportDto>;
  },
});

export const saveReview = mutation({
  args: { ...idArgs, body: contracts.reviewInput },
  returns: v.object({ revision: v.number() }),
  handler: async (ctx, { id, body }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const {
      row,
      status,
      record,
      base,
      compatibility,
      review: prior,
    } = await baseRecord(ctx, user, id);
    if (!reviewEditable(status))
      fail('O parecer só pode ser alterado enquanto o calendário está enviado ou em revisão.', 409);
    if (!body.submissionId || body.submissionId !== row.currentSubmissionId)
      fail('O calendário foi reenviado ou recolhido. Reabra a revisão do envio atual.', 409);
    assertHolder(row, user, 'salvar');
    const currentRules = rulesetVersion(record.state);
    const criteria = reviewCriteriaFor(record.state.year);
    if (!equivalentRulesets(body.rulesetVersion, currentRules))
      fail(
        'O conjunto de regras da revisão mudou. Reabra e confira os critérios antes de salvar.',
        409,
      );
    if (!sameBaseEvents(body.baseIdentity, compatibility.identity))
      fail(
        'A identidade da base da revisão mudou. Reabra e confira os critérios antes de salvar.',
        409,
      );
    if (
      !reviewIsCurrent(body, record.version, {
        identity: compatibility.identity,
        rulesetVersion: currentRules,
      })
    )
      fail('O calendário ou a base mudou. Reabra a revisão.', 409);
    if (body.revision !== (prior?.revision ?? 0))
      fail('Outro revisor atualizou este parecer. Reabra antes de salvar.', 409);
    if (
      body.entries.length !== criteria.length ||
      new Set(body.entries.map((e) => e.id)).size !== criteria.length
    )
      fail('Confira todos os critérios da revisão.');
    for (const e of body.entries) {
      if (!criteria.some((c) => c.id === e.id) || e.notes.length > 2000)
        fail('Critério ou observação inválidos.');
      if (e.status === 'PENDENTE' && e.reviewed)
        fail('Selecione Atendido, Não atendido ou Não aplicável para avaliar o critério.');
    }
    // A suggestion sent by an open tab of the previous interface never becomes an assessment.
    const entries = body.entries.map((entry) =>
      entry.reviewed ? entry : { ...entry, status: 'PENDENTE' as const },
    );
    const support = reviewSupport(
      record,
      projectDates(compatibility.snapshot.events, record.state.events),
    );
    const conclusion = updateConclusion(
      body.conclusion,
      criteria,
      entries,
      reviewNorm(record.state.year, support.source.norm),
    );
    if (conclusion.length > 8000) fail('Síntese muito longa.');
    const loaded = { row, record, base, compatibility };
    // The work is always saved. After the calendar, its base or its submission changed, it keeps
    // the stamps it had, so nothing reads it as current until the reviewer confirms the
    // reassessment; `acknowledgeStale`, from an older tab, is that confirmation.
    const stamps =
      !prior || body.acknowledgeStale || stampsCurrent(prior, loaded)
        ? currentStamps(loaded)
        : {
            submissionId: prior.submissionId,
            calendarVersion: prior.calendarVersion,
            catalogueRevision: prior.catalogueRevision,
            baseIdentity: prior.baseIdentity,
          };
    // What the rules reopened since the saved parecer joins what it already carried, while it
    // answers the same submission.
    const merged = prior
      ? mergeReassessment(
          prior,
          equivalentRulesets(prior.rulesetVersion, currentRules)
            ? null
            : reopenedCriteria(prior.rulesetVersion, currentRules),
        )
      : undefined;
    // A new submission keeps only the criteria still to assess.
    const reassessment =
      prior && prior.submissionId !== stamps.submissionId
        ? pendingPart(merged, criteria, entries)
        : merged;
    const next = {
      calendarId: id,
      ...clean(stamps),
      rulesetVersion: currentRules,
      revision: (prior?.revision ?? 0) + 1,
      source: reviewSourceFor(record.state.year).id,
      entries,
      conclusion,
      // The norm is the one of the year, never what a client states: no screen edits it.
      applicableNorm: reviewNorm(record.state.year, support.source.norm),
      reviewer: { id: user.id, name: user.name },
      updatedAt: Date.now(),
      ...(reassessment ? { reassessment } : {}),
    };
    if (prior) {
      // The documents a parecer kept leave its archived revisions too (`clearReviewDocuments`).
      const { _id, _creationTime: _creation, documentSnapshot: _documents, ...fields } = prior;
      await ctx.db.insert('reviewVersions', { reviewId: _id, ...fields });
      await ctx.db.replace(_id, next);
    } else await ctx.db.insert('reviews', next);
    await appendAudit(
      ctx,
      user,
      'SAVE_HUMAN_REVIEW',
      { type: 'calendar', id },
      { calendarId: id, campusId: record.campusId, version: record.version },
    );
    // The first save of the current submission starts its review.
    if (status === 'enviado')
      await applyTransition(ctx, user, {
        id,
        from: status,
        statusRevision: row.statusRevision,
        action: 'startReview',
      });
    return { revision: next.revision };
  },
});

async function assign(ctx: MutationCtx, user: Member, row: Doc<'calendars'>) {
  await ctx.db.patch(row._id, { assignee: { id: user.id, name: user.name, at: Date.now() } });
  await appendAudit(
    ctx,
    user,
    'ASSUME_REVIEW',
    { type: 'calendar', id: row._id },
    {
      calendarId: row._id,
      campusId: row.campusId,
      version: row.version,
      ...(row.assignee ? { details: row.assignee.name } : {}),
    },
  );
}

/**
 * `expectedAssigneeId` is the holder the person was seeing: two people assuming at once, or a
 * confirmation answered after a change, never take the parecer from someone they did not see.
 */
export const assumeReview = mutation({
  args: { ...idArgs, expectedAssigneeId: v.union(v.id('users'), v.null()) },
  returns: v.null(),
  handler: async (ctx, { id, expectedAssigneeId }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const row = await calendarRow(ctx, user, id);
    if (!reviewEditable(row.status))
      fail('O parecer só pode ser assumido enquanto o calendário está enviado ou em revisão.', 409);
    if ((row.assignee?.id ?? null) !== expectedAssigneeId)
      fail(
        row.assignee
          ? `${row.assignee.name} assumiu este parecer. Confira antes de assumi-lo.`
          : 'Este parecer foi liberado. Confira antes de assumi-lo.',
        409,
      );
    if (row.assignee?.id !== user.id) await assign(ctx, user, row);
    return null;
  },
});

/** Only the holder releases; anyone else first assumes the parecer, which is recorded. */
export const releaseReview = mutation({
  args: idArgs,
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const row = await calendarRow(ctx, user, id);
    // A request from a screen that is out of date never clears the holder a resubmission keeps.
    if (!reviewEditable(row.status))
      fail('O parecer só pode ser liberado enquanto o calendário está enviado ou em revisão.', 409);
    if (!row.assignee) return null;
    if (row.assignee.id !== user.id)
      fail(`${row.assignee.name} assumiu este parecer. Só essa pessoa pode liberá-lo.`, 409);
    await ctx.db.patch(id, { assignee: undefined });
    await appendAudit(
      ctx,
      user,
      'RELEASE_REVIEW',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version },
    );
    return null;
  },
});

/**
 * "Confirmo que reavaliei": the saved parecer was reassessed after the calendar, its base or its
 * submission changed, so it counts for the current ones. The versions are those the reviewer was
 * seeing, so nobody confirms a change they did not see.
 */
export const confirmReviewReassessment = mutation({
  args: {
    ...idArgs,
    revision: v.number(),
    submissionId: v.id('calendarSubmissions'),
    calendarVersion: v.number(),
    baseIdentity: v.optional(v.string()),
  },
  returns: v.object({ revision: v.number() }),
  handler: async (ctx, { id, revision, submissionId, calendarVersion, baseIdentity }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const {
      row,
      status,
      record,
      base,
      compatibility,
      review: prior,
    } = await baseRecord(ctx, user, id);
    if (!prior) fail('Salve o parecer antes de confirmar a reavaliação.', 409);
    if (submissionId !== row.currentSubmissionId)
      fail('O calendário foi reenviado ou recolhido. Reabra a revisão do envio atual.', 409);
    if (calendarVersion !== record.version || !sameBaseEvents(baseIdentity, compatibility.identity))
      fail('O calendário ou a base mudou. Reabra a revisão.', 409);
    if (revision !== prior.revision)
      fail('Outro revisor atualizou este parecer. Reabra antes de salvar.', 409);
    const confirmed = await confirmReassessment(
      ctx,
      user,
      { row, record, base, compatibility },
      prior,
    );
    if (status === 'enviado')
      await applyTransition(ctx, user, {
        id,
        from: status,
        statusRevision: row.statusRevision,
        action: 'startReview',
      });
    return { revision: confirmed.revision };
  },
});

export const exportReview = query({
  args: { ...idArgs, revision: v.number() },
  returns: contracts.exportDto,
  handler: async (ctx, { id, revision }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const { row, record, compatibility, review: prior } = await baseRecord(ctx, user, id);
    if (!prior) fail('Salve o parecer antes de exportar.', 409);
    if (
      prior.revision !== revision ||
      !reviewForSubmission(prior, row) ||
      !reviewIsCurrent(prior, record.version, {
        identity: compatibility.identity,
        rulesetVersion: compatibility.snapshot.rulesetVersion,
      })
    )
      fail(
        'O parecer está desatualizado. Reavalie os critérios e confirme a reavaliação antes de exportar.',
        409,
      );
    return reviewDocument(record, reviewDto(prior)) as Infer<typeof contracts.exportDto>;
  },
});

/**
 * The review a submission decision recorded: the current review when the revision is current,
 * otherwise its archived revision. The submission must belong to the calendar's chain.
 */
export const submissionReview = query({
  args: { ...idArgs, submissionId: v.id('calendarSubmissions'), revision: v.number() },
  returns: contracts.reviewDto,
  handler: async (ctx, { id, submissionId, revision }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const row = await calendarRow(ctx, user, id);
    const submission = await ctx.db.get(submissionId);
    const chain = new Set((await lineage(ctx, row)).map((item) => item._id));
    if (!submission || !chain.has(submission.calendarId)) fail('Envio não encontrado.', 404);
    const current = await reviewRow(ctx, submission.calendarId);
    if (!current) fail('Parecer não encontrado.', 404);
    if (current.revision === revision) return reviewDto(current);
    const archived = await ctx.db
      .query('reviewVersions')
      .withIndex('by_reviewId_and_revision', (q) =>
        q.eq('reviewId', current._id).eq('revision', revision),
      )
      .unique();
    if (!archived) fail('Parecer não encontrado.', 404);
    // `processNumber` and `documentSnapshot` stay only until the contraction of their migrations.
    const {
      _id,
      _creationTime,
      reviewId: _reviewId,
      processNumber: _processNumber,
      documentSnapshot: _documents,
      ...fields
    } = archived;
    return {
      ...fields,
      updatedAt: iso(fields.updatedAt),
      officialApproval: false as const,
    };
  },
});
