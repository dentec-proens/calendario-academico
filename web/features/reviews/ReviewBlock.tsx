import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * One block of criteria, as a card: its header says how many criteria it holds and what still asks
 * for attention, and opens or closes the block. A block without a title (a list not grouped by the
 * norm) is always open, with no header to close it.
 */
export default function ReviewBlock({
  id,
  title,
  expanded,
  hidden,
  shown,
  unmet,
  toAssess,
  assessed,
  onToggle,
  children,
}: {
  id: string;
  title: string | null;
  expanded: boolean;
  /** No criterion of the block is in the filter. */
  hidden: boolean;
  /** How many of its criteria the filter shows. */
  shown: number;
  unmet: number;
  toAssess: number;
  /** Every criterion shown is assessed and none unmet: said only when the filter does not say it. */
  assessed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const itemsId = `review-criteria-items-${id}`;
  const open = !title || expanded;
  return (
    <section
      className="review-criteria-section"
      data-review-section={id}
      aria-labelledby={title ? `review-criteria-section-${id}` : undefined}
      hidden={hidden}
    >
      {title ? (
        <h4 className="review-criteria-section__heading">
          <button
            type="button"
            className="review-criteria-section__toggle"
            aria-expanded={open}
            aria-controls={itemsId}
            onClick={onToggle}
          >
            <ChevronRight className="review-criteria-section__chevron" size={14} aria-hidden />
            <span id={`review-criteria-section-${id}`} className="review-criteria-section__title">
              {title}
            </span>
            <span className="review-criteria-section__count" data-section-count>
              <span>
                {shown} {shown === 1 ? 'critério' : 'critérios'}
              </span>
              {unmet ? (
                <span className="review-criteria-section__pill" data-tone="danger">
                  {unmet} {unmet === 1 ? 'não atendido' : 'não atendidos'}
                </span>
              ) : null}
              {toAssess ? (
                <span className="review-criteria-section__pill">{toAssess} a avaliar</span>
              ) : null}
              {assessed ? (
                <span className="review-criteria-section__pill">
                  {shown === 1 ? 'avaliado' : 'avaliados'}
                </span>
              ) : null}
            </span>
          </button>
        </h4>
      ) : null}
      <ul id={itemsId} className="review-criteria-section__items" hidden={!open}>
        {children}
      </ul>
    </section>
  );
}
