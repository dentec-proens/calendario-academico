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
import { baseRecord, calendarMatchesSearch, submissionSummary } from './calendars/record';
import { applyTransition } from './calendars/transitions';
import { lineage } from './calendars/lifecycle';
import { calendarStatus } from './validators';
import { officialApproval, reviewEditable } from '../src/domain/calendar/lifecycle';
import type { Doc, Id } from './_generated/dataModel';
import * as contracts from './contracts';
import { appendAudit } from './lib/audit';
import { resolveCampusYearSei } from './lib/campusYears';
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
/** `'mine'`, `'none'`, or a serialized `users` ID (validated via `normalizeId`). */
const queueHolder = v.string();

type ResolvedHolder =
  | { kind: 'all' }
  | { kind: 'assignee'; id: Id<'users'> | undefined }
  | { kind: 'invalid' };

function resolveHolder(
  ctx: QueryCtx,
  holder: string | undefined,
  userId: Id<'users'>,
): ResolvedHolder {
  if (!holder) return { kind: 'all' };
  if (holder === 'mine') return { kind: 'assignee', id: userId };
  if (holder === 'none') return { kind: 'assignee', id: undefined };
  const id = ctx.db.normalizeId('users', holder);
  return id ? { kind: 'assignee', id } : { kind: 'invalid' };
}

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
 * Submissions waiting for analysis and returned calendars waiting for campus response are served
 * oldest first so the longest wait leads. In the other stages the newest movement leads.
 */
function queueOrder(status: Infer<typeof queueStatus>) {
  return status === 'enviado' || status === 'devolvido' ? 'asc' : 'desc';
}

/** One row of the review lists: the calendar, who holds its parecer, the submission and progress. */
async function queueItem(ctx: QueryCtx, row: Doc<'calendars'>, campus?: Doc<'campuses'>) {
  const [resolvedCampus, review, submission] = await Promise.all([
    campus ?? ctx.db.get(row.campusId),
    reviewRow(ctx, row._id),
    row.currentSubmissionId ? ctx.db.get(row.currentSubmissionId) : null,
  ]);
  if (!resolvedCampus) fail('Campus não encontrado.', 404);
  return {
    // Only the administration and the reviewers reach the queue: every campus is theirs.
    ...(await summary(ctx, row, resolvedCampus, true)),
    statusAt: iso(row.statusAt),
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
    holder: v.optional(queueHolder),
    search: v.optional(v.string()),
  },
  returns: paginationResultValidator(contracts.reviewQueueItem),
  handler: async (ctx, { paginationOpts, status = 'enviado', campusId, holder, search }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    pageBound(paginationOpts.numItems);
    if (campusId) assertCampus(user, campusId);
    const resolved = resolveHolder(ctx, holder, user.id);
    if (resolved.kind === 'invalid') return { page: [], isDone: true, continueCursor: '' };
    const result = await queueRows(
      ctx,
      status,
      campusId,
      resolved.kind === 'assignee' ? { id: resolved.id } : undefined,
    )
      .order(queueOrder(status))
      .paginate(paginationOpts);
    const term = search?.trim() ?? '';
    if (!term) {
      const page = await Promise.all(result.page.map((row) => queueItem(ctx, row)));
      return { ...result, page };
    }
    const matched = await Promise.all(
      result.page.map(async (row) => {
        const campus = await ctx.db.get(row.campusId);
        if (!campus) fail('Campus não encontrado.', 404);
        const seiProcess = await resolveCampusYearSei(ctx, row.campusId, row.year);
        return calendarMatchesSearch(row, campus, term, seiProcess)
          ? queueItem(ctx, row, campus)
          : null;
      }),
    );
    return {
      ...result,
      page: matched.filter((item): item is NonNullable<typeof item> => item !== null),
    };
  },
});

/** Bounded on purpose: past this, the counters say "99+" and the exact number changes nothing. */
const queueCountCap = 99;

/**
 * How many calendars sit in each review stage under the same campus and reviewer filters as the
 * list. Covers the four active funnel stages and the two concluded stages. Note: `devolvido` is
 * editable by the campus, so campus autosaves invalidate this query; if read volume grows, split
 * `devolvido` into its own count query.
 */
export const reviewQueueCounts = query({
  args: {
    campusId: v.optional(v.id('campuses')),
    holder: v.optional(queueHolder),
  },
  returns: v.object({
    enviado: contracts.queueCount,
    em_revisao: contracts.queueCount,
    devolvido: contracts.queueCount,
    revisado: contracts.queueCount,
    vigente: contracts.queueCount,
    arquivado: contracts.queueCount,
  }),
  handler: async (ctx, { campusId, holder }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    if (campusId) assertCampus(user, campusId);
    const resolved = resolveHolder(ctx, holder, user.id);
    if (resolved.kind === 'invalid') {
      const zero = { count: 0, more: false };
      return {
        enviado: zero,
        em_revisao: zero,
        devolvido: zero,
        revisado: zero,
        vigente: zero,
        arquivado: zero,
      };
    }
    const holderFilter = resolved.kind === 'assignee' ? { id: resolved.id } : undefined;
    const count = async (status: Infer<typeof queueStatus>) => {
      const rows = await queueRows(ctx, status, campusId, holderFilter).take(queueCountCap + 1);
      return { count: Math.min(rows.length, queueCountCap), more: rows.length > queueCountCap };
    };
    const [enviado, em_revisao, devolvido, revisado, vigente, arquivado] = await Promise.all([
      count('enviado'),
      count('em_revisao'),
      count('devolvido'),
      count('revisado'),
      count('vigente'),
      count('arquivado'),
    ]);
    return { enviado, em_revisao, devolvido, revisado, vigente, arquivado };
  },
});

