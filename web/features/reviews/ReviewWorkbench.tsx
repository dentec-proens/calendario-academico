import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowDown, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import {
  assessmentCounts,
  assessmentSituation,
  groupReviewCriteria,
} from '#src/domain/reviews/criteria.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { scrollIntoView } from '../../scroll.ts';
import ReviewBlock from './ReviewBlock.tsx';
import ReviewCalendar, { type ReviewCalendarHandle } from './ReviewCalendar.tsx';
import { DateLinkProvider, type DateLink } from './ReviewDateLink.tsx';
import ReviewCriterion from './ReviewCriterion.tsx';
import ReviewIndex, { reviewFilterLabel, type ReviewFilter } from './ReviewIndex.tsx';
import { BESIDE, COLUMNS, dateOfRange, registeredDates } from './calendar-dates.ts';
import { lineDates } from './line-dates.ts';
import {
  reassessmentNotice,
  rulesLabel,
  type ReturnedRound,
  type ReviewDraft,
  type ReviewEntry,
} from './review-values.ts';

import './review-workbench.css';
import './review-criteria.css';
import { useMediaQuery } from '../../media.ts';
import { readStorage, writeStorage } from '../../storage.ts';
import { useReviewNoteSlot } from './ReviewNoteSlot.tsx';

/** Where this browser remembers that the reviewer works without the calendar beside the list. */
const CALENDAR_KEY = 'review-calendar';
/** Where it remembers that the reviewer reads every criterion open. */
const CRITERIA_KEY = 'review-criteria';

interface Props {
  /** Who holds the parecer and what concerns it as a whole, shown with every part. */
  context: ReactNode;
  /** Where the page shows the way to the next criterion to assess, beside its decisions. */
  shortcut: HTMLElement | null;
  draft: ReviewDraft;
  /** The return this submission answers, when it carried criteria. */
  returned?: ReturnedRound;
  /** Another part of the parecer is selected: the bench stays mounted, out of sight. */
  hidden: boolean;
  /** The criterion the address asks to open; the list opens another when it has no such one. */
  criterion?: string;
  onCriterion: (id: string) => void;
  /** The review is saved only while the calendar is submitted or under review. */
  locked: boolean;
  /** A confirmation in flight, or a parecer the reviewer does not hold. */
  fieldsDisabled: boolean;
  changeEntry: <K extends 'status' | 'notes'>(id: string, field: K, value: ReviewEntry[K]) => void;
}

/**
 * Where the criteria are assessed: the index of situations, the list of criteria with one open at
 * a time, and the calendar beside it, which follows the open criterion. The list keeps its blocks
 * closed but the one of the open criterion, so the whole list fits beside the calendar; the
 * reviewer opens and closes any block, and a filter opens every block it leaves criteria in. Who
 * prefers the list alone hides the calendar, and the list takes the middle of the page; who prefers
 * to read it whole opens every criterion, and one of them is still the current one.
 */
