import { equivalentRulesets } from '../policies/registry.ts';

export type ReturnedCriterionStatus = 'NAO_ATENDIDO' | 'PENDENTE' | 'ATENDIDO' | 'NAO_APLICAVEL';

/**
 * What a return tells the campus about one criterion: either an unmet criterion or any criterion
 * carrying an observation from the reviewer. It is a copy because the campus cannot read the
 * parecer: only the name, status and observation, never who assessed it or in which revision.
 */
export interface ReturnedCriterion {
  criterionId: string;
  title: string;
  note?: string;
  /** Absent in returns recorded before observations on other statuses were carried: those were all unmet. */
  status?: ReturnedCriterionStatus;
}

interface SavedReview {
  entries: readonly { id: string; status: string; notes: string; reviewed: boolean }[];
  rulesetVersion?: string;
  submissionId?: string;
}

/** Whether a returned criterion requires a mandatory adjustment (assessed as "Não atendido"). */
export function isAdjustmentCriterion(criterion: Pick<ReturnedCriterion, 'status'>): boolean {
  return !criterion.status || criterion.status === 'NAO_ATENDIDO';
}

/** Splits returned criteria into mandatory adjustments and clarification observations, keeping order. */
export function groupReturnedCriteria<T extends Pick<ReturnedCriterion, 'status'>>(
  criteria: readonly T[],
): { adjustments: T[]; clarifications: T[] } {
  const adjustments: T[] = [];
  const clarifications: T[] = [];
  for (const item of criteria) {
    if (isAdjustmentCriterion(item)) adjustments.push(item);
    else clarifications.push(item);
  }
  return { adjustments, clarifications };
}

function normalizeStatus(status: string, reviewed: boolean): ReturnedCriterionStatus {
  if (!reviewed) return 'PENDENTE';
  if (status === 'NAO_ATENDIDO' || status === 'ATENDIDO' || status === 'NAO_APLICAVEL')
    return status;
  return 'PENDENTE';
}

/**
 * The criteria of the saved parecer that a return carries:
 * - every criterion assessed as "Não atendido" (with or without observation);
 * - any other criterion that carries an observation written by the reviewer, even if "A avaliar",
 *   "Atendido" or "Não aplicável".
 *
 * A review of another submission or of rules that reopened it says nothing about this round, and
 * an unassessed suggestion without notes is not a reviewer finding.
 */
export function criteriaToReturn(
  criteria: readonly { id: string; title: string }[],
  review: SavedReview | null | undefined,
  current: { submissionId: string | undefined; rulesetVersion: string | undefined },
): ReturnedCriterion[] {
  if (!review || !current.submissionId || review.submissionId !== current.submissionId) return [];
  if (current.rulesetVersion && !equivalentRulesets(review.rulesetVersion, current.rulesetVersion))
    return [];
  return criteria.flatMap(({ id, title }) => {
    const entry = review.entries.find((item) => item.id === id);
    if (!entry) return [];
    const note = entry.notes.trim();
    const isUnmet = entry.reviewed && entry.status === 'NAO_ATENDIDO';
    if (!isUnmet && !note) return [];
    const status = normalizeStatus(entry.status, entry.reviewed);
    return [{ criterionId: id, title, status, ...(note ? { note } : {}) }];
  });
}