/**
 * Active reviewers and administrators who can hold a parecer, ordered by name. When a URL selects a
 * specific user who is now inactive or removed, includes that user labeled "(inativo)" so direct
 * links and redistribution workflows stay intact.
 */
export const reviewers = query({
  args: { selectedId: v.optional(v.string()) },
  returns: v.array(contracts.reviewerOption),
  handler: async (ctx, { selectedId }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const [pareceristas, admins] = await Promise.all([
      ctx.db
        .query('users')
        .withIndex('by_role_and_active', (q) => q.eq('role', 'PARECERISTA').eq('active', true))
        .take(200),
      ctx.db
        .query('users')
        .withIndex('by_role_and_active', (q) => q.eq('role', 'ADMIN').eq('active', true))
        .take(200),
    ]);
    const options = [...pareceristas, ...admins]
      .filter((row) => !row.removedAt)
      .map((row) => ({ id: row._id, name: row.name }));
    const normalizedSelected = selectedId ? ctx.db.normalizeId('users', selectedId) : null;
    if (normalizedSelected && !options.some((item) => item.id === normalizedSelected)) {
      const extra = await ctx.db.get(normalizedSelected);
      if (extra) options.push({ id: extra._id, name: `${extra.name} (inativo)` });
    }
    return options.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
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
      page: result.page.map(({ _id, _creationTime, reviewId: _reviewId, ...fields }) => ({
        ...fields,
        updatedAt: iso(fields.updatedAt),
        officialApproval: false as const,
      })),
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
    const seiProcess = await resolveCampusYearSei(ctx, row.campusId, row.year);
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
        courses: row.courses,
        ...(seiProcess ? { seiProcess } : {}),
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
    const norm = reviewNorm(record.state.year, reviewSourceFor(record.state.year).norm);
    const conclusion = updateConclusion(body.conclusion, criteria, entries, norm);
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
      applicableNorm: norm,
      reviewer: { id: user.id, name: user.name },
      updatedAt: Date.now(),
      ...(reassessment ? { reassessment } : {}),
    };
    if (prior) {
      const { _id, _creationTime: _creation, ...fields } = prior;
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

/**
 * Adjusts only the conclusion text while the calendar is `revisado`, before publication freezes
 * the parecer. Any reviewer or ADMIN may edit it (consistent with the SEI process in this status),
 * while criteria remain locked and an outdated parecer still requires reopening the review.
 */
export const saveReviewConclusion = mutation({
  args: { ...idArgs, revision: v.number(), conclusion: v.string() },
  returns: v.object({ revision: v.number() }),
  handler: async (ctx, { id, revision, conclusion }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const { row, status, record, compatibility, review: prior } = await baseRecord(ctx, user, id);
    if (status !== 'revisado')
      fail(
        'A conclusão só pode ser alterada isoladamente enquanto o calendário está revisado.',
        409,
      );
    if (!prior) fail('Parecer não encontrado.', 409);
    const currentRules = rulesetVersion(record.state);
    if (
      !reviewForSubmission(prior, row) ||
      !reviewIsCurrent(prior, record.version, {
        identity: compatibility.identity,
        rulesetVersion: currentRules,
      })
    )
      fail(
        'O parecer está desatualizado. Reabra a revisão e reavalie os critérios antes de alterar a conclusão.',
        409,
      );
    if (revision !== prior.revision)
      fail('Outro revisor atualizou este parecer. Reabra antes de salvar.', 409);
    const criteria = reviewCriteriaFor(record.state.year);
    const nextConclusion = updateConclusion(
      conclusion,
      criteria,
      prior.entries,
      reviewNorm(record.state.year, reviewSourceFor(record.state.year).norm),
    );
    if (nextConclusion.length > 8000) fail('Síntese muito longa.');
    const { _id, _creationTime: _creation, ...fields } = prior;
    const next = {
      ...fields,
      revision: prior.revision + 1,
      conclusion: nextConclusion,
      reviewer: { id: user.id, name: user.name },
      updatedAt: Date.now(),
    };
    await ctx.db.insert('reviewVersions', { reviewId: _id, ...fields });
    await ctx.db.replace(_id, next);
    await appendAudit(
      ctx,
      user,
      'SAVE_HUMAN_REVIEW',
      { type: 'calendar', id },
      { calendarId: id, campusId: record.campusId, version: record.version },
    );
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
        row.status === 'revisado'
          ? 'O parecer está desatualizado. Reabra a revisão e reavalie os critérios antes de exportar.'
          : 'O parecer está desatualizado. Reavalie os critérios e confirme a reavaliação antes de exportar.',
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
    const { _id, _creationTime, reviewId: _reviewId, ...fields } = archived;
    return {
      ...fields,
      updatedAt: iso(fields.updatedAt),
      officialApproval: false as const,
    };
  },
});
