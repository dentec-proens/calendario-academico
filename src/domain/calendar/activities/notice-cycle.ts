/**
 * Until the contraction of v16 (docs/plans/edital-sem-ciclo.md): the transfer notice became an
 * activity once per calendar, and dates stored before still carry the cycle in their link. Reading
 * drops it, and `dropNoticeCycles*` in `convex/migrations.ts` rewrites the stored dates.
 */
export function withoutNoticeCycle<T>(link: T): T {
  if (!link || typeof link !== 'object' || !('term' in link)) return link;
  const { term: _term, ...rest } = link as Record<string, unknown>;
  return rest.activityId === 'admission-notice' ? (rest as T) : link;
}
