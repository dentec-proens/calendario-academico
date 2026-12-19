/** The dates of a calendar as the reviewer's calendar draws them, each with the criteria it serves. */
import type { ActivityRef } from '../calendar/activities/activity-ref.ts';
import { categories, eventCategory } from '../calendar/activities/categories.ts';
import { limitSubject, marksOnlyLimits } from '../calendar/activities/day-marks.ts';
import { parseDate } from '../civil-date.ts';
import { isInternalDate } from '../calendar/internal-dates.ts';
import type { CalendarEvent, TeachingState } from '../calendar/model.ts';
import { associationOffers, calendarOffers, labelFor } from '../calendar/offers.ts';
import { periodLabel, type CriterionDates } from './evidence.ts';

/**
 * How a date serves a criterion. Evidence is what the criterion shows as registered; a hint was
 * only found by name; an internal date (art. 18) is consulted, never evidence.
 */
export type DateRole = 'evidence' | 'hint' | 'internal';
const roles: readonly DateRole[] = ['evidence', 'hint', 'internal'];

export interface ReviewDate {
  /** Identifies the date among the others of the same calendar. */
  key: string;
  name: string;
  start: string;
  end: string;
  /** A single day that is the start or the end of a period, which criteria read side by side. */
  edge?: 'start' | 'end';
  /** Drawn by its first and last days only, though it keeps its whole range: see `drawnByLimits`. */
  drawn?: 'limits';
  /**
   * The category whose colour paints it on the printed calendar, when it has one: a limit of a
   * period or of a stage is painted as a limit, whatever the date was registered as.
   */
  category?: string;
  /** Who set it: the institutional base, the campus, or a period of the calendar by its limits. */
  origin: 'base' | 'campus' | 'period';
  internal: boolean;
  /** The offers it reaches, by name; empty when it reaches every offer of the calendar. */
  offers: string[];
  /** The criteria it serves, in the order of the rules. */
  criteria: { id: string; as: DateRole }[];
}

type DrawnEvent = Pick<CalendarEvent, 'id' | 'name' | 'start' | 'end' | 'offers'> & {
  category?: string;
  effect?: string;
  activity?: ActivityRef;
  institutional?: boolean;
  internal?: true;
};

type Line = Omit<ReviewDate, 'offers' | 'criteria'> & {
  offerIds: Set<string>;
  roles: Map<string, DateRole>;
};

/** A date that serves a criterion in two ways counts as the stronger: evidence before a hint. */
function addRole(into: Map<string, DateRole>, criterion: string, role: DateRole) {
  const current = into.get(criterion);
  if (!current || roles.indexOf(role) < roles.indexOf(current)) into.set(criterion, role);
}

const painted = new Set(categories.filter(([, , color]) => color).map(([key]) => key));

/** The category a date is painted with on the printed calendar, or none when it has no colour. */
function paintedCategory(event: DrawnEvent) {
  const category = marksOnlyLimits(event) ? 'limite' : eventCategory(event);
  return painted.has(category) ? { category } : {};
}

/** Longer than this, in days counted from start to end, a date is drawn by its limits. */
export const LONG_DATE_DAYS = 14;

/** Categories drawn across all their days whatever their length: their extent is what is read. */
const spannedCategories: ReadonlySet<string> = new Set(['ferias', 'recesso', 'feriado']);

const DAY = 86_400_000;

/**
 * Whether the reviewer's calendar draws a date only on its first and its last day. A stage or a
 * limit says when something starts and ends, as on the printed calendar (`marksOnlyLimits`). A
 * long window, such as a deadline registered as the whole stage it closes, would otherwise cover
 * weeks with strips and hide the dates within them (on paper a deadline has no color and paints
 * no cell), so the reviewer's calendar draws only where the window opens and where it closes.
 * Vacations, recesses and holidays keep their strip: seeing them across the weeks is the point.
 * The printed calendar keeps its own rule; this one only changes how the review draws a date.
 */
