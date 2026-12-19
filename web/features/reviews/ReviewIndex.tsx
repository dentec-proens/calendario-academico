/** The situations of the index, in the order a review moves through them. */
export const reviewFilterLabels = {
  PENDENTE: 'A avaliar',
  ATENDIDO: 'Atendido',
  NAO_ATENDIDO: 'Não atendido',
  NAO_APLICAVEL: 'Não aplicável',
} as const;
/** `returned` is not a situation: the criteria the last return carried, whatever they are now. */
export type ReviewFilter = 'all' | 'returned' | keyof typeof reviewFilterLabels;
export const reviewFilterLabel = (filter: Exclude<ReviewFilter, 'all'>) =>
  filter === 'returned' ? 'Devolvidos' : reviewFilterLabels[filter];

const filters = Object.keys(reviewFilterLabels) as (keyof typeof reviewFilterLabels)[];

/**
 * How the assessments stand, as the only score of the parecer and the way through a long list:
 * choosing a situation leaves only its criteria, right below. Only what asks for attention stands
 * out: an unmet criterion, and on a resubmission the criteria the return carried. Buttons rather
 * than radios, because arrows would refilter at every step. One row of chips of equal width, the
 * situation on the left and its count on the right, wrapping when the column is narrow.
 */
export default function ReviewIndex({
  total,
  counts,
  returned = 0,
  filter,
  onChange,
}: {
  total: number;
  counts: Record<string, number>;
  /** How many criteria the previous return carried; none on a first submission. */
  returned?: number;
  filter: ReviewFilter;
  onChange: (filter: ReviewFilter) => void;
}) {
  const item = (value: ReviewFilter, label: string, count: number) => (
    <button
      key={value}
      type="button"
      className="review-chip"
      data-review-filter={value}
      data-tone={
        count && (value === 'NAO_ATENDIDO' || value === 'returned') ? 'warning' : undefined
      }
      data-empty={count ? undefined : ''}
      aria-pressed={filter === value}
      onClick={() => onChange(value)}
    >
      <span>{label}</span> <strong>{count}</strong>
    </button>
  );
  return (
    <div
      id="review-index"
      className="review-chips"
      role="group"
      aria-label="Critérios por situação"
    >
      {item('all', 'Todos', total)}
      {filters.map((value) => item(value, reviewFilterLabels[value], counts[value] ?? 0))}
      {returned ? item('returned', reviewFilterLabel('returned'), returned) : null}
    </div>
  );
}
