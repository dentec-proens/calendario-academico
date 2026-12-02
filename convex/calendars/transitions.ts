import { reviewIsCurrent } from '../../src/domain/calendar/base';
import { missingCoursesIssue } from '../../src/domain/calendar/identity';
import { calendarName } from '../../src/domain/calendar/label';
import {
  maximumNoteLength,
  reviewEditable,
  transition,
  validSei,
  type CalendarStatus,
  type LifecycleAction,
} from '../../src/domain/calendar/lifecycle';
import { equivalentRulesets, rulesetVersion } from '../../src/domain/policies/registry';
import { conclusionBlock } from '../../src/domain/reviews/conclusion-block';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria';
import { criteriaToReturn } from '../../src/domain/reviews/returned-criteria';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { Member } from '../access/contracts';
import { appendAudit } from '../lib/audit';
import { clean, domainRule, fail } from '../lib/shared';
import { campusName } from './model';
import { contentIssues, submitRefusal } from '../../src/domain/calendar/readiness';
import { baseRecord } from './record';
import { confirmReassessment, stampsCurrent } from '../reviews/stamp';
import {
  appendDecision,
  assertLabel,
  jsonBytes,
  lastReturn,
  contentHash,
  lifecycleRole,
  maximumReturnedCriteriaBytes,
  maximumSubmissionBytes,
  maximumSubmissionDocumentBytes,
  nextSequence,
  publicationTargets,
  reinstateBlocker,
  submissionRow,
} from './lifecycle';

export const transitionAudit: Record<LifecycleAction, string> = {
  submit: 'SUBMIT_CALENDAR',
  withdraw: 'WITHDRAW_CALENDAR',
  startReview: 'START_REVIEW',
  return: 'RETURN_CALENDAR',
  conclude: 'CONCLUDE_REVIEW',
  reopen: 'REOPEN_REVIEW',
  publish: 'PUBLISH_CALENDAR',
  archive: 'ARCHIVE_CALENDAR',
  reinstate: 'REINSTATE_CALENDAR',
};

export interface TransitionRequest {
  id: Id<'calendars'>;
  from: CalendarStatus;
  statusRevision: number;
  action: LifecycleAction;
  version?: number;
  baseIdentity?: string;
  note?: string;
  sei?: string;
  /** Other calendars in force of the campus and year that the publication replaces. */
  replaces?: Id<'calendars'>[];
  /**
   * Concluding or returning: the reviewer confirms having reassessed the saved parecer after the
   * calendar, its base or its submission changed, which stamps it with the current ones first.
   */
  reassessed?: boolean;
  /** With `reassessed`: the parecer revision the reviewer confirmed, so a later one is refused. */
  reviewRevision?: number;
}

const actor = (user: Member) => ({ id: user.id, name: user.name });

/** Why a parecer of this submission no longer answers the calendar, said before reopening it. */
function outdatedParecer(
  review: Doc<'reviews'>,
  row: Doc<'calendars'>,
  state: Parameters<typeof rulesetVersion>[0],
) {
  if (!equivalentRulesets(review.rulesetVersion, rulesetVersion(state)))
    return 'As regras mudaram depois do parecer. Reabra a revisão e reavalie os critérios que elas reabriram.';
  if (review.calendarVersion !== row.version)
    return 'O calendário mudou depois do parecer. Reabra a revisão.';
  return 'Os eventos da base institucional mudaram depois do parecer. Reabra a revisão, confira o efeito no calendário e confirme a reavaliação.';
}

/**
 * A submission states what it was made under: the rules and references in force. Without this, the
 * locked calendar would compare itself to rules it never recorded and start out as outdated.
 */
async function recordCurrentBase(
  ctx: MutationCtx,
  user: Member,
  { row, content, compatibility }: Awaited<ReturnType<typeof baseRecord>>,
) {
  const { snapshot, events } = compatibility;
  if (
    content.state.rulesetVersion === snapshot.rulesetVersion &&
    content.catalogueRevision === snapshot.revision &&
    !events.added.length &&
    !events.removed.length &&
    !events.changed.length
  )
    return { content, version: row.version };
  const fields = {
    state: clean({ ...content.state, rulesetVersion: snapshot.rulesetVersion }),
    catalogueRevision: snapshot.revision,
    institutionalSnapshot: clean(
      snapshot.events,
    ) as Doc<'calendarContents'>['institutionalSnapshot'],
  };
  const version = row.version + 1;
  await ctx.db.patch(content._id, fields);
  await ctx.db.patch(row._id, { version, updatedAt: Date.now() });
  await appendAudit(
    ctx,
    user,
    'SAVE_CALENDAR',
    { type: 'calendar', id: row._id },
    { calendarId: row._id, campusId: row.campusId, version },
  );
  return { content: { ...content, ...fields }, version };
}

/**
 * Reads the other calendars of the campus and year, validates and writes in one mutation:
 * Convex's serializable transaction keeps labels and replacements against simultaneous changes.
 */
