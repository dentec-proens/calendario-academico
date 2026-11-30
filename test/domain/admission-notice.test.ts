import { expect, test } from 'vitest';
import { cycleLink } from '../helpers/activity-links.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { evaluatePlan } from '../../src/domain/calendar/activities/plan-evaluation.ts';
import {
  nextYearNotice,
  periodStartIssues,
  validateActivityRecord,
} from '../../src/domain/calendar/activities/validation.ts';
import type { AcademicTerm } from '../../src/domain/calendar/config.ts';
import type { CalendarEvent } from '../../src/domain/calendar/model.ts';
import { calendarOffersFixture } from '../fixtures/calendar-offers.ts';

/**
 * Art. 11, VIII: the transfer notice is a date like any other, linked to the cycle it precedes. In
 * each offer it reaches, it ends before that offer's period of the cycle starts.
 */
const notice = (
  term: AcademicTerm,
  date: string,
  offers: string[] = ['integrado'],
): CalendarEvent => ({
  id: 'transfer-notice',
  name: 'Edital de transferência',
  start: civilDate(date),
  end: civilDate(date),
  effect: 'note',
  category: 'prazo',
  offers,
  activity: cycleLink('admission-notice', term),
});

const withNotice = (event: CalendarEvent) => {
  const state = calendarOffersFixture();
  state.events.push(event);
  return state;
};

const row = (state: ReturnType<typeof withNotice>, offerId: string, id: string) =>
  evaluatePlan(state).rows.find((item) => item.offerId === offerId && item.requirement.id === id)!;

test('a notice that ends once its cycle has started is refused, as the form says while it is typed', () => {
  const late = notice('annual', '2027-02-01');
  const state = withNotice(late);
  expect(periodStartIssues(state, late, 'annual')).toEqual([
    expect.objectContaining({ offerId: 'integrado', period: state.periods[0] }),
  ]);
  expect(row(state, 'integrado', 'admission-notice-0')).toMatchObject({
    coverage: 'partial',
    issues: [
      {
        check: 'admission-before-period',
        detail: `Publique antes do início do período “Ano letivo”, em 1 de fevereiro de 2027. ${nextYearNotice}`,
        eventId: 'transfer-notice',
      },
    ],
  });
  const early = notice('annual', '2027-01-29');
  const fulfilled = withNotice(early);
  expect(periodStartIssues(fulfilled, early, 'annual')).toEqual([]);
  expect(row(fulfilled, 'integrado', 'admission-notice-0')).toMatchObject({
    coverage: 'complete',
    issues: [],
  });
});

test('each offer is compared with the start of its own period of the cycle', () => {
  const event = notice('second', '2027-08-02', ['graduacao-2', 'graduacao-3']);
  const state = withNotice(event);
  state.periods.find((period) => period.id === 'graduacao-3-second')!.start =
    civilDate('2027-08-09');
  expect(periodStartIssues(state, event, 'second').map((issue) => issue.offerId)).toEqual([
    'graduacao-2',
  ]);
  expect(row(state, 'graduacao-2', 'admission-notice-2').issues).toEqual([
    expect.objectContaining({ check: 'admission-before-period' }),
  ]);
  expect(row(state, 'graduacao-3', 'admission-notice-2').issues).toEqual([]);
});

test('a notice may be dated in the year before the calendar, as a reference', () => {
  const event = notice('annual', '2026-12-10');
  const state = withNotice(event);
  expect(() => validateActivityRecord(state, event)).not.toThrow();
  expect(row(state, 'integrado', 'admission-notice-0')).toMatchObject({
    coverage: 'complete',
    issues: [],
  });
});

test('an offer without a period in the cycle has no start to compare', () => {
  const event = notice('annual', '2027-03-01');
  const state = withNotice(event);
  state.periods = state.periods.filter((period) => period.id !== 'integrado-annual');
  expect(periodStartIssues(state, event, 'annual')).toEqual([]);
  expect(
    row(state, 'integrado', 'admission-notice-0').issues.map((issue) => issue.check),
  ).not.toContain('admission-before-period');
});
