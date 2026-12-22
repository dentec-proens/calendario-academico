/** How the dates of a parecer read on its calendar: their label, their criterion and their weeks. */
import { categories } from '#src/domain/calendar/activities/categories.ts';
import { limitSubject } from '#src/domain/calendar/activities/day-marks.ts';
import { longRange, monthName } from '#src/domain/date-labels.ts';
import { addMonths, drawnSpans, monthEnd, monthOf, monthsBetween } from './calendar-grid.ts';
import type { ReviewSupport } from './review-values.ts';

export type ReviewDate = ReviewSupport['dates'][number];
export type DateLink = ReviewDate['criteria'][number];

/** A limit says which of the two it is: "Início — 1º semestre". */
export const limitLabel = (name: string, edge: 'start' | 'end') =>
  `${edge === 'start' ? 'Início' : 'Término'} — ${name}`;

/**
 * What a date is called. A limit of a period is one day and says which; a date drawn by its limits
 * is still the whole range, so only its marks on the grid say which end they are.
 */
export const dateLabel = (date: Pick<ReviewDate, 'name' | 'edge'>) =>
  date.edge ? limitLabel(date.name, date.edge) : date.name;

/** How a date serves a criterion, in the words the list of the criterion uses. */
export const roleLabels: Record<DateLink['as'], string> = {
  evidence: 'registro',
  hint: 'encontrada pelo nome',
  internal: 'data interna',
};

const origins: Record<ReviewDate['origin'], string> = {
  base: 'Base institucional',
  campus: 'Campus',
  period: 'Período do calendário',
};
export const originLabel = (date: Pick<ReviewDate, 'origin'>) => origins[date.origin];

/**
 * The criterion a date is drawn for: the open one when the date serves it, otherwise the one it
 * serves best, a registered date before one only found by name.
 */
export function mainLink(date: Pick<ReviewDate, 'criteria'>, open: string | null) {
  return (
    date.criteria.find((link) => link.id === open) ??
    (['evidence', 'hint', 'internal'] as const)
      .map((role) => date.criteria.find((link) => link.as === role))
      .find(Boolean)
  );
}

/** The dates a criterion reads as registered, in the order of the year: what its line of the list tells. */
export const registeredDates = <T extends Pick<ReviewDate, 'criteria'>>(
  dates: readonly T[],
  criterion: string,
) =>
  dates.filter((date) =>
    date.criteria.some((link) => link.id === criterion && link.as === 'evidence'),
  );

/** The category of a date as the legend of the printed calendar names it, when it has one. */
export const categoryName = (date: Pick<ReviewDate, 'category'>) =>
  categories.find(([key]) => key === date.category)?.[1];

/** The colour that category has on the printed calendar, for the mark of a date on the grid. */
export const categoryColor = (date: Pick<ReviewDate, 'category'>) =>
  categories.find(([key]) => key === date.category)?.[2] ?? undefined;

/** The whole date in words, for who does not see the grid: when, what, whose and for which criteria. */
export function dateDescription(date: ReviewDate, titleOf: (criterion: string) => string) {
  return [
    `${longRange(date)}: ${dateLabel(date)}`,
    ...(date.internal ? ['Data interna'] : []),
    originLabel(date),
    ...[categoryName(date)].flatMap((name) => (name ? [`Categoria: ${name}`] : [])),
    ...(date.offers.length ? [date.offers.join(', ')] : []),
    date.criteria.length
      ? `Critérios: ${date.criteria
          .map((link) =>
            link.as === 'evidence'
              ? titleOf(link.id)
              : `${titleOf(link.id)} (${roleLabels[link.as]})`,
          )
          .join('; ')}`
      : 'Nenhum critério lê esta data',
  ].join('. ');
}

/**
 * How far the calendar goes: the calendar year, and as far beyond it as its dates go, since a date of
 * another year registered for reference is still a date the reviewer reads.
 */
function reach(year: number, dates: readonly Pick<ReviewDate, 'start' | 'end'>[]) {
  const first = dates.reduce(
    (earliest, date) => (date.start < earliest ? date.start : earliest),
    `${year}-01-01`,
  );
  const last = dates.reduce(
    (latest, date) => (date.end > latest ? date.end : latest),
    `${year}-12-31`,
  );
  return { first, last };
}

