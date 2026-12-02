import type { reviews } from '../../shared/convex/reviews.ts';
import type { ReturnedCriterion } from '#src/domain/reviews/returned-criteria.ts';
import { updateConclusion } from '#src/domain/reviews/conclusion.ts';
import { reviewNorm } from '#src/domain/reviews/citation.ts';
import { assessed, carryOver } from '#src/domain/reviews/carry-over.ts';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { reviewStampsCurrent } from '#src/domain/calendar/base.ts';
import { rulesetChangesBetween } from '#src/domain/policies/registry.ts';
import { mergeReassessment, type Reassessment } from '#src/domain/reviews/reassessment.ts';
export type ReviewSupport = Awaited<ReturnType<typeof reviews.get>>;
export type ReviewEntry = Parameters<typeof reviews.save>[1]['entries'][number];
export type ReviewDocument = Awaited<ReturnType<typeof reviews.export>>;
export type ReviewDraft = ReturnType<typeof initialDraft>;

/** The calendar's name already carries its campus unless someone renamed it without one. */
export const reviewTitle = ({ name, campus }: ReviewSupport['calendar']) =>
  name.includes(campus) ? name : `${campus} · ${name}`;

const listed = (items: readonly string[]) =>
  new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(items);

/**
 * The criteria an editable parecer must assess again because the rules changed since it was saved:
 * `null` when none did, or when the parecer can no longer change, since consulting it shows what was
 * saved, as the export does. The server decides which ones, so a client with an older history
 * never reopens the wrong criteria.
 */
export const reopenedOnOpening = (opened: ReviewSupport) =>
  opened.review && reviewEditable(opened.status) ? opened.reopenedCriteria : null;

/** The return a resubmission answers: which submission it was and the unmet criteria it carried. */
export interface ReturnedRound {
  submissionId: string;
  sequence: number;
  criteria: readonly ReturnedCriterion[];
}

/** `regras v16`, or the parecer saved before rules carried a version. */
export const rulesLabel = (version: string | undefined) => {
  const number = version?.match(/-(v\d+)$/)?.[1];
  return number ? `regras ${number}` : 'regras sem versão registrada';
};

export type { Reassessment };

/**
 * What new rules reopened in the opened parecer and what it said before about each of those
 * criteria, as read-only context next to the new assessment: those the rules adopted since it was
 * saved reopen now, joined to the reassessment the saved parecer already carries, which the server
 * keeps through its saves while it answers the same submission. `null` when nothing was reopened
 * or the parecer can no longer change.
 */
export function reassessmentOnOpening(opened: ReviewSupport): Reassessment<ReviewEntry> | null {
  if (!opened.review || !reviewEditable(opened.status)) return null;
  const reassessment = mergeReassessment(opened.review, opened.reopenedCriteria);
  return reassessment && (reassessment.reopened === 'all' || reassessment.reopened.length)
    ? reassessment
    : null;
}

/**
 * The notice of a reassessment under the current rules, while the parecer carries it. Before the
 * rules are current, the summary tells it.
 */
export function reassessmentNotice(
  criteria: ReviewSupport['criteria'],
  reassessment: Reassessment<ReviewEntry>,
) {
  const since = `As regras mudaram depois da avaliação anterior, feita com ${rulesLabel(reassessment.rulesetVersion)}`;
  const context = 'como referência.';
  if (reassessment.reopened === 'all')
    return `${since}: todos os critérios voltaram a “A avaliar”. A avaliação anterior aparece em cada um ${context}`;
  const reopened = reassessment.reopened;
  const titles = criteria
    .filter((criterion) => reopened.includes(criterion.id))
    .map((criterion) => `“${criterion.title}”`);
  return titles.length === 1
    ? `${since}: o critério ${titles[0]} voltou a “A avaliar”. A avaliação anterior aparece no critério ${context}`
    : `${since}: os critérios ${listed(titles)} voltaram a “A avaliar”. A avaliação anterior aparece em cada um ${context}`;
}

/**
 * What the saved parecer became, from what was sent and the revision the save returned, when
 * reading it back fails: the save went through, so the next one must go against that revision.
 */