export default function ReviewWorkbench({
  context,
  shortcut,
  draft,
  returned,
  hidden,
  criterion: asked,
  onCriterion,
  locked,
  fieldsDisabled,
  changeEntry,
}: Props) {
  const offerNote = useReviewNoteSlot();
  // The window in which the calendar stays in view beside the list. Wide but short, it is still
  // beside the list in the stylesheet, yet scrolls away with the page: it is treated as out of view.
  const inPlace = useMediaQuery(BESIDE);
  // In two columns the calendar shows until the reviewer hides it, a choice this browser keeps;
  // narrow, it stands before the list and opens only when asked, on each visit.
  const columns = useMediaQuery(COLUMNS);
  const [dismissed, setDismissed] = useState(
    () => readStorage('localStorage', CALENDAR_KEY) === 'hidden',
  );
  const [unfolded, setUnfolded] = useState(false);
  const calendarShown = columns ? !dismissed : unfolded;
  const beside = inPlace && calendarShown;
  const opened = draft.opened;
  const returnedNotes = new Map(
    returned?.criteria.map((criterion) => [criterion.criterionId, criterion.note]),
  );
  const idsIn = (situation: ReviewFilter) =>
    new Set(
      situation === 'returned'
        ? returnedNotes.keys()
        : draft.entries
            .filter((entry) => assessmentSituation(entry) === situation)
            .map((entry) => entry.id),
    );
  const sections = groupReviewCriteria(opened.calendar.year, opened.criteria);
  const blockOf = new Map(
    sections.flatMap((section) => section.items.map((item) => [item.id, section.id] as const)),
  );
  const blocksWith = (ids: Iterable<string | null | undefined>) =>
    new Set([...ids].flatMap((id) => (id && blockOf.has(id) ? [blockOf.get(id)!] : [])));
  const [filter, setFilter] = useState<ReviewFilter>('all');
  // Every criterion shows what it holds, instead of the current one alone.
  const [allOpen, setAllOpen] = useState(
    () => readStorage('localStorage', CRITERIA_KEY) === 'expanded',
  );
  const allBlocks = () => new Set(sections.map((section) => section.id));
  // The blocks the reviewer sees open. Without a filter, only the block of the open criterion
  // starts open, or every block with every criterion open; under a filter, every block it leaves
  // criteria in.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() =>
    allOpen ? allBlocks() : new Set(),
  );
  const expand = (blocks: ReadonlySet<string>) =>
    setExpanded((current) =>
      [...blocks].every((block) => current.has(block)) ? current : new Set([...current, ...blocks]),
    );
  // The filtered list holds still until the filter changes or the form adopts what another session
  // changed, so choosing an assessment never takes a criterion away before its observation is
  // written.
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set());
  // Adopting a change from another session starts a new round; a save does not.
  const [listedFor, setListedFor] = useState(draft.round);
  if (listedFor !== draft.round) {
    const shown = idsIn(filter);
    setListedFor(draft.round);
    setListed(shown);
    if (filter !== 'all') expand(blocksWith(shown));
  }
  // The draft keeps what the rules reopened through its saves; a parecer that can no longer
  // change shows what was saved.
  const reassessment = locked ? null : draft.reassessment;
  // Every criterion reopened is told once, above them; only some are marked one by one.
  const reopened = reassessment?.reopened ?? null;
  const previousOf = (id: string) => {
    const entry = reassessment?.previous.find((item) => item.id === id);
    return entry ? { entry, rules: rulesLabel(entry.rulesetVersion) } : undefined;
  };
  const entriesById = new Map(draft.entries.map((entry) => [entry.id, entry]));
  // The criteria as the list reads them, block after block: the order "first" and "next" go by.
  const ordered = sections.flatMap((section) => section.items.map((item) => item.id));
  // Where the reviewer starts without an address to follow: the first criterion still to assess.
  // Decided once, on opening, so assessing it never moves the list to the next one.
  const [start] = useState(() =>
    ordered.find((id) => {
      const entry = entriesById.get(id);
      return !entry || assessmentSituation(entry) === 'PENDENTE';
    }),
  );
  // The address may ask for a criterion this parecer does not have, or one the filter left out.
  const openAmong = (shown: (id: string) => boolean) => {
    const candidates = ordered.filter(shown);
    return [asked, start].find((id) => id && candidates.includes(id)) ?? candidates[0] ?? null;
  };
  // One criterion is open at a time: the one asked for, while the filter shows it.
  const open = openAmong((id) => filter === 'all' || listed.has(id));
  // Opening a criterion, from its line, the calendar or the address, opens its block, before the
  // layout effect below brings the criterion into view.
  const [expandedFor, setExpandedFor] = useState<string | null | undefined>(undefined);
  if (expandedFor !== open) {
    setExpandedFor(open);
    expand(blocksWith([open]));
  }
  // Opening a criterion closes the one above it, which would take the clicked line away from under
  // the pointer, and hiding the calendar widens the list, whose lines get shorter: the page scrolls
  // by what the line moved, and the line stays where it was.
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const lineTop = (id: string) =>
    document.getElementById(`criterion-title-${id}`)?.getBoundingClientRect().top;
  // A criterion opened from a date of the calendar comes into view, wherever the list was: its
  // line and what it opens, below the bar at the top and above the one at the foot. Asked from the card of a date, the
  // reviewer goes with it: its line takes the focus.
  const reveal = useRef<{ id: string; focus: boolean } | null>(null);
  const bringIntoView = (id: string, focus: boolean) => {
    const item = document.getElementById(`criterion-title-${id}`)?.closest('.review-item');
    scrollIntoView(item, { block: 'nearest' });
    // Taken to a criterion from a date or from the step to the next one, the reviewer is shown
    // where they landed: the accent comes stronger, once, and settles into the wash of
    // the open criterion. Opening a line by hand needs no such sign, and neither does who asked
    // for less motion.
    if (item instanceof HTMLElement && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      item.animate(
        [{ backgroundColor: getComputedStyle(item).getPropertyValue('--review-item-arrival') }, {}],
        { duration: 900, easing: 'ease-out' },
      );
    if (focus)
      item?.querySelector<HTMLElement>('.review-item__toggle')?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const kept = anchor.current;
    anchor.current = null;
    if (open && reveal.current?.id === open) {
      bringIntoView(open, reveal.current.focus);
      reveal.current = null;
    }
    if (!kept) return;
    const top = lineTop(kept.id);
    if (top !== undefined) window.scrollBy({ top: top - kept.top, behavior: 'instant' });
  }, [open, calendarShown]);
  const toggleCalendar = () => {
    if (!columns) return setUnfolded(!unfolded);
    // From the top of the page there is no place to keep: the context stays in view.
    // Scrolled, the line to keep is the open criterion's or, with that one out of view, the first
    // in it; a line in a closed block has no place.
    const inView = (id: string) => {
      const top = lineTop(id);
      return top !== undefined && top > 0 && top < innerHeight;
    };
    const kept = scrollY > 0 && [...(open ? [open] : []), ...ordered].find(inView);
    if (kept) anchor.current = { id: kept, top: lineTop(kept)! };
    writeStorage('localStorage', CALENDAR_KEY, dismissed ? 'shown' : 'hidden');
    setDismissed(!dismissed);
  };
  // The blocks a list starts with: all of them when every criterion is open; otherwise those the
  // filter leaves criteria in or, without a filter, the one of the open criterion.
  const startingBlocks = (value: ReviewFilter, shown: ReadonlySet<string>, id: string | null) =>
    value !== 'all' ? blocksWith(shown) : allOpen ? allBlocks() : blocksWith([id]);
  // The button is above the list, so what opens or closes below never takes it from the pointer.
  const toggleAll = () => {
    writeStorage('localStorage', CRITERIA_KEY, allOpen ? 'single' : 'expanded');
    setAllOpen(!allOpen);
    if (filter === 'all') setExpanded(allOpen ? blocksWith([open]) : allBlocks());
    else setExpanded(blocksWith(listed));
  };
  const goTo = (id: string, focus: boolean) => {
    if (id === open) {
      // The reviewer may have closed its block: it opens before the criterion comes into view.
      const block = blocksWith([id]);
      if ([...block].some((item) => !expanded.has(item))) flushSync(() => expand(block));
      return bringIntoView(id, focus);
    }
    // A date may serve a criterion the filter left out: the filter gives way to it, and the list
    // goes back to the block of the criterion alone, as without a filter.
    if (filter !== 'all' && !listed.has(id)) {
      setFilter('all');
      setExpanded(startingBlocks('all', listed, id));
    }
    reveal.current = { id, focus };
    onCriterion(id);
  };
  // The next criterion still to assess, after the open one and around to the first: what is left
  // to do is one step away wherever the list has scrolled to. The open one counts last, so the
  // step never stays on a criterion while another waits.
  const toAssess = (id: string) => {
    const entry = entriesById.get(id);
    return !entry || assessmentSituation(entry) === 'PENDENTE';
  };
  const from = open ? ordered.indexOf(open) + 1 : 0;
  const next = [...ordered.slice(from), ...ordered.slice(0, from)].find(toAssess);
  // A date written in a criterion leads to that date on the calendar, while the calendar is beside
  // the list, and makes the criterion the current one, whose dates stand out there.
  const calendar = useRef<ReviewCalendarHandle>(null);
  const dateLink = (id: string): DateLink | null => {
    if (!beside || hidden) return null;
    const dates = opened.dates.filter((date) => date.criteria.some((link) => link.id === id));
    return (range) => {
      const found = dateOfRange(dates, range);
      if (!found) return undefined;
      return () => {
        calendar.current?.show(found.key, id);
        if (id !== open) onCriterion(id);
      };
    };
  };
  const renderCriterion = (criterion: (typeof opened.criteria)[number]) => (
    <DateLinkProvider key={criterion.id} value={dateLink(criterion.id)}>
      <ReviewCriterion
        calendarYear={opened.calendar.year}
        criterion={criterion}
        entry={draft.entries.find((entry) => entry.id === criterion.id) || criterion.initial}
        dates={lineDates(registeredDates(opened.dates, criterion.id), opened.calendar.year)}
        changed={Boolean(draft.changed[criterion.id])}
        busy={fieldsDisabled}
        hidden={filter !== 'all' && !listed.has(criterion.id)}
        open={criterion.id === open}
        expanded={allOpen || criterion.id === open}
        onOpen={() => {
          const top = lineTop(criterion.id);
          if (top !== undefined) anchor.current = { id: criterion.id, top };
          onCriterion(criterion.id);
        }}
        reopened={Array.isArray(reopened) && reopened.includes(criterion.id)}
        returned={
          returned && returnedNotes.has(criterion.id)
            ? { sequence: returned.sequence, note: returnedNotes.get(criterion.id) }
            : undefined
        }
        previous={previousOf(criterion.id)}
        onChange={(field, value) => {
          // Assessing the criterion the list opened by itself takes it out of "the first to
          // assess": the address keeps it, so a reload returns to where the reviewer was working.
          if (asked !== criterion.id) onCriterion(criterion.id);
          changeEntry(criterion.id, field, value);
        }}
      />
    </DateLinkProvider>
  );
  return (
    <div className="review-desk" data-calendar={calendarShown ? 'shown' : 'hidden'}>
      {shortcut && next && !hidden && !locked && !fieldsDisabled
        ? createPortal(
            <Button
              type="button"
              id="review-next"
              variant="secondary"
              onClick={() => goTo(next, true)}
            >
              <ArrowDown size={16} aria-hidden="true" /> Próximo a avaliar
            </Button>,
            shortcut,
          )
        : null}
      {/*
       * What concerns the parecer as a whole reads at the head of the column of the criteria, so
       * the calendar starts at the top of the window; with another part open, it is all there is.
       */}
      <div className="review-desk__context">{context}</div>
      <div id="review-criteria" hidden={hidden}>
        <div className="review-criteria-heading">
          {/* The chips and the blocks say what the list is; the heading is for who cannot see it. */}
          <h3 className="visually-hidden">Critérios</h3>
          <ReviewIndex
            total={opened.criteria.length}
            counts={assessmentCounts(draft.entries)}
            returned={returned?.criteria.length}
            filter={filter}
            onChange={(value) => {
              const shown = idsIn(value);
              setFilter(value);
              setListed(shown);
              // The filter may take the open criterion off the list: the address follows
              // the one that opens in its place, so a reload shows the same list.
              const next = openAmong((id) => value === 'all' || shown.has(id));
              if (next && next !== open) onCriterion(next);
              setExpanded(startingBlocks(value, shown, next));
            }}
          />
          <button type="button" className="review-criteria-heading__toggle" onClick={toggleAll}>
            {allOpen ? (
              <ChevronsDownUp size={16} aria-hidden="true" />
            ) : (
              <ChevronsUpDown size={16} aria-hidden="true" />
            )}
            {allOpen ? 'Recolher todos' : 'Expandir todos'}
          </button>
          <p className="visually-hidden" role="status">
            {filter === 'all'
              ? `Mostrando ${opened.criteria.length} critérios.`
              : `Mostrando ${listed.size} de ${opened.criteria.length} critérios: ${reviewFilterLabel(filter)}.`}
          </p>
        </div>
        <div className="review-workbench__calendar">
          {/* The outcome of an action, in view with the calendar and over none of its controls. */}
          {beside && !hidden ? <div className="review-workbench__note" ref={offerNote} /> : null}
          <ReviewCalendar
            ref={calendar}
            year={opened.calendar.year}
            dates={opened.dates}
            sections={sections}
            open={open}
            onOpen={goTo}
            columns={columns}
            shown={calendarShown}
            onToggle={toggleCalendar}
          />
        </div>
        <div className="review-criteria-list">
          {/* While the rules are not yet current, the summary tells why the parecer is outdated. */}
          {reassessment && opened.reopenedCriteria === null ? (
            <Notice tone="info" id="review-reassessment-notice">
              {reassessmentNotice(opened.criteria, reassessment)}
            </Notice>
          ) : null}
          {!opened.scopeConfirmed ? (
            <Notice tone="warning" id="review-scope-warning" announce="polite">
              Escopo da norma a confirmar: EaD, qualificação e pós-graduação dependem de calendário
              próprio. Confirme o escopo antes de avaliar pelas regras abaixo.
            </Notice>
          ) : null}
          <div id="review-items" className="review-criteria-sections">
            {sections.map((section) => {
              const visibleItems =
                filter === 'all'
                  ? section.items
                  : section.items.filter((item) => listed.has(item.id));
              const situations = visibleItems.map((item) => {
                const entry = entriesById.get(item.id);
                return entry ? assessmentSituation(entry) : 'PENDENTE';
              });
              // A filter by situation already says the situation of every criterion it shows.
              const told = filter !== 'all' && filter !== 'returned';
              const unmet = told ? 0 : situations.filter((item) => item === 'NAO_ATENDIDO').length;
              const toAssess = told ? 0 : situations.filter((item) => item === 'PENDENTE').length;
              return (
                <ReviewBlock
                  key={section.id}
                  id={section.id}
                  title={section.title}
                  expanded={expanded.has(section.id)}
                  hidden={filter !== 'all' && visibleItems.length === 0}
                  shown={visibleItems.length}
                  unmet={unmet}
                  toAssess={toAssess}
                  assessed={!told && visibleItems.length > 0 && !unmet && !toAssess}
                  onToggle={() =>
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (!next.delete(section.id)) next.add(section.id);
                      return next;
                    })
                  }
                >
                  {section.items.map(renderCriterion)}
                </ReviewBlock>
              );
            })}
          </div>
          {filter !== 'all' && listed.size === 0 ? (
            <p className="help" data-review-empty>
              Nenhum critério nesta situação: {reviewFilterLabel(filter)}.
            </p>
          ) : null}
          {opened.notEvaluated.length ? (
            <details className="review-not-evaluated">
              <summary>O que a revisão não avalia</summary>
              <ul>
                {opened.notEvaluated.map((device) => (
                  <li key={device}>{device}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <p className="review-criteria-norm" data-ruleset>
            {opened.rulesetVersion
              ? opened.source.norm
              : `${opened.source.norm} · nenhuma oferta abrangida`}
          </p>
        </div>
      </div>
    </div>
  );
}
