/**
 * The grid the review calendar draws: weeks from Sunday to Saturday, as the printed calendar, with
 * each date as a strip across the days it takes. A date that crosses a week becomes one segment per
 * week, and segments of the same week never share a lane while their days overlap.
 *
 * Nothing is left out: a week has as many lanes as its dates need, since a reviewer who cannot see a
 * date cannot assess it. A date drawn by its limits is the exception that proves it: it is still
 * there, as a mark on its first day and another on its last, and the days between stay free.
 */

const DAY = 86_400_000;

/** Civil dates as whole days, so no time zone or daylight saving shifts a week. */
const toDay = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const weekday = (day: number) => new Date(day * DAY).getUTCDay();

export interface GridDate {
  start: string;
  end: string;
  drawn?: 'limits';
}

/** Where a date is drawn: its whole range, or its first and last days apart, each a limit. */
export function drawnSpans({ start, end, drawn }: GridDate) {
  return drawn === 'limits' && start < end
    ? [
        { start, end: start, edge: 'start' as const },
        { start: end, end, edge: 'end' as const },
      ]
    : [{ start, end, edge: undefined }];
}

export interface WeekSegment<T> {
  item: T;
  /** 1 (Sunday) to 7 (Saturday). */
  column: number;
  span: number;
  /** From 0, top to bottom. */
  lane: number;
  /** The days after it left free in its lane, where a label too long for its own days may go on. */
  room: number;
  /** The date started before this week, or goes on after it. */
  continued: { before: boolean; after: boolean };
  /** For a date drawn by its limits, which of the two this one-day mark is. */
  edge?: 'start' | 'end';
}

export interface GridWeek<T> {
  /** The seven civil dates of the week, from Sunday. */
  days: string[];
  segments: WeekSegment<T>[];
  lanes: number;
}

/** The Sunday that opens the week of `date`. */
export const weekStart = (date: string) => {
  const day = toDay(date);
  return fromDay(day - weekday(day));
};

/** How many weeks go from the week of `from` to the week of `to`, both counted. */
export const weeksBetween = (from: string, to: string) =>
  (toDay(weekStart(to)) - toDay(weekStart(from))) / 7 + 1;

/** `2027-07`, the month of a civil date. */
export const monthOf = (date: string) => date.slice(0, 7);

/**
 * The weeks from `from` (any day of the first one), each with the segments of the dates that reach
 * it. `rank` orders who takes the upper lanes: lower first, then earlier, then longer.
 */
export function weekRows<T extends GridDate>(
  from: string,
  count: number,
  items: readonly T[],
  rank: (item: T) => number = () => 0,
): GridWeek<T>[] {
  const first = toDay(weekStart(from));
  const spans = items
    .flatMap((item) =>
      drawnSpans(item).map(({ start, end, edge }) => ({
        item,
        start: toDay(start),
        end: toDay(end),
        edge,
      })),
    )
    .filter(({ start, end }) => end >= start);
  return Array.from({ length: count }, (_, index) => {
    const open = first + 7 * index;
    const close = open + 6;
    const reaching = spans
      .filter(({ start, end }) => end >= open && start <= close)
      .map(({ item, start, end, edge }) => ({
        item,
        column: Math.max(start, open) - open + 1,
        last: Math.min(end, close) - open + 1,
        continued: { before: start < open, after: end > close },
        edge,
      }))
      .toSorted(
        (a, b) =>
          rank(a.item) - rank(b.item) ||
          a.column - b.column ||
          b.last - b.column - (a.last - a.column),
      );
    // The last column each lane holds: a segment takes the first lane free at its first day.
    const taken: number[] = [];
    const laid = reaching.map(({ item, column, last, continued, edge }) => {
      let lane = taken.findIndex((until) => until < column);
      if (lane < 0) lane = taken.length;
      taken[lane] = last;
      return { item, column, span: last - column + 1, lane, continued, edge };
    });
    const segments = laid.map((segment) => {
      const end = segment.column + segment.span;
      const next = laid
        .filter((other) => other.lane === segment.lane && other.column >= end)
        .reduce((nearest, other) => Math.min(nearest, other.column), 8);
      return { ...segment, room: next - end };
    });
    return {
      days: Array.from({ length: 7 }, (_, offset) => fromDay(open + offset)),
      segments,
      lanes: taken.length,
    };
  });
}

/** The month `count` months after `month` (before, when negative): `2027-12` + 1 is `2028-01`. */
export function addMonths(month: string, count: number) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The last civil date of a month: `2027-02` ends on `2027-02-28`. */
export const monthEnd = (month: string) => fromDay(toDay(`${addMonths(month, 1)}-01`) - 1);

/** The months from the month of `from` to the month of `to`, both counted. */
export function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  for (let month = monthOf(from); month <= monthOf(to); month = addMonths(month, 1))
    months.push(month);
  return months;
}

/** The weeks that hold the days of `months`, from the Sunday before the first one. */
export function calendarWeeks<T extends GridDate>(
  months: readonly string[],
  items: readonly T[],
  rank?: (item: T) => number,
) {
  const first = months[0];
  const last = months.at(-1);
  if (!first || !last) return [];
  const from = `${first}-01`;
  return weekRows(from, weeksBetween(from, monthEnd(last)), items, rank);
}
