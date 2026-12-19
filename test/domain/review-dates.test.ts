import { expect, test } from 'vitest';
import { civilDate } from '../../src/domain/civil-date.ts';
import { drawnByLimits, LONG_DATE_DAYS } from '../../src/domain/reviews/dates.ts';
import { reviewSupport } from '../../src/domain/reviews/technical-support.ts';
import { calendarOffersFixture } from '../fixtures/calendar-offers.ts';
import { semesterLink } from '../helpers/activity-links.ts';

type Events = Parameters<typeof reviewSupport>[1];
const datesOf = (state: ReturnType<typeof calendarOffersFixture>, events: Events = state.events) =>
  reviewSupport({ id: 'synthetic', name: 'Calendário sintético', version: 1, state }, events).dates;
const day = (id: string, name: string, date: string, extra: object = {}) => ({
  id,
  name,
  start: civilDate(date),
  end: civilDate(date),
  effect: 'note' as const,
  category: 'evento',
  offers: ['integrado', 'graduacao', 'graduacao-2', 'graduacao-3'],
  ...extra,
});

test('the limits of periods read once per cycle and day, serving the criteria that read them', () => {
  const limits = datesOf(calendarOffersFixture()).filter((date) => date.origin === 'period');
  expect(
    limits.map(({ name, edge, start, offers, criteria }) => ({
      name,
      edge,
      start,
      offers,
      criteria: criteria.map((link) => link.id),
    })),
  ).toEqual([
    // Every offer starts the year on the same day, in the cycle of its own organization.
    {
      name: '1º semestre',
      edge: 'start',
      start: '2027-02-01',
      offers: ['Engenharia Elétrica', 'Tecnologia em Análise de Sistemas'],
      criteria: ['window', 'I'],
    },
    {
      name: 'ano letivo',
      edge: 'start',
      start: '2027-02-01',
      offers: ['Técnico integrado', 'Licenciatura em Química'],
      criteria: ['window', 'I'],
    },
    // Only the first start and the last end are the school year the norm sets a window for.
    {
      name: '1º semestre',
      edge: 'end',
      start: '2027-07-09',
      offers: ['Engenharia Elétrica', 'Tecnologia em Análise de Sistemas'],
      criteria: ['I'],
    },
    {
      name: '2º semestre',
      edge: 'start',
      start: '2027-07-26',
      offers: ['Engenharia Elétrica', 'Tecnologia em Análise de Sistemas'],
      criteria: ['I'],
    },
    {
      name: '2º semestre',
      edge: 'end',
      start: '2027-12-17',
      offers: ['Engenharia Elétrica', 'Tecnologia em Análise de Sistemas'],
      criteria: ['window', 'I'],
    },
    {
      name: 'ano letivo',
      edge: 'end',
      start: '2027-12-17',
      offers: ['Técnico integrado', 'Licenciatura em Química'],
      criteria: ['window', 'I'],
    },
  ]);
});

test('a stage is one date with its whole range, drawn by its first and last day', () => {
  const stage = datesOf(calendarOffersFixture()).filter((date) =>
    date.key.startsWith('integrado-stage-1'),
  );
  expect(stage).toEqual([
    {
      key: 'integrado-stage-1',
      name: '1ª etapa de avaliação — Técnico integrado',
      start: '2027-02-01',
      end: '2027-04-16',
      drawn: 'limits',
      // On paper its two days are painted as a limit, whatever the stage was registered as.
      category: 'limite',
      origin: 'campus',
      internal: false,
      offers: ['Técnico integrado'],
      criteria: [{ id: 'I', as: 'evidence' }],
    },
  ]);
});

test('a long deadline is drawn by its limits, a short one and a long vacation by every day', () => {
  const state = calendarOffersFixture();
  const span = (id: string, category: string, start: string, end: string) => ({
    ...day(id, `Data ${id}`, start, { category }),
    end: civilDate(end),
  });
  const dates = datesOf(state, [
    span('results', 'prazo', '2027-02-02', '2027-04-12'),
    span('diaries', 'prazo', '2027-05-03', '2027-05-07'),
    span('vacation', 'ferias', '2027-07-01', '2027-07-30'),
    span('recess', 'recesso', '2027-12-20', '2028-01-31'),
  ]);
  const drawn = (key: string) => dates.find((date) => date.key === key)!;
  // Seventy days of a deadline would cover ten weeks: it keeps its range, drawn at both ends.
  expect(drawn('results')).toMatchObject({
    start: '2027-02-02',
    end: '2027-04-12',
    drawn: 'limits',
  });
  expect(drawn('diaries').drawn).toBeUndefined();
  // Seeing a vacation or a recess across the weeks is the point, whatever its length.
  expect(drawn('vacation').drawn).toBeUndefined();
  expect(drawn('recess').drawn).toBeUndefined();
});

