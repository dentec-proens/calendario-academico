import { assessed, type SavedEntry } from './carry-over.ts';

/** A saved assessment kept as context for a reopened criterion, with the rules it was made under. */
export type PreviousEntry<E extends SavedEntry = SavedEntry> = E & { rulesetVersion?: string };

/**
 * The reassessment a parecer carries after new rules reopened some of its criteria: which ones,
 * the rules it was assessed under before the first of those changes, and what it said about each
 * reopened criterion before, shown as read-only context. It stays while the parecer answers the
 * same submission, through every save, so neither a reload nor the last reassessed criterion takes
 * the reference away.
 */
export interface Reassessment<E extends SavedEntry = SavedEntry> {
  reopened: 'all' | string[];
  rulesetVersion?: string;
  previous: PreviousEntry<E>[];
}

/**
 * The reassessment after the rules reopened `fresh` since `review` was saved (`null` when they did
 * not), joined to the one `review` already carried, if `carried`. A criterion reopened again keeps
 * its oldest reference while still pending; once reassessed, the reassessment becomes its
 * reference. Only an assessment or an observation is worth showing as a reference.
 */
export function mergeReassessment<E extends SavedEntry>(
  review: {
    entries: readonly E[];
    rulesetVersion?: string;
    reassessment?: Reassessment<E>;
  },
  fresh: 'all' | readonly string[] | null,
  carried = true,
): Reassessment<E> | undefined {
  const kept = carried ? review.reassessment : undefined;
  if (!fresh || (fresh !== 'all' && !fresh.length)) return kept;
  const reopened =
    fresh === 'all' || kept?.reopened === 'all'
      ? ('all' as const)
      : [...new Set([...(kept?.reopened ?? []), ...fresh])];
  const previous = new Map((kept?.previous ?? []).map((entry) => [entry.id, entry]));
  for (const saved of review.entries) {
    if (fresh !== 'all' && !fresh.includes(saved.id)) continue;
    if (assessed(saved) || (!previous.has(saved.id) && saved.notes.trim()))
      previous.set(saved.id, {
        ...saved,
        ...(review.rulesetVersion ? { rulesetVersion: review.rulesetVersion } : {}),
      });
  }
  const rulesetVersion = kept ? kept.rulesetVersion : review.rulesetVersion;
  return {
    reopened,
    ...(rulesetVersion ? { rulesetVersion } : {}),
    previous: [...previous.values()],
  };
}

/** The criteria a reassessment reopened that the entries have not assessed yet. */
export function pendingReassessment(
  criteria: readonly { id: string }[],
  entries: readonly SavedEntry[],
  reopened: 'all' | readonly string[],
) {
  return criteria.filter(
    ({ id }) =>
      (reopened === 'all' || reopened.includes(id)) &&
      !assessed(entries.find((entry) => entry.id === id) ?? null),
  );
}

/**
 * What of a reassessment goes on to a new submission: only the criteria still to assess, with
 * their references, since a reassessed one already answers the new round. `undefined` when none.
 */
export function pendingPart<E extends SavedEntry>(
  reassessment: Reassessment<E> | undefined,
  criteria: readonly { id: string }[],
  entries: readonly SavedEntry[],
): Reassessment<E> | undefined {
  if (!reassessment) return undefined;
  const pending = pendingReassessment(criteria, entries, reassessment.reopened).map(
    (criterion) => criterion.id,
  );
  if (!pending.length) return undefined;
  return {
    ...reassessment,
    reopened: pending,
    previous: reassessment.previous.filter((entry) => pending.includes(entry.id)),
  };
}
