import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { onceLink } from '../helpers/activity-links.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import {
  eventFromValues,
  emptyEvent,
  eventValues,
  activityDraft,
  type EventValues,
} from '../../web/features/calendar-editor/events/event-draft.ts';
import type { CalendarEvent } from '../../web/features/calendar-editor/types.ts';

const saved = (extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'saved',
  name: 'Registro salvo',
  start: civilDate('2027-05-10'),
  end: civilDate('2027-05-10'),
  effect: 'note',
  offers: ['integrado'],
  ...extra,
});
const edit = (base: CalendarEvent, change: Partial<EventValues> = {}) =>
  eventFromValues({ ...eventValues(base), ...change }, { id: base.id, base });

test('a record without category keeps it absent when its category is left as it was', () => {
  const base = saved({ effect: 'exclude' });
  expect(eventValues(base).category).toBe('recesso');
  const result = edit(base, { name: 'Recesso renomeado' });
  expect(result.category).toBeUndefined();
  expect(result).toMatchObject({ effect: 'exclude', name: 'Recesso renomeado' });
  expect(edit(base, { category: 'feriado' }).category).toBe('feriado');
});

test('the link is not a form value: the date command decides it from the context', () => {
  const base = saved({ activity: onceLink('family-meeting') });
  expect(eventValues(base)).not.toHaveProperty('activity');
  expect(edit(base, { name: 'Encontro revisado' })).not.toHaveProperty('activity');
});

test('saving the date form saves the offers chosen in it, as listed', () => {
  const base = saved({
    offers: ['integrado', 'graduacao'],
  });
  // The form starts from the listed offers, never from the current ones.
  expect(eventValues(base).offers).toEqual(['integrado', 'graduacao']);
  expect(edit(base).offers).toEqual(['integrado', 'graduacao']);
  expect(edit(base, { offers: ['graduacao'] }).offers).toEqual(['graduacao']);
  // A new campus date starts with every offer of the calendar.
  expect(
    eventFromValues(
      {
        ...emptyEvent(['integrado', 'graduacao']),
        name: 'Nova data do campus',
        start: '2027-05-11',
        end: '2027-05-11',
        effect: 'note',
      },
      { id: 'new' },
    ).offers,
  ).toEqual(['integrado', 'graduacao']);
});

test('the internal option (art. 18) is a form value: marking and unmarking keep ID, dates and offers', () => {
  const base = saved({ category: 'evento' });
  expect(eventValues(base).internal).toBe(false);
  const marked = edit(base, { internal: true });
  expect(marked).toMatchObject({
    id: base.id,
    start: base.start,
    end: base.end,
    offers: base.offers,
    internal: true,
  });
  const internal = { ...base, internal: true as const };
  expect(eventValues(internal).internal).toBe(true);
  const unmarked = edit(internal, { internal: false });
  expect(unmarked.internal).toBeUndefined();
  expect(unmarked).toMatchObject({ id: base.id, start: base.start, end: base.end });
  expect(emptyEvent(['integrado']).internal).toBe(false);
});

test('a campus week starts marked for every offer, as the norm recommends the whole community', () => {
  const offer = (id: 'integrado' | 'graduacao') =>
    ({
      id,
      kind: id,
      delivery: 'presencial',
      organization: 'anual',
      scope: { status: 'covered' },
      stages: { status: 'defined', perTerm: 3 },
    }) as const;
  const state = {
    year: 2027,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    offers: [offer('integrado'), offer('graduacao')],
    periods: [],
    events: [],
  } as never;
  const row = (id: string) => activityPlan(state).find((item) => item.id === id)!;
  expect(activityDraft(state, row('cultural-week')).offers).toEqual(['integrado', 'graduacao']);
  // The family meeting is required only on the integrated offer and is not recommended elsewhere.
  expect(activityDraft(state, row('family-meeting')).offers).toEqual(['integrado']);
});

test('an edited date leaves the municipal cause behind: it no longer extends any deadline', () => {
  const holiday = saved({ effect: 'exclude', deadlineExtensionCause: 'municipal-holiday' });
  expect(holiday.deadlineExtensionCause).toBe('municipal-holiday');
  expect(edit(holiday, { name: 'Feriado municipal' })).toMatchObject({
    name: 'Feriado municipal',
    deadlineExtensionCause: undefined,
  });
});