export function drawnByLimits(event: DrawnEvent) {
  if (event.start === event.end) return false;
  if (marksOnlyLimits(event)) return true;
  const days = (parseDate(event.end) - parseDate(event.start)) / DAY + 1;
  return days > LONG_DATE_DAYS && !spannedCategories.has(eventCategory(event));
}

/**
 * Every date of the projection and every limit of a period, once. A campus often registers the
 * same date once per offer: equal dates read as one, with their offers and criteria together. A
 * date drawn by its limits stays one date with its whole range; a period becomes its two limits,
 * since the criteria read each of them apart.
 */
export function reviewDates(
  state: TeachingState,
  events: readonly DrawnEvent[],
  criteria: readonly { id: string; dates: CriterionDates }[],
): ReviewDate[] {
  const ofEvent = new Map<string, Map<string, DateRole>>();
  const ofLimit = new Map<string, Map<string, DateRole>>();
  const rolesIn = (index: Map<string, Map<string, DateRole>>, key: string) => {
    const found = index.get(key) ?? new Map<string, DateRole>();
    index.set(key, found);
    return found;
  };
  for (const { id, dates } of criteria) {
    for (const event of dates.evidence) addRole(rolesIn(ofEvent, event), id, 'evidence');
    for (const event of dates.hints) addRole(rolesIn(ofEvent, event), id, 'hint');
    for (const event of dates.internal) addRole(rolesIn(ofEvent, event), id, 'internal');
    for (const limit of dates.limits)
      addRole(rolesIn(ofLimit, `${limit.period}:${limit.side}`), id, 'evidence');
  }
  const lines: Line[] = [
    ...events.map((event) => {
      const limits = drawnByLimits(event);
      return {
        key: event.id,
        // Its marks say which end they are: a name that already says so drops it.
        name: limits ? limitSubject(event.name) : event.name,
        start: event.start,
        end: event.end,
        ...(limits ? { drawn: 'limits' as const } : {}),
        ...paintedCategory(event),
        origin: event.institutional === true ? ('base' as const) : ('campus' as const),
        internal: isInternalDate(event),
        offerIds: new Set(event.offers),
        roles: ofEvent.get(event.id) ?? new Map<string, DateRole>(),
      };
    }),
    ...state.periods.flatMap((period) =>
      (['start', 'end'] as const).map((edge) => ({
        key: `period:${period.id}:${edge}`,
        name: periodLabel(period),
        start: period[edge],
        end: period[edge],
        edge,
        category: 'limite',
        origin: 'period' as const,
        internal: false,
        offerIds: new Set(associationOffers(period.association)),
        roles: ofLimit.get(`${period.id}:${edge}`) ?? new Map<string, DateRole>(),
      })),
    ),
  ];
  const merged = new Map<string, Line>();
  for (const line of lines) {
    const same = JSON.stringify([
      line.name,
      line.start,
      line.end,
      line.edge ?? '',
      line.drawn ?? '',
      line.category ?? '',
      line.origin,
      line.internal,
    ]);
    const kept = merged.get(same);
    if (!kept) {
      merged.set(same, { ...line, offerIds: new Set(line.offerIds), roles: new Map(line.roles) });
      continue;
    }
    for (const id of line.offerIds) kept.offerIds.add(id);
    for (const [criterion, role] of line.roles) addRole(kept.roles, criterion, role);
  }
  const offers = calendarOffers(state).map((offer) => offer.id);
  return [...merged.values()]
    .map(({ offerIds, roles: served, ...date }) => ({
      ...date,
      offers: offers.every((id) => offerIds.has(id))
        ? []
        : offers.filter((id) => offerIds.has(id)).map((id) => labelFor(state, id)),
      criteria: criteria
        .filter(({ id }) => served.has(id))
        .map(({ id }) => ({ id, as: served.get(id)! })),
    }))
    .sort(
      (a, b) =>
        a.start.localeCompare(b.start) ||
        a.end.localeCompare(b.end) ||
        a.name.localeCompare(b.name) ||
        a.key.localeCompare(b.key),
    );
}
