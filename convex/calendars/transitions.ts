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
import {
  criteriaToReturn,
  groupReturnedCriteria,
} from '../../src/domain/reviews/returned-criteria';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { Member } from '../access/contracts';
import { appendAudit } from '../lib/audit';
import { resolveCampusYearSei, writeCampusYearSei } from '../lib/campusYears';
import { clean, domainRule, fail } from '../lib/shared';
import { equalValues } from '../../src/shared/equal';
import { campusName } from './model';
import { contentIssues, submitRefusal } from '../../src/domain/calendar/readiness';
import { baseRecord } from './record';
import { activeReviewer } from '../reviews/model';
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
  unpublishImpact,
} from './lifecycle';

export const transitionAudit: Record<LifecycleAction, string> = {
  submit: 'SUBMIT_CALENDAR',
  withdraw: 'WITHDRAW_CALENDAR',
  startReview: 'START_REVIEW',
  return: 'RETURN_CALENDAR',
  conclude: 'CONCLUDE_REVIEW',
  reopen: 'REOPEN_REVIEW',
  publish: 'PUBLISH_CALENDAR',
  unpublish: 'UNPUBLISH_CALENDAR',
  archive: 'ARCHIVE_CALENDAR',
  reinstate: 'REINSTATE_CALENDAR',
};

export interface TransitionRequest {
  id: Id<'calendars'>;
  from: CalendarStatus;
  statusRevision: number;
  action: LifecycleAction;
  version?: number;
  /** Ignored: tabs opened before a changed base stopped refusing a submission still send it. */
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

/** What the campus sent, apart from the rules in force then, which its content never stores. */
function withoutRules({ rulesetVersion: _rules, ...state }: Doc<'calendarSubmissions'>['state']) {
  return state;
}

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

