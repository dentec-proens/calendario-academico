import { equivalentRulesets } from '../policies/registry.ts';

/**
 * What a return tells the campus about one unmet criterion. It is a copy because the campus cannot
 * read the parecer: only the name and the observation, never who assessed it or in which revision.
 */
export interface ReturnedCriterion {
  criterionId: string;
  title: string;
  note?: string;
}

interface SavedReview {
  entries: readonly { id: string; status: string; notes: string; reviewed: boolean }[];
  rulesetVersion?: string;
  submissionId?: string;
}

/**
 * The criteria of the saved parecer that a return carries. A review of another submission or of
 * rules that reopened it says nothing about this round, and a suggestion saved without an
 * assessment is not the reviewer's finding: the form shows neither as "Não atendido".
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
    if (!entry?.reviewed || entry.status !== 'NAO_ATENDIDO') return [];
    const note = entry.notes.trim();
    return [{ criterionId: id, title, ...(note ? { note } : {}) }];
  });
}
