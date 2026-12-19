/**
 * The dates a closed criterion tells on its line of the list: short and numeric, so the column of
 * dates reads at a glance beside the titles ("17–21/05 · 13–17/09"). The words of the dates, with
 * the month named, stay in what the open criterion shows.
 */
type DateRange = { readonly start: string; readonly end: string };

/** How many dates a line shows before it only counts the others. */
const shown = 2;

const pad = (date: string) => ({ day: date.slice(8, 10), month: date.slice(5, 7) });
/** The year appears only for a date outside the calendar's year, in two digits. */
const year = (date: string, calendarYear: number) =>
  Number(date.slice(0, 4)) === calendarYear ? '' : `/${date.slice(2, 4)}`;

/** "19/02", "17–21/05", "28/02–03/03"; "20/12/26–08/01" across the turn of the year. */
export function numericRange({ start, end }: DateRange, calendarYear: number) {
  const first = pad(start);
  const last = pad(end);
  const lastLabel = `${last.day}/${last.month}${year(end, calendarYear)}`;
  if (start === end) return lastLabel;
  if (start.slice(0, 7) === end.slice(0, 7)) return `${first.day}–${lastLabel}`;
  return `${first.day}/${first.month}${year(start, calendarYear)}–${lastLabel}`;
}

/**
 * The first dates of a criterion and how many more it has. The same span registered for several
 * offers reads once: the line tells when, the open criterion tells for whom.
 */
export function lineDates(dates: readonly DateRange[], calendarYear: number) {
  const labels = [...new Set(dates.map((date) => numericRange(date, calendarYear)))];
  return { labels: labels.slice(0, shown), more: Math.max(0, labels.length - shown) };
}
