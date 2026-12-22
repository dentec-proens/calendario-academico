import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
  type PointerEvent,
} from 'react';
import { ChevronDown, ChevronUp, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { monthName } from '#src/domain/date-labels.ts';
import { useMediaQuery } from '../../media.ts';
import ReviewDateCard, { DATE_CARD_ID, type DateCard, type Dismissal } from './ReviewDateCard.tsx';
import { calendarWeeks, monthOf, type WeekSegment } from './calendar-grid.ts';
import {
  BESIDE,
  calendarMonths,
  dateDescription,
  categoryColor,
  mainLink,
  monthHeading,
  monthShort,
  monthTitle,
  yearMarks,
  type ReviewDate,
} from './calendar-dates.ts';

import './review-calendar.css';

interface Props {
  year: number;
  dates: readonly ReviewDate[];
  /**
   * The criteria of the list, block by block. One that has only what a search by name finds
   * (`search`) shows those dates as its own; beside linked dates they are what may serve it.
   */
  sections: readonly {
    id: string;
    items: readonly { id: string; title: string; evidence: { kind: string } }[];
  }[];
  /** The criterion open in the list, whose dates stand out. */
  open: string | null;
  /**
   * Opens a criterion a date serves; `focus` asks the list to take the focus with it, when the
   * reviewer leaves the calendar for the criterion.
   */
  onOpen: (criterion: string, focus: boolean) => void;
  /** The window has room for the calendar in a column of its own, beside the list. */
  columns: boolean;
  /** The bench keeps whether the calendar shows, since the list takes the room it leaves. */
  shown: boolean;
  onToggle: () => void;
  /** Lets the list take the calendar to one of its dates. */
  ref?: Ref<ReviewCalendarHandle>;
}

export interface ReviewCalendarHandle {
  /**
   * Brings a date into view, chooses it and pins its card to it. Written in `criterion`, which the
   * list is about to open, the date is where the grid stays, not the first one of the criterion.
   */
  show: (key: string, criterion: string) => void;
}

const weekdays = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * The dates a criterion reads keep the upper lanes of each week, whatever criterion is open: a
 * strip never moves under the pointer when choosing it opens another criterion.
 */
const lanesFirst = (date: ReviewDate) => (date.criteria.length ? 0 : 1);

/** Where the grid goes once it is drawn and has a size: the week of a date, or of a month's 1st. */
type Reveal = { index: number } | { month: string };

/** How long the pointer rests on a strip before its card shows, and how long the card waits for it. */
const PREVIEW_DELAY = 400;
const PREVIEW_GRACE = 150;

/**
 * What a date is to the open criterion: its own, one that may serve it, or another date. `searched`
 * says the criterion only has what a search by name finds. An internal date the criterion reads may
 * serve it as one found by name does: it keeps its hatch and takes the same tie.
 */
function tieOf(date: ReviewDate, open: string | null, searched: boolean) {
  const link = date.criteria.find((item) => item.id === open);
  if (!link) return date.criteria.length ? 'other' : 'none';
  return link.as === 'evidence' || (link.as === 'hint' && searched) ? 'open' : 'maybe';
}

/**
 * The dates of the calendar beside the criteria, every week of it in one grid that scrolls inside
 * the panel, each date a strip across its days, marked by what it is to the open criterion; a
 * long date is drawn by its first and last days. The dates of the open criterion stand out
 * and come into view. The year bar at the foot shows where the open
 * criterion has dates and which months the grid shows, and takes the grid to a month.
 *
 * A date tells its details in a card hung from its strip: a preview while the mouse rests on it,
 * pinned when the reviewer chooses the date. Choosing also rings the date until another one is
 * chosen, and, beside the list, opens the criterion it mainly serves; narrow, the list is below
 * the calendar, and opening it would scroll the card away, so the card offers its criteria
 * instead.
 */
export default function ReviewCalendar({
  year,
  dates,
  sections,
  open,
  onOpen,
  columns,
  shown,
  onToggle,
  ref,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // The date whose card shows, and the piece of its strip the card hangs from.
  const [card, setCard] = useState<{ key: string; anchor: HTMLElement; pinned: boolean } | null>(
    null,
  );
  // What the last choice opened in the list, for who does not see the list change.
  const [announced, setAnnounced] = useState('');
  // Beside the list and in view along it, or above it: the same window in which the bench keeps
  // the calendar in place. On a short window the calendar scrolls away with the page, and opening
  // a criterion from it would take the reviewer from the card.
  const wide = useMediaQuery(BESIDE);
  // The date the keyboard is on, while it is inside the grid.
  const [focused, setFocused] = useState<number | null>(null);
  // A hidden calendar leaves no card behind, however it came to hide: by its button or by the
  // window, with the card already pinned or still waiting for the grid to stop.
  if (!shown && card) setCard(null);
  // The months whose weeks the grid shows now, as the year bar marks them.
  const [inView, setInView] = useState<readonly string[]>([]);

  const criteria = useMemo(
    () =>
      new Map(
        sections.flatMap((section) =>
          section.items.map(
            (item) =>
              [item.id, { title: item.title, search: item.evidence.kind === 'search' }] as const,
          ),
        ),
      ),
    [sections],
  );
  const titleOf = (criterion: string) => criteria.get(criterion)?.title ?? criterion;
  const indexOf = useMemo(() => new Map(dates.map((date, index) => [date.key, index])), [dates]);
  const months = useMemo(() => calendarMonths(year, dates), [year, dates]);
  const weeks = useMemo(() => calendarWeeks(months, dates, lanesFirst), [months, dates]);
  // A date is one control, on its first segment, or on its first day when it is drawn by its
  // limits; the rest of it only draws it, and answers the pointer the same way.
  const controls = new Set<string>();
  const drawnAt = weeks.map((week) =>
    week.segments.map((segment) => {
      const control = segment.edge !== 'end' && !controls.has(segment.item.key);
      if (control) controls.add(segment.item.key);
      return control;
    }),
  );
  // The dates the arrows go through, in the order of the year: every date the grid draws.
  const stops = dates.flatMap((date, index) => (controls.has(date.key) ? [index] : []));
  const shownIndex = (index: number | null) =>
    index !== null && dates[index] && controls.has(dates[index].key) ? index : null;

  // Where the open criterion starts on the calendar: its first date, of whatever kind.
  const first = open
    ? dates.findIndex((date) => date.criteria.some((link) => link.id === open))
    : -1;
  // While its card is pinned, the chosen date is the stop: Shift+Tab from the card comes back to it.
  const pinnedAt = card?.pinned ? shownIndex(indexOf.get(card.key) ?? null) : null;
  const tabStop = shownIndex(focused) ?? pinnedAt ?? shownIndex(first) ?? stops[0] ?? null;

  // The grid has a size only while it shows: not under another tab, nor closed on a narrow screen.
  const [laidOut, setLaidOut] = useState(false);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setLaidOut(box.clientHeight > 0));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // The year bar and the fixed month title follow the scroll.
  useEffect(() => {
    const box = scroller.current;
    if (!box || !laidOut) return;
    const showing = new Set<HTMLElement>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const week = entry.target as HTMLElement;
          if (entry.isIntersecting) showing.add(week);
          else showing.delete(week);
        }
        const now = [...new Set([...showing].map((week) => week.dataset.month!))].sort();
        setInView((before) => (before.join() === now.join() ? before : now));
      },
      // Trim 2px at the top so the week ending right at `week.offsetTop` does not keep the
      // previous month counted as visible due to subpixel rounding.
      { root: box, rootMargin: '-2px 0px 0px 0px' },
    );
    for (const week of box.querySelectorAll('.review-calendar__week')) observer.observe(week);
    return () => observer.disconnect();
  }, [weeks, laidOut]);

  // The criterion a date of this grid asked for: its opening leaves the grid on the chosen date.
  const [asked, setAsked] = useState<string | null>(null);
  // Opened from the list, a criterion brings its first date into view as soon as the grid shows;
  // a grid that comes to show with no such date starts at January of the calendar's year, even if
  // dates of the year before are registered for reference. The state follows the open criterion
  // while rendering, not in an effect after it.
  const [following, setFollowing] = useState<{
    open: string | null;
    first: number;
    laidOut: boolean;
  } | null>(null);
  if (following?.open !== open || following.first !== first || following.laidOut !== laidOut) {
    setFollowing({ open, first, laidOut });
    if (asked !== null && asked === open) setAsked(null);
    else if (laidOut && first >= 0) setReveal({ index: first });
    else if (laidOut && !following?.laidOut) setReveal({ month: `${year}-01` });
  }

  // Once the grid has a size, it scrolls by itself, never the page, so the list beside it stays
  // where the reviewer left it. A date asked from the list pins its card once the grid stops.
  const revealed = useRef<Reveal | null>(null);
  const pinning = useRef<string | null>(null);
  // The card that waits for the grid to stop: whatever the reviewer does meanwhile takes its place.
  const settling = useRef<(() => void) | null>(null);
  const stopSettling = () => {
    settling.current?.();
    settling.current = null;
  };
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!reveal || revealed.current === reveal || !laidOut || !box) return;
    revealed.current = reveal;
    stopSettling();
    const control =
      'index' in reveal ? box.querySelector<HTMLElement>(`[data-date="${reveal.index}"]`) : null;
    const week =
      'index' in reveal
        ? control?.closest<HTMLElement>('.review-calendar__week')
        : box.querySelector<HTMLElement>(`.review-calendar__week[data-month="${reveal.month}"]`);
    const glides = week ? glide(box, week.offsetTop) : false;
    const key = pinning.current;
    pinning.current = null;
    if (!key || !control) return;
    const pin = () => setCard({ key, anchor: control, pinned: true });
    if (!glides || !('onscrollend' in box)) return pin();
    box.addEventListener('scrollend', pin, { once: true });
    settling.current = () => box.removeEventListener('scrollend', pin);
  }, [reveal, laidOut]);
  useEffect(() => () => settling.current?.(), []);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const box = scroller.current;
    const at = focused === null ? -1 : stops.indexOf(focused);
    if (!box || at < 0) return;
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    const to =
      event.key === 'Home'
        ? stops[0]
        : event.key === 'End'
          ? stops.at(-1)
          : event.key in steps
            ? stops[at + steps[event.key]!]
            : undefined;
    if (to === undefined) return;
    event.preventDefault();
    // Leaving the date for another one leaves its card behind; the date stays chosen.
    if (card?.pinned && dates[to]!.key !== card.key) setCard(null);
    // Every date is in the grid: the focus moves, and the grid scrolls only as far as it needs.
    const control = box.querySelector<HTMLElement>(`[data-date="${to}"]`);
    if (!control) return;
    control.focus({ preventScroll: true });
    keepInView(box, control);
  }

  function ask(criterion: string, focus = false) {
    if (criterion !== open) setAsked(criterion);
    setAnnounced(`Critério aberto: ${titleOf(criterion)}`);
    onOpen(criterion, focus);
  }

  /**
   * Chooses a date: it is ringed and its card pinned to `anchor`, the piece of its strip that was
   * pressed. Beside the list, the criterion it mainly serves opens, also the one already open,
   * whose block the reviewer may have closed.
   */
  function choose(date: ReviewDate, anchor: HTMLElement | null) {
    stopWaiting();
    stopSettling();
    setChosen(date.key);
    setCard(anchor ? { key: date.key, anchor, pinned: true } : null);
    const link = wide ? mainLink(date, open) : undefined;
    if (link) ask(link.id);
  }

  // The mouse previews a date once it rests on one of its pieces; while a preview shows, the next
  // strip shows at once, and the pointer may cross to the card. A pinned card takes no preview.
  const timer = useRef<number>(undefined);
  const waitingFor = useRef<HTMLElement | null>(null);
  const stopWaiting = () => {
    clearTimeout(timer.current);
    waitingFor.current = null;
  };
  const wait = (delay: number, then: () => void) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(then, delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // From a date written in the list: the grid goes to it, however far, and its card hangs from it.
  // The list stays as it is, since the criterion of the date already shows what it holds.
  useImperativeHandle(ref, () => ({
    show(key, criterion) {
      const index = indexOf.get(key);
      if (index === undefined) return;
      if (criterion !== open) setAsked(criterion);
      stopWaiting();
      stopSettling();
      setChosen(key);
      setCard(null);
      pinning.current = key;
      setReveal({ index });
    },
  }));
  const unlessPinned = (next: typeof card) => setCard((now) => (now?.pinned ? now : next));
  const pieceOf = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('.review-calendar__date') : null;
  function previewIn(event: PointerEvent<HTMLDivElement>) {
    const piece = pieceOf(event.target);
    if (event.pointerType !== 'mouse' || !piece || card?.pinned) return;
    if (waitingFor.current === piece) return;
    // Back on the piece its card hangs from, the card stays: it no longer waits to leave.
    if (card?.anchor === piece) return stopWaiting();
    const preview = () => {
      waitingFor.current = null;
      // The calendar may have changed while the pointer rested: the piece may be of no date now.
      const date = dates[Number(piece.dataset.of)];
      if (date && piece.isConnected) unlessPinned({ key: date.key, anchor: piece, pinned: false });
    };
    if (card) {
      stopWaiting();
      preview();
    } else {
      waitingFor.current = piece;
      wait(PREVIEW_DELAY, preview);
    }
  }
  function previewOut(event: PointerEvent<HTMLDivElement>) {
    const piece = pieceOf(event.target);
    if (event.pointerType !== 'mouse' || !piece || card?.pinned) return;
    // Within the same piece, or on to another one, which takes over as the pointer enters it.
    if (piece.contains(event.relatedTarget as Node | null) || pieceOf(event.relatedTarget)) return;
    stopWaiting();
    if (card) wait(PREVIEW_GRACE, () => unlessPinned(null));
  }

  /** The control of a date, which keeps the focus while its card shows. */
  const controlOf = (key: string) =>
    scroller.current?.querySelector<HTMLElement>(`[data-date="${indexOf.get(key)}"]`);
  function dismiss(how: Dismissal, target: EventTarget | null) {
    // A press on a date chooses it: what it does with the card is its own.
    if (how === 'outside' && target instanceof Element && target.closest('.review-calendar__date'))
      return;
    // The focus goes back to the date when the card had it; Escape pressed elsewhere on the page
    // closes the card and leaves the focus where the reviewer is.
    const at = document.activeElement;
    const within = !at || at === document.body || !!at.closest('.review-calendar');
    if (card?.pinned && (how === 'close' || (how === 'escape' && within))) {
      controlOf(card.key)?.focus({ preventScroll: true });
    }
    stopWaiting();
    stopSettling();
    setCard(null);
  }
  // From a pinned card, another criterion of its date opens; narrow, the reviewer goes to it.
  function askFromCard(criterion: string) {
    if (wide) return ask(criterion);
    setCard(null);
    ask(criterion, true);
  }

  // What a date is to the open criterion. The date itself is never in doubt; its tie to the
  // criterion may be: linked by the campus or measured by the rules, it is the criterion's own;
  // found by its name beside such dates, it is one that may serve it, for the reviewer to check.
  // A criterion that only has what the search finds shows those dates as its own, since there is
  // no surer tie to tell them from. An internal date is consulted, never the criterion's own.
  const searched = open ? criteria.get(open)?.search === true : false;
  const tie = (date: ReviewDate) => tieOf(date, open, searched);
  const strip = (date: ReviewDate) => {
    return {
      'data-emphasis': tie(date),
      'data-category': date.category,
      'data-internal': date.internal || undefined,
      'data-chosen': date.key === chosen || undefined,
      'data-of': indexOf.get(date.key),
    };
  };
  // A strip takes its days and its name is cut at them: text over a day says something happens on
  // that day, and the card of the date tells the whole name. Only a date of the open criterion,
  // the one being read, goes on over the days its lane leaves free after it.
  const roomOf = (segment: WeekSegment<ReviewDate>) =>
    ['open', 'maybe'].includes(tie(segment.item)) ? segment.room : 0;
  const placed = (segment: WeekSegment<ReviewDate>) =>
    ({
      gridColumn: `${segment.column} / span ${segment.span + roomOf(segment)}`,
      gridRow: segment.lane + 2,
      '--days': segment.span,
      '--cells': segment.span + roomOf(segment),
      '--category-color': categoryColor(segment.item),
    }) as CSSProperties;
  // A limit, of a period or of a date drawn by its limits, says which of the two it is. On the
  // grid a mark says it, so the few letters a day has room for go to the name; the card and the
  // description of the date say it in words.
  const label = ({ item: date, edge }: WeekSegment<ReviewDate>) => {
    const side = edge ?? date.edge;
    return side ? `${side === 'start' ? '▸' : '◂'} ${date.name}` : date.name;
  };
  const drawn = (segment: WeekSegment<ReviewDate>) => (
    <>
      <span className="review-calendar__strip">
        <span className="review-calendar__label">{label(segment)}</span>
      </span>
      {roomOf(segment) ? (
        <span className="review-calendar__beyond" aria-hidden="true">
          {label(segment)}
        </span>
      ) : null}
    </>
  );

  const followed = open ? dates.some((date) => date.criteria.some((l) => l.id === open)) : false;
  // The legend names a kind of strip only while the calendar has one.
  const maybe = dates.some((date) => tie(date) === 'maybe');
  const internal = dates.some((date) => date.internal);
  const marks = useMemo(
    () =>
      yearMarks(months, dates, (date) => {
        const of = tieOf(date, open, searched);
        return of === 'open' || of === 'maybe' ? of : null;
      }),
    [months, dates, open, searched],
  );
  const ofCalendar = new Set(months);
  const shownMonth = inView[0] ?? (ofCalendar.has(`${year}-01`) ? `${year}-01` : months[0]);
  const cardDate = card ? dates.find((date) => date.key === card.key) : undefined;
  const shownCard = useMemo<DateCard | null>(
    () => (card && cardDate ? { date: cardDate, anchor: card.anchor, pinned: card.pinned } : null),
    [card, cardDate],
  );

  const ToggleIcon = columns
    ? shown
      ? PanelRightClose
      : PanelRightOpen
    : shown
      ? ChevronUp
      : ChevronDown;
  return (
    <section
      className="review-calendar"
      aria-labelledby="review-calendar-title"
      data-shown={shown || undefined}
    >
      <header className="review-calendar__header">
        <h3 id="review-calendar-title">Calendário</h3>
        <button
          type="button"
          className="review-calendar__toggle"
          aria-expanded={shown}
          aria-controls="review-calendar-body"
          onClick={onToggle}
        >
          {columns
            ? shown
              ? 'Ocultar calendário'
              : 'Mostrar calendário'
            : shown
              ? 'Recolher'
              : 'Mostrar'}
          <ToggleIcon size={16} aria-hidden="true" />
        </button>
      </header>
      <p className="visually-hidden" role="status">
        {announced}
      </p>
      <div id="review-calendar-body" className="review-calendar__body">
        <div className="review-calendar__follow">
          {open ? (
            <p>
              Acompanhando <b>{titleOf(open)}</b>
              {followed ? null : ': nenhuma data no calendário.'}
            </p>
          ) : (
            <p>Abra um critério para acompanhar suas datas.</p>
          )}
        </div>
        {shownMonth ? <h4 className="review-calendar__month">{monthHeading(shownMonth)}</h4> : null}
        <div className="review-calendar__weekdays" aria-hidden="true">
          {weekdays.map((day) => (
            <span key={day} title={day}>
              {day.slice(0, 3)}.
            </span>
          ))}
        </div>
        {/* One stop for the Tab key; the arrows go from date to date, in the order of the year. */}
        <div
          ref={scroller}
          className="review-calendar__weeks"
          role="toolbar"
          aria-label="Datas do calendário, em ordem; use as setas para ir de uma a outra"
          onKeyDown={move}
          onPointerOver={previewIn}
          onPointerOut={previewOut}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
          }}
        >
          {weeks.map((week, row) => {
            // Each week belongs to the month of its 1st day (when inside the calendar) or its
            // Sunday, so scrolling and the year bar track which months are in view.
            const opening = week.days.find(
              (day) => day.endsWith('-01') && ofCalendar.has(monthOf(day)),
            );
            const month = monthOf(opening ?? week.days[0]!);
            return (
              <div
                key={week.days[0]}
                className="review-calendar__week"
                data-month={month}
                style={{ '--lanes': Math.max(week.lanes, 1) } as CSSProperties}
              >
                {week.days.map((day, column) => {
                  const dayNumber = Number(day.slice(8));
                  const isFirst = dayNumber === 1;
                  return (
                    <span
                      key={day}
                      className="review-calendar__day"
                      aria-hidden="true"
                      data-weekend={column === 0 || column === 6 || undefined}
                      data-first={isFirst || undefined}
                      data-month-edge={(row > 0 && dayNumber <= 7) || undefined}
                      style={{ gridColumn: column + 1 }}
                    >
                      {isFirst ? (
                        <span className="review-calendar__first">
                          {`1 ${monthName(Number(day.slice(5, 7))).slice(0, 3)}`}
                        </span>
                      ) : (
                        dayNumber
                      )}
                    </span>
                  );
                })}
                {week.segments.map((segment, at) => {
                  const date = segment.item;
                  const index = indexOf.get(date.key)!;
                  const continues = {
                    'data-before': segment.continued.before || undefined,
                    'data-after': segment.continued.after || undefined,
                    'data-room': roomOf(segment) || undefined,
                  };
                  return drawnAt[row]![at] ? (
                    <button
                      key={date.key}
                      type="button"
                      className="review-calendar__date"
                      data-date={index}
                      aria-label={dateDescription(date, titleOf)}
                      aria-current={date.key === chosen ? 'true' : undefined}
                      aria-expanded={index === pinnedAt || undefined}
                      aria-controls={index === pinnedAt ? DATE_CARD_ID : undefined}
                      tabIndex={index === tabStop ? 0 : -1}
                      {...strip(date)}
                      {...continues}
                      style={placed(segment)}
                      onFocus={() => setFocused(index)}
                      onClick={(event) => choose(date, event.currentTarget)}
                    >
                      {drawn(segment)}
                    </button>
                  ) : (
                    <span
                      key={`${date.key}:${segment.edge ?? 'on'}`}
                      className="review-calendar__date"
                      aria-hidden="true"
                      {...strip(date)}
                      {...continues}
                      style={placed(segment)}
                      onClick={(event) => choose(date, event.currentTarget)}
                    >
                      {drawn(segment)}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
        {/* Out of the toolbar, so its keys stay its own, and next in the order of the Tab key. */}
        <ReviewDateCard
          card={shownCard}
          container={slot}
          open={open}
          criteria={criteria}
          onAsk={askFromCard}
          onDismiss={dismiss}
          onPointerEnter={stopWaiting}
          onPointerLeave={() => {
            if (!card?.pinned) wait(PREVIEW_GRACE, () => unlessPinned(null));
          }}
        />
        <div ref={slot} className="review-calendar__card" />
        <ol className="review-calendar__year" aria-label="Meses do calendário">
          {months.map((month) => (
            <li key={month}>
              <button
                type="button"
                aria-label={`Ir para ${monthTitle(month)}`}
                aria-current={inView.includes(month) ? 'true' : undefined}

                onClick={() => setReveal({ month })}
              >
                <span className="review-calendar__marks">
                  {marks.get(month)!.map((mark, at) => (
                    <span
                      key={at}
                      data-kind={mark.kind}
                      style={{ left: `${mark.left}%`, width: `${mark.width}%` }}
                    />
                  ))}
                </span>
                {monthShort(month, year)}
              </button>
            </li>
          ))}
        </ol>
        {/* What the strips mean, at the foot: a reference, out of the way of the dates. */}
        <ul className="review-calendar__legend" aria-label="Legenda">
          <li data-emphasis="open">este critério</li>
          {maybe ? (
            <li
              data-emphasis="maybe"
              title="Data encontrada pelo nome, sem vínculo com o critério: confira se o atende"
            >
              pode atender
            </li>
          ) : null}
          <li data-emphasis="other">outras datas</li>
          {internal ? (
            <li data-emphasis="other" data-internal>
              interna
            </li>
          ) : null}
        </ul>
      </div>
    </section>
  );
}

/**
 * Scrolls the grid to `top`. A jump of more than a screen is instant, since gliding over months
 * only blurs them; a shorter one glides, unless the reviewer asked for less motion. Tells whether
 * the grid glides, and so ends its scroll later.
 */
function glide(box: HTMLElement, top: number) {
  const reach = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
  const distance = Math.abs(reach - box.scrollTop);
  const still =
    distance > box.clientHeight || matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ top, behavior: still ? 'instant' : 'smooth' });
  return !still && distance >= 1;
}

/** Scrolls the grid only as far as the week of `control` needs to show whole. */
function keepInView(box: HTMLElement, control: HTMLElement) {
  const week = control.closest<HTMLElement>('.review-calendar__week');
  if (!week) return;
  const top = week.offsetTop;
  const bottom = week.offsetTop + week.offsetHeight - box.clientHeight;
  if (box.scrollTop > top) glide(box, top);
  else if (box.scrollTop < bottom) glide(box, Math.min(top, bottom));
}
