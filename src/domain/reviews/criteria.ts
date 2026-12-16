import { policyFor } from '../policies/registry.ts';

export const reviewSourceFor = (year: number) => policyFor(year).review.source;
export const reviewCriteriaFor = (year: number) => policyFor(year).review.criteria;
export const reviewSectionsFor = (year: number) => policyFor(year).review.sections;

/**
 * Groups criteria into the policy's semantic sections for screen display, keeping any unmapped
 * criteria in a trailing fallback group. Without declared sections, returns one unheaded group.
 */
export function groupReviewCriteria<T extends { id: string }>(
  year: number,
  items: readonly T[],
): { id: string; title: string | null; items: T[] }[] {
  const sections = reviewSectionsFor(year);
  if (!sections?.length) return [{ id: 'all', title: null, items: [...items] }];
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const grouped: { id: string; title: string | null; items: T[] }[] = [];
  for (const section of sections) {
    const matched: T[] = [];
    for (const id of section.criteria) {
      const item = byId.get(id);
      if (!item || seen.has(id)) continue;
      seen.add(id);
      matched.push(item);
    }
    if (matched.length) grouped.push({ id: section.id, title: section.title, items: matched });
  }
  const remaining = items.filter((item) => !seen.has(item.id));
  if (remaining.length) grouped.push({ id: 'other', title: 'Outros critérios', items: remaining });
  return grouped;
}

export const reviewStatuses = ['PENDENTE', 'ATENDIDO', 'NAO_ATENDIDO', 'NAO_APLICAVEL'];

/** Where an entry stands: a suggestion saved without an assessment is still to be assessed. */
export const assessmentSituation = (entry: { status: string; reviewed: boolean }) =>
  entry.reviewed ? entry.status : 'PENDENTE';

/** How many entries stand in each status. */
export const assessmentCounts = (entries: readonly { status: string; reviewed: boolean }[]) =>
  entries.reduce<Record<string, number>>((total, entry) => {
    const status = assessmentSituation(entry);
    total[status] = (total[status] ?? 0) + 1;
    return total;
  }, {});