export function assumeSaved(
  base: ReviewSupport,
  sent: Pick<
    ReviewDraft,
    'entries' | 'conclusion' | 'processNumber' | 'applicableNorm' | 'reassessment'
  >,
  revision: number,
): ReviewSupport | null {
  if (!base.review) return null;
  // As the server, a parecer of another calendar, base or submission keeps its stamps until the
  // reassessment is confirmed.
  const kept = calendarChanged(base);
  return {
    ...base,
    review: {
      ...base.review,
      revision,
      ...(kept
        ? {}
        : {
            submissionId: base.submission?.id,
            calendarVersion: base.calendar.version,
            catalogueRevision: base.catalogueRevision,
            baseIdentity: base.baseIdentity,
          }),
      rulesetVersion: base.rulesetVersion,
      entries: sent.entries,
      conclusion: sent.conclusion,
      processNumber: sent.processNumber,
      applicableNorm: sent.applicableNorm,
      ...(sent.reassessment ? { reassessment: sent.reassessment } : {}),
    },
    reopenedCriteria: null,
    stale: kept,
  };
}

/**
 * How the rules adopted since the saved parecer reached its criteria: `null` when they did not
 * change, `all` when every criterion went back to the reviewer, otherwise the titles of the
 * criteria they reopened. `versions` names the versions that reopened them, when the parecer
 * recorded its own.
 */
export function rulesChange(opened: ReviewSupport) {
  const reopened = opened.review ? opened.reopenedCriteria : null;
  if (reopened === null) return null;
  const versions = opened.review?.rulesetVersion
    ? rulesetChangesBetween(opened.review.rulesetVersion, opened.rulesetVersion)
        .filter((change) => change.effect === 'tightens' || change.effect === 'establishes')
        .flatMap((change) => change.version.match(/-(v\d+)$/)?.[1] ?? [])
    : [];
  return {
    titles:
      reopened === 'all'
        ? ('all' as const)
        : opened.criteria
            .filter((criterion) => reopened.includes(criterion.id))
            .map((criterion) => `“${criterion.title}”`),
    versions,
  };
}

/** Whether the calendar, its base or its submission changed since the saved parecer, rules aside. */
export function calendarChanged(opened: ReviewSupport) {
  const { review } = opened;
  return (
    !!review &&
    (review.submissionId !== opened.submission?.id ||
      !reviewStampsCurrent(review, opened.calendar.version, {
        revision: opened.catalogueRevision,
        identity: opened.baseIdentity,
      }))
  );
}

/**
 * Whether what keeps the saved parecer outdated is only for the reviewer to confirm: the calendar,
 * its base or its submission changed, or new rules reopened none of its criteria. Criteria the
 * rules reopened are assessed first, and saving them adopts the rules.
 */
export function reassessmentToConfirm(opened: ReviewSupport) {
  const reopened = opened.reopenedCriteria;
  return (
    !!opened.review &&
    opened.stale &&
    reviewEditable(opened.status) &&
    (reopened === null || (reopened !== 'all' && !reopened.length))
  );
}

/** What the reviewer states on confirming the reassessment. */
export const reassessmentStatement =
  'O calendário mudou desde a sua avaliação. Confirmo que reavaliei os critérios.';

/** Why the saved parecer is outdated, in the summary's notice. */
export function staleReason(opened: ReviewSupport) {
  const change = rulesChange(opened);
  const editable = reviewEditable(opened.status);
  const changed = calendarChanged(opened);
  const calendar =
    opened.review && opened.review.submissionId !== opened.submission?.id
      ? 'o parecer salvo é de um envio anterior do calendário.'
      : 'o calendário ou a base institucional mudou depois do último registro.';
  const confirm =
    'Reavalie os critérios e confirme a reavaliação em “Confirmo que reavaliei” ou ao concluir ou devolver: até lá, o parecer salvo não vale para a situação atual.';
  if (!change) return `Revisão desatualizada: ${calendar}${editable ? ` ${confirm}` : ''}`;
  const since = `as regras mudaram depois do último registro${change.versions.length ? ` (${listed(change.versions)})` : ''}`;
  const { titles } = change;
  const criteria =
    titles === 'all'
      ? 'todos os critérios'
      : titles.length === 1
        ? `o critério ${titles[0]}`
        : `os critérios ${listed(titles)}`;
  const rules = !editable
    ? `${since}, alcançando ${criteria}; o parecer mostra o que foi salvo.`
    : titles === 'all'
      ? `${since}: todos os critérios voltaram a “A avaliar”. A avaliação anterior aparece em cada um como referência.`
      : titles.length === 0
        ? `${since}, sem alcançar os critérios desta revisão: as avaliações foram mantidas.`
        : `${since}: ${criteria} ${titles.length === 1 ? 'voltou' : 'voltaram'} a “A avaliar”, e os demais foram mantidos. A avaliação anterior aparece ${titles.length === 1 ? 'no critério' : 'em cada um'} como referência.`;
  const next = !editable
    ? ''
    : titles !== 'all' && !titles.length
      ? confirm
      : `Avalie ${titles === 'all' || titles.length > 1 ? 'os critérios reabertos' : 'o critério reaberto'}: o parecer é salvo sozinho.${changed ? ' Depois, confirme a reavaliação em “Confirmo que reavaliei” ou ao concluir ou devolver.' : ''}`;
  return [`Revisão desatualizada: ${rules}`, changed ? `Além disso, ${calendar}` : '', next]
    .filter(Boolean)
    .join(' ');
}