test('a date is drawn by its limits once it is longer than two weeks', () => {
  const span = (days: number, category = 'evento') => ({
    ...day('span', 'Data', '2027-03-01', { category }),
    end: civilDate(new Date(Date.UTC(2027, 2, days)).toISOString().slice(0, 10)),
  });
  expect(LONG_DATE_DAYS).toBe(14);
  expect(drawnByLimits(span(14))).toBe(false);
  expect(drawnByLimits(span(15))).toBe(true);
  expect(drawnByLimits(span(15, 'feriado'))).toBe(false);
  // A limit is drawn by its limits however short; a single day is only itself.
  expect(drawnByLimits(span(2, 'limite'))).toBe(true);
  expect(drawnByLimits(span(1, 'limite'))).toBe(false);
});

test('a date serves a criterion as the list of the criterion shows it', () => {
  const state = calendarOffersFixture();
  const plan = day('plan', 'Prazo de entrega do Plano de Ensino — 1º semestre', '2027-02-19', {
    category: 'prazo',
    activity: semesterLink('teaching-plan', 'first'),
  });
  const dates = datesOf(state, [
    ...state.events,
    plan,
    // Found by “ensino” alone, without a link: a hint for the events of the campus.
    day('fair', 'Feira de ensino, pesquisa e extensão', '2027-10-20'),
    day('meeting', 'Reunião interna sobre a feira de ensino', '2027-10-18', { internal: true }),
    day('visit', 'Visita técnica', '2027-06-10'),
  ]);
  const served = (key: string) => dates.find((date) => date.key === key)!;
  // The link makes the deadline evidence of art. 11, XII, and no hint of art. 11, XVII.
  expect(served('plan').criteria).toEqual([{ id: 'XII', as: 'evidence' }]);
  expect(served('fair').criteria).toContainEqual({ id: 'XVII', as: 'hint' });
  expect(served('meeting')).toMatchObject({ internal: true });
  expect(served('meeting').criteria).toContainEqual({ id: 'XVII', as: 'internal' });
  // A date no criterion reads is still on the calendar, as context.
  expect(served('visit')).toMatchObject({ criteria: [], offers: [] });
});

test('a date registered once per offer reads once, with its offers and criteria together', () => {
  const state = calendarOffersFixture();
  const results = (offer: string) =>
    day(
      `results-${offer}`,
      'Prazo de lançamento dos resultados (rendimento e frequência) da 1ª etapa',
      '2027-05-11',
      { category: 'prazo', offers: [offer] },
    );
  const merged = datesOf(state, [
    ...state.events,
    results('integrado'),
    results('graduacao'),
  ]).filter((date) => date.name.startsWith('Prazo de lançamento'));
  expect(merged).toHaveLength(1);
  expect(merged[0]).toMatchObject({
    key: 'results-integrado',
    offers: ['Técnico integrado', 'Licenciatura em Química'],
  });
  expect(merged[0].criteria).toContainEqual({ id: 'IX', as: 'hint' });
});

test('a teaching Saturday is evidence of its criterion, and the base keeps its origin', () => {
  const state = calendarOffersFixture();
  const dates = datesOf(state, [
    ...state.events,
    day('saturday', 'Sábado letivo — reposição', '2027-03-13', {
      effect: 'include',
      category: 'sabado',
    }),
    day('christmas', 'Natal', '2027-12-25', {
      category: 'feriado',
      institutional: true,
      evidence: 'Resolução 292, art. 2º',
    }),
  ]);
  expect(dates.find((date) => date.key === 'saturday')!.criteria).toContainEqual({
    id: 'saturdays',
    as: 'evidence',
  });
  expect(dates.find((date) => date.key === 'christmas')).toMatchObject({ origin: 'base' });
});
