import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { definedStage } from '../helpers/activity-links.ts';
import { calendarOffersFixture } from '../fixtures/calendar-offers.ts';
import { reviewSupport } from '../../src/domain/reviews/technical-support.ts';
import { normalizeOfferCalendar } from '../../src/domain/calendar/normalization/normalize.ts';

const support = (state: ReturnType<typeof calendarOffersFixture>) =>
  reviewSupport({ id: 'synthetic', name: 'Calendário sintético', version: 1, state }, state.events);

test('the parecer compares minima and window only for covered offers', () => {
  const state = calendarOffersFixture();
  state.offers[3].scope = { status: 'own-regulation' };
  for (const period of state.periods.filter(
    (item) =>
      item.association.status === 'defined' && item.association.offers.includes('graduacao-3'),
  )) {
    period.start = civilDate(
      period.association.status === 'defined' && period.association.term === 'first'
        ? '2027-01-01'
        : '2027-01-11',
    );
    period.end = civilDate(
      period.association.status === 'defined' && period.association.term === 'first'
        ? '2027-01-08'
        : '2027-01-15',
    );
  }
  const actual = support(state);
  expect(actual.criteria.find((item) => item.id === 'annual')?.initial.finding).toBe(
    'CONTAGEM_ALCANCADA',
  );
  expect(actual.criteria.find((item) => item.id === 'semester')?.suggestion).toBe('ATENDIDO');
  expect(actual.criteria.find((item) => item.id === 'window')?.suggestion).toBe('ATENDIDO');
});

test('pending semester stages retain every assessment-dependent binding while other data is edited', () => {
  const state = {
    schemaVersion: 7 as const,
    year: 2027,
    campus: 'Campus sintético',
    offers: [
      {
        id: 'graduacao',
        kind: 'graduacao' as const,
        delivery: 'a-conferir' as const,
        organization: 'semestral' as const,
      },
    ],
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [
      {
        id: 'first',
        name: '1º semestre',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-07-09'),
        association: { status: 'defined' as const, offers: ['graduacao'], term: 'first' as const },
      },
      {
        id: 'second',
        name: '2º semestre',
        start: civilDate('2027-07-26'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined' as const, offers: ['graduacao'], term: 'second' as const },
      },
    ],
    events: ['stage', 'results', 'council', 'pedagogical-meeting'].map((prefix) => ({
      id: prefix,
      name: prefix,
      start: civilDate('2027-03-01'),
      end: civilDate('2027-03-02'),
      effect: 'note' as const,
      offers: ['graduacao'],
      activity: definedStage(prefix, 'graduacao', 'annual', 1),
    })),
  };
  const before = structuredClone(state);
  const saved = normalizeOfferCalendar(state, before);
  expect(saved.offers[0].stages).toBeUndefined();
  expect(saved.events.map((event) => event.activity)).toEqual(
    before.events.map((event) => event.activity),
  );
  expect(state).toEqual(before);
});

test('an offer with its own regulation does not change the semester criterion of a covered annual offer', () => {
  const state = calendarOffersFixture();
  state.offers = state.offers.filter((offer) => ['graduacao', 'graduacao-3'].includes(offer.id));
  state.offers[1].scope = { status: 'own-regulation' };
  state.periods = state.periods.filter(
    (period) =>
      period.association.status === 'defined' &&
      period.association.offers.some((id) => state.offers.some((offer) => offer.id === id)),
  );
  state.events = [];
  const mixed = support(state).criteria.find((criterion) => criterion.id === 'semester')!;
  const annual = support({
    ...state,
    offers: state.offers.slice(0, 1),
    periods: state.periods.filter(
      (period) =>
        period.association.status === 'defined' && period.association.offers.includes('graduacao'),
    ),
  }).criteria.find((criterion) => criterion.id === 'semester')!;
  expect(mixed.initial).toEqual(annual.initial);
  expect(mixed.suggestion).toBe('NAO_APLICAVEL');
  expect(mixed.initial.finding).toBe('APLICABILIDADE');
});

test('dates under “Vínculo a conferir” are never linked dates of the criterion', () => {
  const state = calendarOffersFixture();
  const offer = state.offers[0].id;
  // A second date for the same stage: both become “Etapa duplicada”.
  state.events.push({
    id: 'linked-stage',
    name: '1ª etapa de avaliação — início e término',
    start: civilDate('2027-02-15'),
    end: civilDate('2027-05-17'),
    effect: 'note' as const,
    category: 'limite',
    offers: [offer],
    activity: definedStage('stage', offer, 'annual', 1),
    assessmentAutoStart: civilDate('2027-02-15'),
  });
  const criterion = support(state).criteria.find((item) => item.id === 'I')!;
  expect(JSON.stringify(criterion.evidence)).toContain('Etapa duplicada');
  const rows = criterion.evidence.kind === 'coverage' ? criterion.evidence.rows : [];
  const duplicated = rows.filter((row) =>
    row.warnings.some((warning) => warning.includes('Etapa duplicada')),
  );
  expect(duplicated.length).toBeGreaterThan(0);
  expect(duplicated.flatMap((row) => row.dates)).toEqual([]);
});