/**
 * `round` renews the filtered list of criteria; see `ReviewFormView`. `kept` is the reassessment
 * of the draft this one follows after a save, when the parecer saved no longer tells it.
 */
export function initialDraft(
  opened: ReviewSupport,
  round = 0,
  kept: Reassessment<ReviewEntry> | null = null,
) {
  const editable = reviewEditable(opened.status);
  const reopened = reopenedOnOpening(opened);
  const entries = carryOver(opened.criteria, opened.review?.entries ?? [], reopened).map(
    ({ id, outcome, saved }) =>
      // A reopened criterion starts over: its observation was about the previous rule, so it stays
      // beside the criterion as context instead of going out unchanged in the new parecer.
      outcome === 'reopened' || !saved
        ? { id, status: 'PENDENTE' as const, notes: '', reviewed: false }
        : {
            id,
            // A suggestion saved without an assessment goes back to the reviewer; consulting a
            // parecer that can no longer change shows what was saved, as the export does.
            status: saved.reviewed || !editable ? saved.status : ('PENDENTE' as const),
            notes: saved.notes,
            reviewed: assessed(saved),
          },
  );
  const saved = opened.review?.conclusion || opened.initialConclusion;
  // The saved conclusion stays; only its closing follows the assessments the rules reopened.
  const conclusion =
    opened.review && reopened === null
      ? saved
      : updateConclusion(
          saved,
          opened.criteria,
          entries,
          reviewNorm(opened.calendar.year, opened.source.norm),
        );
  return {
    opened,
    entries,
    conclusion,
    processNumber: opened.review?.processNumber || '',
    applicableNorm:
      opened.review?.applicableNorm || reviewNorm(opened.calendar.year, opened.source.norm),
    reassessment: reassessmentOnOpening(opened) ?? kept,
    changed: {} as Record<string, boolean>,
    round,
    /**
     * Whether the reviewer changed something since the parecer was opened or saved. Opening never
     * counts: what it recalculates, such as the conclusion's closing, is saved with the first edit.
     */
    dirty: false,
    /**
     * Whether the changes were kept while the parecer was read only, as when a colleague held it:
     * they are saved again only after a new edit or after the reviewer assumes the parecer, never
     * just because it became editable.
     */
    held: false,
  };
}

/**
 * The draft edited while a save ran, taking in the parecer that save created. When the rules
 * changed meanwhile, the criteria they reopened since that save start over, as on opening, and
 * the others keep what the reviewer typed.
 */
export function adoptWithEdits(current: ReviewDraft, updated: ReviewSupport): ReviewDraft {
  const reopened = reopenedOnOpening(updated);
  const reassessment = reassessmentOnOpening(updated) ?? current.reassessment;
  if (reopened === null) return { ...current, opened: updated, reassessment };
  const entries = carryOver(updated.criteria, current.entries, reopened).map(
    ({ id, outcome, saved }) =>
      outcome === 'reopened' || !saved
        ? { id, status: 'PENDENTE' as const, notes: '', reviewed: false }
        : saved,
  );
  return {
    ...current,
    opened: updated,
    entries,
    conclusion:
      reopened === null
        ? current.conclusion
        : updateConclusion(
            current.conclusion,
            updated.criteria,
            entries,
            reviewNorm(updated.calendar.year, updated.source.norm),
          ),
    reassessment,
  };
}
