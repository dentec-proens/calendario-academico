import { useState, type RefObject } from 'react';
import { Popover } from '@base-ui/react/popover';
import { X } from 'lucide-react';
import { weekdayRange } from '#src/domain/date-labels.ts';
import { CategoryMark } from '../../components/ui/CategoryMark.tsx';
import { dateLabel, originLabel, roleLabels, type ReviewDate } from './calendar-dates.ts';

import './review-date-card.css';

/** What the card shows: a date, previewed by the pointer or pinned by choosing it. */
export interface DateCard {
  date: ReviewDate;
  /** The piece of the strip the card hangs from: the one under the pointer, or the one chosen. */
  anchor: HTMLElement;
  pinned: boolean;
}

/** How a card goes away: the reasons of the popover, named for the calendar that decides. */
export type Dismissal = 'escape' | 'close' | 'outside';

interface Props {
  card: DateCard | null;
  /** Where the card is drawn: after the grid, so the Tab key goes from the strip into the card. */
  container: RefObject<HTMLElement | null>;
  /** The criterion open in the list. */
  open: string | null;
  /** The criteria of the list by id, with their titles. */
  criteria: ReadonlyMap<string, { title: string }>;
  onAsk: (criterion: string) => void;
  /** The card asks to go away; `target` is what was pressed instead, if anything. */
  onDismiss: (how: Dismissal, target: EventTarget | null) => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

export const DATE_CARD_ID = 'review-date-card';
const reasons: Partial<Record<string, Dismissal>> = {
  'escape-key': 'escape',
  'close-watcher': 'escape',
  'outside-press': 'outside',
};

/**
 * The details of a date of the calendar in one card hung from its strip. Previewed, it is a
 * summary the pointer can rest on, left out of the accessibility tree since the strip's own name
 * says the same; pinned, it adds what can be done from it: open another criterion the date
 * serves, or close it.
 *
 * One controlled popover serves every strip: the calendar decides when it shows and over which
 * piece, and what each way of dismissing it means. It never takes the focus nor gives it back by
 * itself, since the strip keeps it, and it is a group, not a dialog: it blocks nothing, the update
 * of the application included.
 */
export default function ReviewDateCard({
  card,
  container,
  open,
  criteria,
  onAsk,
  onDismiss,
  onPointerEnter,
  onPointerLeave,
}: Props) {
  // While it fades out, the card keeps telling the date it told.
  const [last, setLast] = useState(card);
  if (card && card !== last) setLast(card);
  const shown = card ?? last;
  if (!shown) return null;
  const { date, pinned } = shown;
  const titleOf = (id: string) => criteria.get(id)?.title ?? id;
  return (
    <Popover.Root
      open={card !== null}
      modal={false}
      onOpenChange={(next, details) => {
        // A pinned card stays while the keyboard goes on past it: only a press, Esc or its own
        // button dismiss it, as a choice of another date moves it.
        if (next || details.reason === 'focus-out') return;
        onDismiss(reasons[details.reason] ?? 'close', details.event.target);
      }}
    >
      <Popover.Portal container={container}>
        <Popover.Positioner
          className="review-date-card"
          anchor={shown.anchor}
          positionMethod="fixed"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionBoundary={shown.anchor.closest('.review-calendar__weeks') ?? undefined}
          collisionPadding={6}
          onFocus={(event) => {
            // Past the card, Base UI's last focus guard hands the Tab key on to the popup's
            // trigger, which this card, shared by every strip, has not, and the focus stays on
            // the guard: the card hands it on to what follows it in the page. Coming back from
            // there, Base UI leads the focus into the card by itself.
            const slot = container.current;
            const guard = event.target;
            const from = event.relatedTarget;
            if (!slot || guard !== event.currentTarget.lastElementChild) return;
            if (document.activeElement !== guard) return;
            if (from && !slot.contains(from) && slot.compareDocumentPosition(from) & FOLLOWING)
              return;
            tabbableAfter(slot)?.focus();
          }}
        >
          <Popover.Popup
            id={DATE_CARD_ID}
            className="review-date-card__popup"
            role="group"
            aria-labelledby={pinned ? `${DATE_CARD_ID}-name` : undefined}
            aria-hidden={pinned ? undefined : true}
            initialFocus={false}
            finalFocus={false}
            data-pinned={pinned || undefined}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
          >
            <p className="review-date-card__name" id={`${DATE_CARD_ID}-name`}>
              {dateLabel(date)}
            </p>
            <p className="review-date-card__when">{weekdayRange(date)}</p>
            <p>{date.offers.length ? date.offers.join(', ') : 'Todas as ofertas'}</p>
            {/* The colour it has on the printed calendar, to match one with the other. */}
            {date.category ? (
              <p>
                <CategoryMark event={{ category: date.category }} withLabel />
              </p>
            ) : null}
            <p>
              {originLabel(date)}
              {date.internal ? ' · Data interna (art. 18)' : null}
            </p>
            {date.criteria.length ? (
              <ul className="review-date-card__criteria" aria-label="Critérios">
                {date.criteria.map((link) => {
                  const current = link.id === open;
                  return (
                    <li key={link.id}>
                      {/* The open criterion stays a button, inert, so the focus is not lost on it. */}
                      {pinned ? (
                        <button
                          type="button"
                          aria-current={current ? 'true' : undefined}
                          aria-disabled={current || undefined}
                          onClick={() => {
                            if (!current) onAsk(link.id);
                          }}
                        >
                          {titleOf(link.id)}
                        </button>
                      ) : (
                        <b>{titleOf(link.id)}</b>
                      )}{' '}
                      <span>
                        {roleLabels[link.as]}
                        {current ? ' · aberto' : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>Nenhum critério lê esta data</p>
            )}
            {pinned ? (
              <button
                type="button"
                className="review-date-card__close"
                aria-label="Fechar o cartão da data"
                onClick={() => onDismiss('close', null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
const tabbable =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/** The first control after `element` that the Tab key stops at, Base UI's focus guards apart. */
function tabbableAfter(element: Element) {
  return [...document.querySelectorAll<HTMLElement>(tabbable)].find(
    (candidate) =>
      element.compareDocumentPosition(candidate) & FOLLOWING &&
      !element.contains(candidate) &&
      candidate.tabIndex >= 0 &&
      !candidate.hasAttribute('data-base-ui-focus-guard') &&
      candidate.checkVisibility(),
  );
}
