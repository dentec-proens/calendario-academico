import type { reviews } from '../../shared/convex/reviews.ts';
import { updateConclusion } from '#src/domain/reviews/conclusion.ts';
import { reviewNorm } from '#src/domain/reviews/citation.ts';
import { assessed, carryOver } from '#src/domain/reviews/carry-over.ts';
import { reviewEditable } from '#src/domain/calendar/lifecycle.ts';
import { reviewIsCurrent } from '#src/domain/calendar/base.ts';
import { rulesetChangesBetween } from '#src/domain/policies/registry.ts';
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

/** `regras v16`, or the parecer saved before rules carried a version. */
export const rulesLabel = (version: string | undefined) => {
  const number = version?.match(/-(v\d+)$/)?.[1];
  return number ? `regras ${number}` : 'regras sem versão registrada';
};

/**
 * What the rules reopened when the parecer was opened, and what the saved parecer said about each
 * of those criteria under the rules it was saved with (`rulesetVersion`), as read-only context next
 * to the new assessment. The draft keeps it through its saves, since saving the reassessment makes
 * the server forget it: it leaves only when the form adopts another version of the parecer, from
 * another session or by discarding the draft, or when the parecer is opened again after saving.
 */
export interface Reassessment {
  reopened: 'all' | readonly string[];
  previous: Record<string, ReviewEntry>;
  rulesetVersion: string | null;
}

/** The reassessment the opened parecer asks for, or `null` when the rules reopened nothing. */
export function reassessmentOnOpening(opened: ReviewSupport): Reassessment | null {
  const reopened = reopenedOnOpening(opened);
  if (!opened.review || reopened === null || (reopened !== 'all' && !reopened.length)) return null;
  const previous: Record<string, ReviewEntry> = {};
  for (const { id, outcome, saved } of carryOver(opened.criteria, opened.review.entries, reopened))
    if (outcome === 'reopened' && saved && (assessed(saved) || saved.notes.trim()))
      previous[id] = saved;
  return { reopened, previous, rulesetVersion: opened.review.rulesetVersion ?? null };
}

/**
 * The notice of a reassessment already confirmed and saved, while the draft keeps its context.
 * Before that, the summary tells it.
 */
export function reassessmentNotice(
  criteria: ReviewSupport['criteria'],
  reassessment: Reassessment,
) {
  const since = `As regras mudaram depois da avaliação anterior, feita com ${rulesLabel(reassessment.rulesetVersion ?? undefined)}`;
  const context = 'como referência enquanto o parecer estiver aberto.';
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
  sent: Pick<ReviewDraft, 'entries' | 'conclusion' | 'processNumber' | 'applicableNorm'>,
  revision: number,
): ReviewSupport | null {
  if (!base.review) return null;
  return {
    ...base,
    review: {
      ...base.review,
      revision,
      submissionId: base.submission?.id,
      calendarVersion: base.calendar.version,
      catalogueRevision: base.catalogueRevision,
      baseIdentity: base.baseIdentity,
      rulesetVersion: base.rulesetVersion,
      entries: sent.entries,
      conclusion: sent.conclusion,
      processNumber: sent.processNumber,
      applicableNorm: sent.applicableNorm,
    },
    reopenedCriteria: null,
    stale: false,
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
      !reviewIsCurrent(
        { ...review, rulesetVersion: opened.rulesetVersion },
        opened.calendar.version,
        {
          revision: opened.catalogueRevision,
          identity: opened.baseIdentity,
          rulesetVersion: opened.rulesetVersion,
        },
      ))
  );
}

/** Why the saved parecer is outdated, in the summary's notice. */
export function staleReason(opened: ReviewSupport) {
  const change = rulesChange(opened);
  const editable = reviewEditable(opened.status);
  const calendar = 'o calendário ou a base institucional mudou depois do último registro.';
  if (!change)
    return `Revisão desatualizada: ${calendar}${editable ? ' Reavalie os critérios e salve o parecer de novo.' : ''}`;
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
  return [
    `Revisão desatualizada: ${rules}`,
    calendarChanged(opened) ? `Além disso, ${calendar}` : '',
    editable ? 'Reavalie e marque a caixa de reavaliação, abaixo da conclusão.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What the reviewer confirms before a parecer saved under other rules or another version is saved again. */
export function acknowledgementLabel(opened: ReviewSupport) {
  const change = rulesChange(opened);
  const calendar = 'considerando a nova versão do calendário/base';
  if (!change) return `Reavaliei as conclusões anteriores ${calendar}.`;
  const { titles } = change;
  const rules =
    titles === 'all'
      ? 'Reavaliei todos os critérios pelas novas regras'
      : titles.length === 0
        ? 'Confirmo as avaliações anteriores pelas novas regras'
        : `Reavaliei pelas novas regras ${titles.length === 1 ? `o critério ${titles[0]}` : `os critérios ${listed(titles)}`} e confirmo os demais`;
  return `${rules}${calendarChanged(opened) ? `, ${calendar}` : ''}.`;
}

/**
 * `round` renews the filtered list of criteria; see `ReviewFormView`. `kept` is the reassessment
 * of the draft this one follows after a save, when the parecer saved no longer tells it.
 */
export function initialDraft(opened: ReviewSupport, round = 0, kept: Reassessment | null = null) {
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
    acknowledgeStale: false,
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
 * the others keep what the reviewer typed; the reassessment is confirmed again.
 */
export function adoptWithEdits(current: ReviewDraft, updated: ReviewSupport): ReviewDraft {
  if (!updated.stale) return { ...current, opened: updated };
  const reopened = reopenedOnOpening(updated);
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
    acknowledgeStale: false,
    reassessment: reassessmentOnOpening(updated) ?? current.reassessment,
  };
}