/** The months the grid runs through and its year bar shows. */
export function calendarMonths(year: number, dates: readonly Pick<ReviewDate, 'start' | 'end'>[]) {
  const { first, last } = reach(year, dates);
  return monthsBetween(first, last);
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const monthWord = (month: string) => monthName(Number(month.slice(5, 7)));

/** "julho de 2027". */
export const monthTitle = (month: string) => `${monthWord(month)} de ${month.slice(0, 4)}`;

/** "Julho de 2027", the name of a month over its weeks. */
export const monthHeading = (month: string) => capitalized(monthTitle(month));

/** A month on the year bar: "jul", and "dez/26" for a month of another year. */
export const monthShort = (month: string, year: number) =>
  `${monthWord(month).slice(0, 3)}${Number(month.slice(0, 4)) === year ? '' : `/${month.slice(2, 4)}`}`;

export type MarkKind = 'open' | 'maybe';
export interface YearMark {
  kind: MarkKind;
  /** From the start of the month, in percent. */
  left: number;
  width: number;
}

/**
 * Where the marked dates fall in each month of the year bar, as a share of the month. A date that
 * crosses months marks each of them, and one drawn by its limits only its first and last days, as
 * on the grid; a single day keeps a width that still shows. The marks of the open criterion come
 * last, so they are drawn over those that may serve it.
 */
export function yearMarks<T extends Pick<ReviewDate, 'start' | 'end' | 'drawn'>>(
  months: readonly string[],
  dates: readonly T[],
  kind: (date: T) => MarkKind | null,
) {
  const marks = new Map<string, YearMark[]>(months.map((month) => [month, []]));
  const toDay = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  const marked = dates.flatMap((date) => {
    const of = kind(date);
    return of ? drawnSpans(date).map((span) => ({ date: span, of })) : [];
  });
  for (const { date, of } of marked.toSorted((a, b) =>
    a.of === b.of ? 0 : a.of === 'open' ? 1 : -1,
  )) {
    for (let month = monthOf(date.start); month <= monthOf(date.end); month = addMonths(month, 1)) {
      const list = marks.get(month);
      if (!list) continue;
      const opening = toDay(`${month}-01`);
      const length = toDay(monthEnd(month)) - opening + 1;
      const from = Math.max(toDay(date.start), opening) - opening;
      const to = Math.min(toDay(date.end), opening + length - 1) - opening + 1;
      const left = (from / length) * 100;
      list.push({
        kind: of,
        left,
        width: Math.min(Math.max(((to - from) / length) * 100, 6), 100 - left),
      });
    }
  }
  return marks;
}

/** The window wide enough for the criteria and the calendar in two columns. */
export const COLUMNS = '(min-width: 1100px)';

/**
 * The window in which the parecer keeps its calendar in view beside the criteria: wide enough for
 * the two columns and tall enough for the calendar to stay in place while the list scrolls.
 */
export const BESIDE = '(min-width: 1100px) and (min-height: 561px)';

/**
 * The date of the calendar a line of a criterion tells. Two dates may share a range, an internal
 * one on the day of an official one or the same stage of two offers, so the name and the kind the
 * line knows choose among them first. The line tells a range, so the date is the one with that
 * range; a period is on the calendar as its two limits, each a single day, and its line leads to
 * where it starts.
 */
export function dateOfRange<T extends Pick<ReviewDate, 'start' | 'end' | 'name' | 'internal'>>(
  dates: readonly T[],
  written: { start: string; end: string; name?: string; internal?: boolean },
) {
  // A date drawn by its limits drops from its name what its marks already say.
  const name = written.name === undefined ? undefined : limitSubject(written.name);
  const narrowed = (pool: readonly T[], keep: (date: T) => boolean) => {
    const kept = pool.filter(keep);
    return kept.length ? kept : pool;
  };
  const named = narrowed(dates, (date) => date.name === written.name || date.name === name);
  const pool =
    written.internal === undefined
      ? named
      : narrowed(named, (date) => date.internal === written.internal);
  return (
    pool.find((date) => date.start === written.start && date.end === written.end) ??
    pool.find((date) => date.start === written.start && date.end === date.start) ??
    pool.find((date) => date.start === written.start)
  );
}