  // What the audit keeps of a return (note or returned criteria) or an unpublish (note).
  let returnDetails: string | undefined;
  let unpublishDetails: string | undefined;
  let publishDetails: string | undefined;
  switch (request.action) {
    case 'submit': {
      if (request.version !== undefined && request.version !== row.version)
        fail('Há versão mais recente. Reabra o calendário antes de enviar.', 409);
      if (!row.courses.trim()) fail(missingCoursesIssue, 409);
      // Checked on the base and the rules in force, which the editor shows: a base that leaves no
      // pendency never refuses a submission, and the parecer is the one that reassesses it.
      const refusal = submitRefusal(contentIssues(record.state, compatibility.snapshot.events));
      if (refusal) fail(refusal, 409);
      await assertLabel(ctx, row);
      const campus = await campusName(ctx, row);
      // A restored draft still answers its last return, which stays the comparison base.
      const answered =
        status === 'devolvido' ? row.currentSubmissionId : (await lastReturn(ctx, row._id))?._id;
      // The submission keeps what it was made under, as a record for the comparison between
      // submissions; it never governs a transition. The calendar's content stays as the campus wrote it.
      const sent = {
        state: clean({ ...content.state, rulesetVersion: compatibility.snapshot.rulesetVersion }),
        catalogueRevision: compatibility.snapshot.revision,
        institutionalSnapshot: clean(
          compatibility.snapshot.events,
        ) as Doc<'calendarSubmissions'>['institutionalSnapshot'],
      };
      const copy = {
        calendarId: row._id,
        sequence: await nextSequence(ctx, row._id),
        submittedAt: now,
        submittedBy: actor(user),
        submittedFrom: status as 'rascunho' | 'devolvido',
        ...(answered ? { previousSubmissionId: answered } : {}),
        contentVersion: row.version,
        // Kept because the schema asks for it; the publication compares the content itself.
        contentHash: contentHash(sent),
        ...sent,
        offerKinds: row.offerKinds,
        campusName: campus,
        decisions: [],
      };
      if (jsonBytes(copy) > maximumSubmissionBytes)
        fail(
          'O calendário ficou grande demais para ser enviado. Reduza a quantidade de eventos e tente novamente.',
        );
      patch.currentSubmissionId = await ctx.db.insert('calendarSubmissions', copy);
      // On resubmission of a returned calendar, keep the holder only if still active; otherwise
      // fall back to the previous parecer's reviewer if active, or leave unassigned to redistribute.
      if (status === 'devolvido') {
        const currentHolder = row.assignee ? await activeReviewer(ctx, row.assignee) : null;
        if (!currentHolder) {
          const fromReview = review?.reviewer ? await activeReviewer(ctx, review.reviewer) : null;
          if (fromReview) patch.assignee = { ...fromReview, at: now };
          else if (row.assignee) patch.assignee = undefined;
        }
      }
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
      // The criteria with adjustments or observations already say what to address; with none, only the note can.
      if (!note && !returnedCriteria.length) fail('Descreva o que o campus precisa ajustar.');
      const { adjustments, clarifications } = groupReturnedCriteria(returnedCriteria);
      const summaryParts = [
        adjustments.length
          ? `Adequações necessárias: ${adjustments.map((criterion) => criterion.title).join('; ')}`
          : '',
        clarifications.length
          ? `Solicitações de esclarecimento: ${clarifications.map((criterion) => criterion.title).join('; ')}`
          : '',
      ].filter(Boolean);
      const titles = summaryParts.join(' · ');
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
          'As observações dos critérios ficaram longas demais para acompanhar a devolução. Encurte-as no parecer, salve e devolva de novo.',
        );
      await appendDecision(ctx, submission, decision);
      // Keep attribution on returned calendars coherent with who issued the return decision,
      // respecting any prior explicit release.
      if (!row.assignee) patch.assignee = { ...actor(user), at: now };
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
        if (block) fail(block.message, 409);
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
      // The campus's content, apart from the rules stamp: the submission records the rules it was
      // made under, and the content stores none.
      if (
        row.version !== submission.contentVersion ||
        !equalValues(content.state, withoutRules(submission.state))
      )
        fail('O conteúdo do calendário difere do envio revisado.', 409);
      if (!readiness.ready) fail('Resolva as pendências da conferência antes de publicar.', 409);
      await assertLabel(ctx, row);
      // The copy frozen now is the base and the rules it was approved under, which may be newer than
      // those of the submission. It is written after the content check, beside the campus's content,
      // which stays as reviewed: the version stays, and the parecer keeps answering it.
      await ctx.db.patch(content._id, {
        publication: {
          events: clean(
            compatibility.snapshot.events,
          ) as Doc<'calendarSubmissions'>['institutionalSnapshot'],
          catalogueRevision: compatibility.snapshot.revision,
          rulesetVersion: compatibility.snapshot.rulesetVersion,
        },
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
      const previousSei = await resolveCampusYearSei(ctx, row.campusId, row.year, row.seiProcess);
      await writeCampusYearSei(ctx, {
        campusId: row.campusId,
        year: row.year,
        seiProcess: sei,
        user,
      });
      publishDetails = previousSei && previousSei !== sei ? `${previousSei} → ${sei}` : sei;
      Object.assign(patch, {
        ...(row.seiProcess !== undefined ? { seiProcess: undefined } : {}),
        publishedAt: now,
        publishedBy: user.id,
        publishedSubmissionId: submission._id,
      });
      break;
    }
    case 'unpublish': {
      const note = request.note?.trim() ?? '';
      if (!note) fail('Informe o motivo para despublicar o calendário.');
      if (note.length > maximumNoteLength)
        fail(`O motivo para despublicar pode ter até ${maximumNoteLength} caracteres.`);
      const { blocker, trashedDerived, superseded } = await unpublishImpact(ctx, row);
      if (blocker)
        fail(
          `Não é possível despublicar porque já existe ${calendarName(blocker.year, await campusName(ctx, row), blocker.label)} criado como nova versão deste calendário.`,
          409,
        );
      const submission = await submissionRow(
        ctx,
        row.currentSubmissionId ?? row.publishedSubmissionId,
      );
      const decision = {
        action: 'unpublished' as const,
        at: now,
        by: actor(user),
        note,
      };
      if (
        jsonBytes({ ...submission, decisions: [...submission.decisions, decision] }) >
        maximumSubmissionDocumentBytes
      )
        fail('O histórico deste envio atingiu o limite de tamanho para registrar a despublicação.');
      await appendDecision(ctx, submission, decision);
      await ctx.db.patch(content._id, { publication: undefined });
      for (const other of trashedDerived) await ctx.db.patch(other._id, { derivedFrom: undefined });
      for (const other of superseded) await ctx.db.patch(other._id, { supersededBy: undefined });
      Object.assign(patch, {
        currentSubmissionId: submission._id,
        publishedAt: undefined,
        publishedBy: undefined,
        publishedSubmissionId: undefined,
      });
      unpublishDetails = note;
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
      ...(request.action === 'publish' ? { details: publishDetails ?? '' } : {}),
      ...(request.action === 'unpublish' ? { details: unpublishDetails } : {}),
    },
  );
  return { status: next, statusRevision: statusRevision + 1 };
}
