import { compactRange } from '../date-labels.ts';
import { evaluateCalendar } from './counting/evaluation.ts';
import { projectDates, type InstitutionalEventSnapshot } from './model.ts';
import { applyObservances } from './observances.ts';
import { labelFor } from './offers.ts';

type CountedState = Parameters<typeof evaluateCalendar>[0] &
  Parameters<typeof applyObservances>[1] &
  Parameters<typeof labelFor>[0] & {
    weekConfirmed?: boolean;
    events: Parameters<typeof projectDates>[1];
  };

interface EventChanges {
  added: readonly InstitutionalEventSnapshot[];
  removed: readonly InstitutionalEventSnapshot[];
  changed: readonly { before: InstitutionalEventSnapshot; after: InstitutionalEventSnapshot }[];
}

/** Each institutional event that differs from a stored copy, in one line. */
export function eventChangeItems({ added, removed, changed }: EventChanges, year: number) {
  const dateRange = (dates: { start: string; end: string }) => compactRange(dates, year);
  return [
    ...added.map((event) => `Incluído: ${event.name}, ${dateRange(event)}.`),
    ...removed.map((event) => `Retirado: ${event.name}, ${dateRange(event)}.`),
    ...changed.map(({ before, after }) =>
      dateRange(before) === dateRange(after)
        ? `Alterado: ${after.name}.`
        : `Alterado: ${after.name}, de ${dateRange(before)} para ${dateRange(after)}.`,
    ),
  ];
}

/** Offer by offer, since a new event can reach only one. Silent when the calendar cannot be counted. */
export function teachingDayEffects(
  state: CountedState,
  stored: InstitutionalEventSnapshot[],
  current: InstitutionalEventSnapshot[],
) {
  if (!state.weekConfirmed || !state.periods.length) return [];
  const totals = (events: InstitutionalEventSnapshot[]) =>
    evaluateCalendar(state, projectDates(applyObservances(events, state), state.events)).byOffer;
  try {
    const before = totals(stored);
    const after = totals(current);
    return Object.entries(after).flatMap(([id, { total }]) => {
      const previous = before[id]?.total;
      return previous === undefined || previous === total
        ? []
        : [`Dias letivos de ${labelFor(state, id)}: de ${previous} para ${total}.`];
    });
  } catch {
    return [];
  }
}