export async function applyTransition(ctx: MutationCtx, user: Member, request: TransitionRequest) {
  const loaded = await baseRecord(ctx, user, request.id);
  const { row, status, content, readiness, compatibility, record } = loaded;
  let review = loaded.review;
  const statusRevision = row.statusRevision;
  if (status !== request.from || statusRevision !== request.statusRevision)
    fail('A situação do calendário mudou em outra sessão. Atualize antes de continuar.', 409);
  const current =
    request.action === 'withdraw' ? await submissionRow(ctx, row.currentSubmissionId) : null;
  const next = domainRule(() =>
    transition(status, request.action, lifecycleRole(user), current?.submittedFrom),
  );
  const now = Date.now();
  const patch: Partial<Doc<'calendars'>> = {
    status: next,
    statusRevision: statusRevision + 1,
    statusAt: now,
  };
  const reviewMatches = (submissionId: Id<'calendarSubmissions'> | undefined) =>
    !!review && !!submissionId && review.submissionId === submissionId;
  const reviewCurrent = () =>
    reviewIsCurrent(review, row.version, {
      identity: compatibility.identity,
      rulesetVersion: rulesetVersion(record.state),
    });
  const scope = { calendarId: row._id, campusId: row.campusId, version: row.version };
  let submitted = { content, version: row.version };
  // Confirmed with the decision, in the same transaction: a refused decision confirms nothing.
  if (
    request.reassessed &&
    review &&
    reviewEditable(status) &&
    (request.action === 'conclude' || request.action === 'return')
  ) {
    if (request.reviewRevision !== undefined && request.reviewRevision !== review.revision)
      fail(
        'O parecer mudou em outra sessão. Atualize e confira antes de confirmar a reavaliação.',
        409,
      );
    review = await confirmReassessment(ctx, user, loaded, review);
  }

  // What the audit keeps of a return: the note, or the criteria that stood in for it.
  let returnDetails: string | undefined;
  switch (request.action) {
    case 'submit': {
      if (request.version !== undefined && request.version !== row.version)
        fail('Há versão mais recente. Reabra o calendário antes de enviar.', 409);
      if (!row.courses.trim()) fail(missingCoursesIssue, 409);
      // Checked on the base the editor shows and the submission records, not the saved copy.
      const refusal = submitRefusal(contentIssues(record.state, compatibility.snapshot.events));
      if (refusal) fail(refusal, 409);
      // A tab opened before the identity left out rules and documents computes another one.
      if (request.baseIdentity === undefined || !request.baseIdentity.startsWith('base-v3:'))
        fail('Atualize a aplicação recarregando a página antes de enviar.', 409);
      // Nobody submits dates they did not see. Nothing is written, and the editor already shows it.
      if (request.baseIdentity !== compatibility.identity)
        fail(
          'A base institucional mudou enquanto você preenchia. Confira o calendário e envie novamente.',
          409,
        );
      await assertLabel(ctx, row);
      submitted = await recordCurrentBase(ctx, user, loaded);
      scope.version = submitted.version;
      const campus = await campusName(ctx, row);
      // A restored draft still answers its last return, which stays the comparison base.
      const answered =
        status === 'devolvido' ? row.currentSubmissionId : (await lastReturn(ctx, row._id))?._id;
      const copy = {
        calendarId: row._id,
        sequence: await nextSequence(ctx, row._id),
        submittedAt: now,
        submittedBy: actor(user),
        submittedFrom: status as 'rascunho' | 'devolvido',
        ...(answered ? { previousSubmissionId: answered } : {}),
        contentVersion: submitted.version,
        contentHash: contentHash(submitted.content),
        state: submitted.content.state,
        catalogueRevision: submitted.content.catalogueRevision,
        institutionalSnapshot: submitted.content.institutionalSnapshot,
        documentSnapshot: submitted.content.documentSnapshot,
        offerKinds: row.offerKinds,
        campusName: campus,
        decisions: [],
      };
      if (jsonBytes(copy) > maximumSubmissionBytes)
        fail(
          'O calendário ficou grande demais para ser enviado. Reduza a quantidade de eventos e tente novamente.',
        );
      patch.currentSubmissionId = await ctx.db.insert('calendarSubmissions', copy);
      break;
    }
    case 'withdraw': {
      await appendDecision(ctx, current!, { action: 'withdrawn', at: now, by: actor(user) });
      // A withdrawn submission is kept but never serves as a comparison base. A draft points to
      // no submission; a returned calendar points back to its returned one.
      patch.currentSubmissionId =
        current!.submittedFrom === 'devolvido' ? current!.previousSubmissionId : undefined;
      break;
    }
    case 'startReview':
      break;
    case 'return': {
      const note = request.note?.trim() ?? '';
      if (note.length > maximumNoteLength)
        fail(`A nota da devolução pode ter até ${maximumNoteLength} caracteres.`);
      const submission = await submissionRow(ctx, row.currentSubmissionId);
      // Read from the saved parecer, never from the request: the client only writes the note.
      const returnedCriteria = criteriaToReturn(reviewCriteriaFor(row.year), review, {
        submissionId: submission._id,
        rulesetVersion: rulesetVersion(record.state),
      });
      // The unmet criteria already say what to adjust; with none, only the note can.
      if (!note && !returnedCriteria.length) fail('Descreva o que o campus precisa ajustar.');
      const titles = `Critérios não atendidos: ${returnedCriteria.map((criterion) => criterion.title).join('; ')}`;
      returnDetails =
        note ||
        (titles.length > maximumNoteLength ? `${titles.slice(0, maximumNoteLength - 1)}…` : titles);
      // A review saved in an earlier round is never inherited by this return.
      const decision = {
        action: 'returned' as const,
        at: now,
        by: actor(user),
        ...(note ? { note } : {}),
        ...(reviewMatches(submission._id) ? { reviewRevision: review!.revision } : {}),
        ...(returnedCriteria.length ? { returnedCriteria } : {}),
      };
      if (
        jsonBytes(returnedCriteria) > maximumReturnedCriteriaBytes ||
        jsonBytes({ ...submission, decisions: [...submission.decisions, decision] }) >
          maximumSubmissionDocumentBytes
      )
        fail(
          'As observações dos critérios não atendidos ficaram longas demais para acompanhar a devolução. Encurte-as no parecer, salve e devolva de novo.',
        );
      await appendDecision(ctx, submission, decision);
      break;
    }
    case 'conclude':
    case 'reopen': {
      const submission = await submissionRow(ctx, row.currentSubmissionId);
      if (request.action === 'conclude') {
        const block = conclusionBlock({
          contentIssues: contentIssues(record.state, compatibility.snapshot.events).map(
            (issue) => issue.message,
          ),
          reviewCurrent: reviewMatches(submission._id) && reviewCurrent(),
          reassessmentToConfirm: !!review && !stampsCurrent(review, loaded),
          criteria: reviewCriteriaFor(row.year),
          entries: review?.entries ?? [],
        });
        if (block) fail(block, 409);
      }
      await appendDecision(ctx, submission, {
        action: request.action === 'conclude' ? 'concluded' : 'reopened',
        at: now,
        by: actor(user),
        ...(reviewMatches(submission._id) ? { reviewRevision: review!.revision } : {}),
      });
      break;
    }
    case 'publish': {
      const sei = domainRule(() => validSei(request.sei ?? ''));
      const submission = await submissionRow(ctx, row.currentSubmissionId);
      if (!reviewMatches(submission._id))
        fail('O parecer salvo não é deste envio. Reabra a revisão.', 409);
      if (!reviewCurrent()) fail(outdatedParecer(review!, row, record.state), 409);
      if (
        row.version !== submission.contentVersion ||
        contentHash(content) !== submission.contentHash
      )
        fail('O conteúdo do calendário difere do envio revisado.', 409);
      if (!readiness.ready) fail('Resolva as pendências da conferência antes de publicar.', 409);
      await assertLabel(ctx, row);
      // The copy frozen now is the base and the rules it was approved under, which may be newer than
      // those of the submission. It is written after the content check, and the version stays: the
      // campus's content is the one reviewed, and the parecer keeps answering it.
      await ctx.db.patch(content._id, {
        state: clean({ ...content.state, rulesetVersion: compatibility.snapshot.rulesetVersion }),
        catalogueRevision: compatibility.snapshot.revision,
        institutionalSnapshot: clean(
          compatibility.snapshot.events,
        ) as Doc<'calendarContents'>['institutionalSnapshot'],
      });
      // Read now: the calendars in force may have changed since the submission.
      const replaced = await publicationTargets(ctx, row, request.replaces ?? []);
      for (const other of replaced) {
        await ctx.db.patch(other._id, {
          status: 'arquivado',
          statusRevision: other.statusRevision + 1,
          statusAt: now,
          archivedAt: now,
          supersededBy: row._id,
        });
        await appendAudit(
          ctx,
          user,
          transitionAudit.archive,
          { type: 'calendar', id: other._id },
          {
            calendarId: other._id,
            campusId: other.campusId,
            version: other.version,
            details: `Substituído por ${row._id}`,
          },
        );
      }
      await appendDecision(ctx, submission, {
        action: 'published',
        at: now,
        by: actor(user),
        reviewRevision: review!.revision,
      });
      Object.assign(patch, {
        seiProcess: sei,
        publishedAt: now,
        publishedBy: user.id,
        publishedSubmissionId: submission._id,
      });
      break;
    }
    case 'archive':
      patch.archivedAt = now;
      break;
    case 'reinstate': {
      const blocker = await reinstateBlocker(ctx, row);
      if (blocker)
        fail(
          `${calendarName(blocker.year, await campusName(ctx, row), blocker.label)} está vigente no lugar deste calendário.`,
          409,
        );
      await assertLabel(ctx, row, row.label, { required: false });
      patch.archivedAt = undefined;
      patch.supersededBy = undefined;
      break;
    }
  }
  await ctx.db.patch(row._id, patch);
  await appendAudit(
    ctx,
    user,
    transitionAudit[request.action],
    { type: 'calendar', id: row._id },
    {
      ...scope,
      ...(request.action === 'return' ? { details: returnDetails } : {}),
      ...(request.action === 'publish' ? { details: patch.seiProcess } : {}),
    },
  );
  return { status: next, statusRevision: statusRevision + 1 };
}
