/** What a saved entry needs for its assessment to carry over. */
export interface SavedEntry {
  id: string;
  status: string;
  notes: string;
  reviewed: boolean;
}

/**
 * One current criterion of a reopened parecer: `kept` when the rules adopted since it was saved
 * leave the criterion as it was, so its saved entry still holds; `reopened` when they changed it,
 * so the saved entry is only context. `saved` is the entry the parecer holds for the criterion.
 */
export interface CarriedCriterion<E extends SavedEntry = SavedEntry> {
  id: string;
  outcome: 'kept' | 'reopened';
  saved: E | null;
}

/**
 * Splits the current criteria of a parecer between those whose saved entry still holds and those
 * the rules reopened. `reopened` is what `reopenedCriteria` returns, or `null` for rules
 * equivalent to the parecer's. Whether a kept entry counts as an assessment is the caller's:
 * a suggestion saved without one stays a suggestion.
 */
export function carryOver<E extends SavedEntry>(
  criteria: readonly { id: string }[],
  entries: readonly E[],
  reopened: 'all' | readonly string[] | null,
): CarriedCriterion<E>[] {
  return criteria.map(({ id }) => ({
    id,
    outcome: reopened === 'all' || reopened?.includes(id) ? 'reopened' : 'kept',
    saved: entries.find((entry) => entry.id === id) ?? null,
  }));
}

/** Whether an entry is the reviewer's assessment, not a suggestion or a pending criterion. */
export const assessed = (entry: SavedEntry | null) =>
  !!entry && entry.reviewed && entry.status !== 'PENDENTE';
