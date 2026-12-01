import { expect, test } from 'vitest';
import { onceLink } from '../helpers/activity-links.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { evaluatePlan } from '../../src/domain/calendar/activities/plan-evaluation.ts';
import { validateActivityRecord } from '../../src/domain/calendar/activities/validation.ts';
import type { CalendarEvent } from '../../src/domain/calendar/model.ts';
import { calendarOffersFixture } from '../fixtures/calendar-offers.ts';

/**
 * Art. 11, VIII: the transfer notice is required in every offer. It is a date like any other, once
 * per calendar, recorded for the offers it reaches, and may be dated in the year before the calendar,
 * as a reference. Whether it comes before the academic period is left to the reviewer.
 */
const notice = (date: string, offers: string[] = ['integrado']): CalendarEvent => ({
  id: 'transfer-notice',
  name: 'Edital de transferência',
  start: civilDate(date),
  end: civilDate(date),
  effect: 'note',
  category: 'prazo',
  offers,
  activity: onceLink('admission-notice'),
});

const withNotice = (event: CalendarEvent) => {
  const state = calendarOffersFixture();
  state.events.push(event);
  return state;
};

const row = (state: ReturnType<typeof withNotice>, offerId: string) =>
  evaluatePlan(state).rows.find(
    (item) => item.offerId === offerId && item.requirement.id === 'admission-notice',
  )!;

test('a notice dated in the calendar year counts for each offer it reaches, whatever the period', () => {
  const state = withNotice(notice('2027-08-02', ['integrado', 'graduacao-2']));
  for (const offerId of ['integrado', 'graduacao-2'])
    expect(row(state, offerId)).toMatchObject({ coverage: 'complete', issues: [] });
});

test('a notice may be dated in the year before the calendar, as a reference', () => {
  const event = notice('2026-12-10');
  const state = withNotice(event);
  expect(() => validateActivityRecord(state, event)).not.toThrow();
  expect(row(state, 'integrado')).toMatchObject({ coverage: 'complete', issues: [] });
});

test('every covered offer requires the notice, and lacks it until a date reaches the offer', () => {
  const state = withNotice(notice('2027-01-15', ['integrado']));
  expect(row(state, 'integrado')).toMatchObject({
    applicability: 'required',
    coverage: 'complete',
  });
  expect(row(state, 'graduacao-2')).toMatchObject({
    applicability: 'required',
    coverage: 'pending',
  });
});
