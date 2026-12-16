import { expect, test } from 'vitest';
import { civilDate } from '../../src/domain/civil-date.ts';
import {
  announcedRuleChanges,
  calendarYears,
  equivalentRulesets,
  policyFor,
} from '../../src/domain/policies/registry.ts';
import { assessmentCounts } from '../../src/domain/reviews/criteria.ts';
import { measuredCriteria } from '../../src/domain/reviews/evidence.ts';
import { applyObservances } from '../../src/domain/calendar/observances.ts';
import { projectDates } from '../../src/domain/calendar/model.ts';
import { inheritedEvents, initialCatalogue } from '../../src/domain/institution/catalogue.ts';
import { reviewSupport } from '../../src/domain/reviews/technical-support.ts';
import { reviewDocument } from '../../src/printing/review-export.ts';
import { calendarOffersFixture } from '../fixtures/calendar-offers.ts';
import { definedStage, semesterLink } from '../helpers/activity-links.ts';

const support = (state: ReturnType<typeof calendarOffersFixture>) =>
  reviewSupport({ id: 'synthetic', name: 'Calendário sintético', version: 1, state }, state.events);
const criterionOf = (result: ReturnType<typeof support>, id: string) =>
  result.criteria.find((criterion) => criterion.id === id)!;
/** The dates linked to the activities of a criterion, as its coverage rows show them. */
const linkedDates = (criterion: ReturnType<typeof criterionOf>) =>
  criterion.evidence.kind === 'coverage' ? criterion.evidence.rows.flatMap((row) => row.dates) : [];

test('every review policy declares the criteria the system measures', () => {
  for (const year of calendarYears) {
    const ids = policyFor(year).review.criteria.map((criterion) => criterion.id);
    expect(ids).toEqual(expect.arrayContaining(Object.keys(measuredCriteria)));
  }
});

test('counts carry each offer, its minimum and its result, without repeating the offer', () => {
  const result = support(calendarOffersFixture());
  const annual = criterionOf(result, 'annual').evidence;
  expect(annual.kind).toBe('counts');
  if (annual.kind !== 'counts') return;
  expect(annual.rows.every((row) => row.minimum === 200 && row.met !== null)).toBe(true);
  const semester = criterionOf(result, 'semester').evidence;
  expect(semester.kind).toBe('counts');
  if (semester.kind !== 'counts') return;
  const semestral = semester.rows.filter((row) => row.period === '1º semestre');
  expect(semestral.length).toBeGreaterThan(0);
  expect(semestral.every((row) => !row.period!.includes(row.offer))).toBe(true);
  // An annual offer next to a semester one has no semester minimum, so its row has no result.
  expect(
    semester.rows.filter((row) => row.period === 'ano letivo').map((row) => row.minimum),
  ).toEqual(expect.arrayContaining([null]));
});

test('a semester offer without two semesters is a problem of the count', () => {
  const state = calendarOffersFixture();
  const secondOf2 = state.periods.findIndex(
    (period) =>
      period.association.status === 'defined' &&
      period.association.offers.includes('graduacao-2') &&
      period.association.term === 'second',
  );
  state.periods.splice(secondOf2, 1);
  const semester = criterionOf(support(state), 'semester');
  expect(semester.evidence).toMatchObject({
    kind: 'counts',
    issue: expect.stringContaining('Engenharia Elétrica') as string,
  });
  expect(semester.suggestion).toBe('NAO_ATENDIDO');
});

test('the school year is compared only when the scope allows it', () => {
  const state = calendarOffersFixture();
  expect(criterionOf(support(state), 'window').evidence).toMatchObject({
    kind: 'dates',
    state: 'compared',
    withinWindow: true,
  });
  state.periods[0].start = civilDate('2027-03-01');
  state.periods[0].end = civilDate('2027-12-31');
  const outside = criterionOf(support(state), 'window');
  expect(outside.evidence).toMatchObject({ withinWindow: false });
  expect(outside.suggestion).toBe('NAO_ATENDIDO');
});

test('an unconfirmed scope is said once and leaves no suggestion', () => {
  const state = calendarOffersFixture();
  delete state.offers[0].scope;
  const result = support(state);
  expect(result.scopeConfirmed).toBe(false);
  expect(result.criteria.every((criterion) => criterion.suggestion === null)).toBe(true);
  expect(criterionOf(result, 'window').evidence).toMatchObject({ kind: 'dates', state: 'scope' });
});

test('an unavailable count says why', () => {
  const state = calendarOffersFixture();
  state.weekdays = [];
  state.weekConfirmed = false;
  const evidence = criterionOf(support(state), 'annual').evidence;
  expect(evidence.kind).toBe('unavailable');
  if (evidence.kind === 'unavailable') expect(evidence.reason).not.toMatch(/^Contagem/);
});

test('a provisional count is marked and leaves no suggestion', () => {
  const state = calendarOffersFixture();
  state.weekConfirmed = false;
  const annual = criterionOf(support(state), 'annual');
  expect(annual.evidence).toMatchObject({ kind: 'counts', provisional: true });
  expect(annual.suggestion).toBeNull();
});

test('the minutes are checked in the process, and no holiday reads as one', () => {
  const state = calendarOffersFixture();
  const minutes = criterionOf(
    reviewSupport({ id: 's', name: 'S', version: 1, state }, [
      ...state.events,
      {
        id: 'christmas',
        name: 'Natal',
        start: civilDate('2027-12-25'),
        end: civilDate('2027-12-25'),
        category: 'feriado',
        offers: ['integrado'],
        evidence: '',
      },
    ]),
    'minutes',
  );
  expect(minutes.evidence).toEqual({ kind: 'documental' });
  expect(minutes.candidates).toEqual([]);
  expect(minutes.toCheck[0]).toContain('Art. 15');
});

test('what is not evaluated comes from the policy', () => {
  const { notEvaluated } = support(calendarOffersFixture());
  expect(notEvaluated.some((device) => device.startsWith('Art. 15'))).toBe(true);
});

const reviewOf = (entries: { id: string; status: string; reviewed: boolean }[]) => ({
  entries: entries.map((entry) => ({ ...entry, notes: '' })) as Parameters<
    typeof reviewDocument
  >[1]['entries'],
  reviewer: { name: 'Revisor' },
  revision: 1,
  catalogueRevision: 1,
  rulesetVersion: 'consup-292-2027-v8',
});

test('the export tells a human assessment from a suggestion saved before this interface', () => {
  const state = calendarOffersFixture();
  const { text, body } = reviewDocument(
    { state },
    reviewOf([
      { id: 'annual', status: 'ATENDIDO', reviewed: true },
      { id: 'semester', status: 'ATENDIDO', reviewed: false },
      { id: 'window', status: 'PENDENTE', reviewed: false },
    ]),
  );
  expect(text).toContain('Atendido — proposta automática, não confirmada');
  expect(text).toMatch(/^Atendido$/m);
  expect(text).not.toContain('A avaliar — ');
  expect(text).toContain('Conjunto de regras: consup-292-2027-v8');
  expect(text).toContain('pelo menos 200 dias letivos');
  expect(text).not.toContain('Referência do modelo');
  // The item heads its cell and the source reads as a reference, also once pasted into the SEI.
  expect(body).toMatch(/<td[^>]*><strong>[^<]+<\/strong><br>[^<]+<br><em style="[^"]+">Fonte: /);
  // The situation heads its cell; with no observation, nothing follows it.
  expect(body).toContain('<strong>Atendido</strong></td>');
  expect(text).not.toContain('\n\n\n');
});

test('a review of the previous version keeps holding under the wording version', () => {
  expect(equivalentRulesets('consup-292-2027-v8', 'consup-292-2027-v9')).toBe(true);
  expect(announcedRuleChanges('consup-292-2027-v9', '2026-11-05T12:00:00.000Z')).toEqual([]);
});

test('a name match stays apart from the dates linked to the activity', () => {
  const state = calendarOffersFixture();
  const unlinked = {
    id: 'unlinked',
    name: 'Natal - conselho extraordinário de confraternização',
    start: civilDate('2027-12-20'),
    end: civilDate('2027-12-20'),
    category: 'evento',
    offers: ['integrado'],
    evidence: '',
  };
  const result = reviewSupport({ id: 's', name: 'S', version: 1, state }, [
    ...state.events,
    unlinked,
  ]);
  const council = criterionOf(result, 'XV');
  expect(council.evidence.kind).toBe('coverage');
  expect(council.candidates.map((record) => record.id)).toEqual(['unlinked']);
  expect(linkedDates(council).map((date) => date.name)).not.toContain(unlinked.name);
  expect(linkedDates(criterionOf(result, 'I')).length).toBeGreaterThan(0);
});

test('a date that counts for another criterion is no hint for this one', () => {
  const state = calendarOffersFixture();
  const plan = {
    id: 'teaching-plan-1',
    name: 'Prazo de entrega do Plano de Ensino — 1º semestre',
    start: civilDate('2027-02-19'),
    end: civilDate('2027-02-19'),
    effect: 'note' as const,
    category: 'prazo',
    offers: state.offers.map((offer) => offer.id),
    activity: semesterLink('teaching-plan', 'first'),
  };
  const { activity: _link, ...unlinked } = { ...plan, id: 'teaching-plan-unlinked' };
  const result = reviewSupport({ id: 's', name: 'S', version: 1, state }, [
    ...state.events,
    plan,
    unlinked,
  ]);
  // “Ensino” in its name matches the events of art. 11, XVII; the link makes it evidence of XII.
  expect(linkedDates(criterionOf(result, 'XII'))).toContainEqual({
    name: plan.name,
    start: plan.start,
    end: plan.end,
  });
  const hints = criterionOf(result, 'XVII').candidates.map((record) => record.id);
  expect(hints).toContain(unlinked.id);
  expect(hints).not.toContain(plan.id);
});

test('an activity row reads under its title, with its slot and its own dates', () => {
  const state = calendarOffersFixture();
  state.events.push({
    id: 'results-integrado-1',
    name: 'Prazo de lançamento dos resultados da 1ª etapa',
    activity: definedStage('results', 'integrado', 'annual', 1),
    offers: ['integrado'],
    start: civilDate('2027-05-11'),
    end: civilDate('2027-05-11'),
    effect: 'note' as const,
    category: 'prazo',
  });
  const evidence = criterionOf(support(state), 'IX').evidence;
  expect(evidence.kind).toBe('coverage');
  if (evidence.kind !== 'coverage') return;
  const first = evidence.rows.find(
    (row) => row.offer === 'Técnico integrado' && row.slot === '1ª etapa',
  );
  expect(first).toMatchObject({
    title: expect.stringMatching(
      /^Prazo de lançamento dos resultados .* de cada etapa — /,
    ) as string,
    dates: [
      {
        name: 'Prazo de lançamento dos resultados da 1ª etapa',
        start: '2027-05-11',
        end: '2027-05-11',
      },
    ],
  });
});

test('a row of a semester or cycle reads its slot; an activity asked once, its name alone', () => {
  const result = support(calendarOffersFixture());
  const rows = (id: string) => {
    const evidence = criterionOf(result, id).evidence;
    return evidence.kind === 'coverage' ? evidence.rows : [];
  };
  expect(rows('XII')).toContainEqual(
    expect.objectContaining({ title: 'Prazo de entrega do PIT', slot: '1º semestre' }),
  );
  expect(rows('X')).toContainEqual(
    expect.objectContaining({
      title: 'Prazo de lançamento do resultado final (rendimento e frequência)',
      slot: 'ano letivo',
    }),
  );
  expect(rows('XVII')).toContainEqual(
    expect.objectContaining({
      title: 'Eventos de ensino, pesquisa, extensão e inovação do campus',
      slot: null,
    }),
  );
});

test('holidays read by date, apart by who set them, with the base date of a moved observance', () => {
  const state = calendarOffersFixture();
  const date = (id: string, name: string, day: string, extra: object = {}) => ({
    id,
    name,
    start: civilDate(day),
    end: civilDate(day),
    category: 'feriado',
    offers: ['integrado'],
    ...extra,
  });
  const base = { institutional: true, evidence: 'Resolução 292, art. 2º' };
  const result = reviewSupport({ id: 's', name: 'S', version: 1, state }, [
    date('christmas', 'Natal', '2027-12-25', base),
    date('patron', 'Feriado - Padroeira do município', '2027-09-08'),
    date('teacher', 'Dia do Professor', '2027-10-13', {
      ...base,
      originalStart: civilDate('2027-10-15'),
    }),
    date('new-year', 'Confraternização Universal', '2027-01-01', base),
  ]);
  const holidays = criterionOf(result, 'II').candidates;
  expect(holidays.map((record) => record.id)).toEqual([
    'new-year',
    'patron',
    'teacher',
    'christmas',
  ]);
  expect(holidays.find((record) => record.id === 'patron')).toMatchObject({
    origin: 'campus',
    category: 'feriado',
  });
  expect(holidays.find((record) => record.id === 'teacher')).toMatchObject({
    origin: 'base',
    category: 'feriado',
    baseStart: '2027-10-15',
  });
  expect(holidays.find((record) => record.id === 'christmas')).not.toHaveProperty('baseStart');
});

test('observances from the real base: only a moved date shows its base date', () => {
  const state = calendarOffersFixture();
  const holidaysWith = (observanceDates: Record<string, ReturnType<typeof civilDate>>) => {
    const base = applyObservances(inheritedEvents(initialCatalogue(), 2027, state.offers), {
      year: 2027,
      observanceDates,
    });
    const events = projectDates(base, state.events);
    return criterionOf(
      reviewSupport({ id: 's', name: 'S', version: 1, state }, events),
      'II',
    ).candidates.filter((record) => record.origin === 'base');
  };
  // A choice equal to the base date is no adjustment, even though the base date is kept aside.
  const kept = holidaysWith({ 'public-servant-day': civilDate('2027-10-28') });
  expect(kept.find((record) => record.id === 'inst:ifpr2027-17')).not.toHaveProperty('baseStart');
  const moved = holidaysWith({
    'teacher-day': civilDate('2027-10-13'),
    'public-servant-day': civilDate('2027-10-29'),
  });
  expect(moved.find((record) => record.id === 'inst:ifpr2027-16')).toMatchObject({
    start: '2027-10-13',
    baseStart: '2027-10-15',
  });
  // On 29/10 the moved Servidor and the recess of the base share the day, in that order.
  expect(
    moved.filter((record) => record.start === '2027-10-29').map((record) => record.id),
  ).toEqual(['inst:ifpr2027-17', 'inst:ifpr2027-18']);
  expect(moved.find((record) => record.id === 'inst:ifpr2027-17')).toMatchObject({
    baseStart: '2027-10-28',
  });
  expect(moved.find((record) => record.id === 'inst:ifpr2027-18')).not.toHaveProperty('baseStart');
  const starts = moved.map((record) => record.start);
  expect(starts).toEqual(starts.toSorted());
});

test('without stages to cover, periods read by offer, so rows of several offers do not collide', () => {
  const fixture = calendarOffersFixture();
  // Defined stages bring their coverage under criterion I; without them, the periods are listed.
  const state = {
    ...fixture,
    offers: fixture.offers.map((offer) => ({ ...offer, stages: undefined })),
  };
  const evidence = criterionOf(support(state), 'I').evidence;
  expect(evidence.kind).toBe('dates');
  if (evidence.kind !== 'dates') return;
  expect(evidence.state).toBe('listed');
  const labels = evidence.rows.map((row) => row.label);
  expect(new Set(labels).size).toBe(labels.length);
  const empty = criterionOf(support({ ...state, periods: [] }), 'I').evidence;
  expect(empty).toEqual({ kind: 'dates', state: 'empty', rows: [] });
});

test('an offer outside the norm is not accused of missing semesters', () => {
  const state = calendarOffersFixture();
  state.offers[2].scope = { status: 'own-regulation' };
  const second = state.periods.findIndex(
    (period) =>
      period.association.status === 'defined' &&
      period.association.offers.includes('graduacao-2') &&
      period.association.term === 'second',
  );
  state.periods.splice(second, 1);
  const evidence = criterionOf(support(state), 'semester').evidence;
  expect(evidence).toMatchObject({ kind: 'counts' });
  expect(JSON.stringify(evidence)).not.toContain('sem exatamente dois');
});

test('history counts a suggestion saved without an assessment as pending', () => {
  expect(
    assessmentCounts([
      { status: 'ATENDIDO', reviewed: true },
      { status: 'ATENDIDO', reviewed: false },
      { status: 'PENDENTE', reviewed: false },
    ]),
  ).toEqual({ ATENDIDO: 1, PENDENTE: 2 });
});

test('the scope of a criterion says per offer what the norm asks, with its reason when optional', () => {
  const council = criterionOf(support(calendarOffersFixture()), 'XIII');
  // Every stage is asked of the integrated offer only; the others may register them.
  expect(council.scope).toEqual([
    { applicability: 'required', offers: ['Técnico integrado'], note: null },
    {
      applicability: 'optional',
      offers: [
        'Licenciatura em Química',
        'Engenharia Elétrica',
        'Tecnologia em Análise de Sistemas',
      ],
      note: 'Exigido por etapa apenas no técnico integrado; cadastro permitido.',
    },
  ]);
  // An offer asked for one activity of the criterion is required, though others are optional.
  const reenrolment = criterionOf(support(calendarOffersFixture()), 'V').scope;
  expect(reenrolment.find((group) => group.applicability === 'required')?.offers).toContain(
    'Licenciatura em Química',
  );
});

test('art. 11, VII, asks nothing of integrated offers and suggests it does not apply to them alone', () => {
  const mixed = criterionOf(support(calendarOffersFixture()), 'VII');
  expect(mixed.scope).toEqual([
    {
      applicability: 'required',
      offers: [
        'Licenciatura em Química',
        'Engenharia Elétrica',
        'Tecnologia em Análise de Sistemas',
      ],
      note: null,
    },
  ]);
  expect(mixed.suggestion).toBeNull();
  const state = calendarOffersFixture();
  const integrated = (offers: readonly string[]) => offers.every((id) => id === 'integrado');
  state.offers = state.offers.filter((offer) => offer.kind === 'integrado');
  state.periods = state.periods.filter(
    (period) => period.association.status === 'defined' && integrated(period.association.offers),
  );
  state.events = state.events.filter((event) => integrated(event.offers));
  const alone = criterionOf(support(state), 'VII');
  expect(alone.suggestion).toBe('NAO_APLICAVEL');
  expect(alone.initial.finding).toBe('APLICABILIDADE');
  expect(alone.toCheck).toEqual([expect.stringContaining('técnico subsequente e graduação')]);
});

test('a date registered once per offer reads once, naming the offers it reaches', () => {
  const state = calendarOffersFixture();
  // One deadline per offer, on the same day, left without a link: the name alone finds them.
  const results = (offer: string, start: string, number = 1) => ({
    id: `results-${offer}-${number}`,
    name: `Prazo de lançamento dos resultados (rendimento e frequência) da ${number}ª etapa`,
    offers: [offer],
    start: civilDate(start),
    end: civilDate(start),
    effect: 'note' as const,
    category: 'prazo',
  });
  state.events.push(
    results('integrado', '2027-05-11'),
    results('graduacao', '2027-05-11'),
    results('integrado', '2027-09-03', 2),
  );
  const partial = criterionOf(support(state), 'IX');
  const records = partial.candidates.filter((record) =>
    record.name.startsWith('Prazo de lançamento dos resultados'),
  );
  expect(records.map(({ start, offers }) => ({ start, offers }))).toEqual([
    { start: '2027-05-11', offers: ['Técnico integrado', 'Licenciatura em Química'] },
    { start: '2027-09-03', offers: ['Técnico integrado'] },
  ]);
});

test('a calendar with a single offer names no offer in its records', () => {
  const state = calendarOffersFixture();
  state.offers = state.offers.filter((offer) => offer.id === 'integrado');
  // Found by its name alone: a record the review lists as a hint.
  state.events.push({
    id: 'council',
    name: 'Conselho de classe extraordinário',
    start: civilDate('2027-12-20'),
    end: civilDate('2027-12-20'),
    effect: 'note' as const,
    category: 'evento',
    offers: ['integrado'],
  });
  const result = support(state);
  const records = result.criteria.flatMap((criterion) => [
    ...criterion.candidates,
    ...criterion.internalDates,
  ]);
  expect(records.length).toBeGreaterThan(0);
  expect(records.every((record) => record.offers.length === 0)).toBe(true);
});

test('saturdays without any inclusion suggest not applicable', () => {
  const state = calendarOffersFixture();
  const criterion = criterionOf(support(state), 'saturdays');
  expect(criterion.evidence).toEqual({ kind: 'saturdays', rows: [] });
  expect(criterion.suggestion).toBe('NAO_APLICAVEL');
  expect(criterion.initial.finding).toBe('APLICABILIDADE');
});

test('saturdays list local inclusions covering Saturdays, merged across offers, without suggesting a result', () => {
  const state = calendarOffersFixture();
  state.events.push(
    {
      id: 'sat-2',
      name: 'Mostra de Cursos',
      start: civilDate('2027-05-15'),
      end: civilDate('2027-05-15'),
      effect: 'include',
      category: 'sabado',
      offers: ['integrado'],
    },
    {
      id: 'sat-1-int',
      name: 'Reposição de aulas (segunda-feira)',
      start: civilDate('2027-03-13'),
      end: civilDate('2027-03-13'),
      effect: 'include',
      category: 'sabado',
      offers: ['integrado'],
    },
    {
      id: 'sat-1-grad',
      name: 'Reposição de aulas (segunda-feira)',
      start: civilDate('2027-03-13'),
      end: civilDate('2027-03-13'),
      effect: 'include',
      category: 'sabado',
      offers: ['graduacao'],
    },
    {
      id: 'sat-range',
      name: 'Semana Acadêmica',
      start: civilDate('2027-06-11'),
      end: civilDate('2027-06-12'),
      effect: 'include',
      category: 'evento',
      offers: ['graduacao'],
    },
    {
      id: 'sat-note',
      name: 'Sábado apenas informativo',
      start: civilDate('2027-04-17'),
      end: civilDate('2027-04-17'),
      effect: 'note',
      category: 'evento',
      offers: ['integrado'],
    },
    {
      id: 'sat-exclude',
      name: 'Feriado em sábado',
      start: civilDate('2027-05-01'),
      end: civilDate('2027-05-01'),
      effect: 'exclude',
      category: 'feriado',
      offers: ['integrado'],
    },
    {
      id: 'sat-inverted',
      name: 'Intervalo inválido',
      start: civilDate('2027-07-10'),
      end: civilDate('2027-07-03'),
      effect: 'include',
      category: 'sabado',
      offers: ['integrado'],
    },
    {
      id: 'weekday-include',
      name: 'Inclusão em dia útil',
      start: civilDate('2027-04-19'),
      end: civilDate('2027-04-19'),
      effect: 'include',
      category: 'evento',
      offers: ['integrado'],
    },
  );
  const criterion = criterionOf(support(state), 'saturdays');
  expect(criterion.evidence).toEqual({
    kind: 'saturdays',
    rows: [
      {
        name: 'Reposição de aulas (segunda-feira)',
        start: '2027-03-13',
        end: '2027-03-13',
        offers: ['Técnico integrado', 'Licenciatura em Química'],
      },
      {
        name: 'Mostra de Cursos',
        start: '2027-05-15',
        end: '2027-05-15',
        offers: ['Técnico integrado'],
      },
      {
        name: 'Semana Acadêmica',
        start: '2027-06-11',
        end: '2027-06-12',
        offers: ['Licenciatura em Química'],
      },
    ],
  });
  expect(criterion.suggestion).toBeNull();
  expect(criterion.initial.finding).toBe('REGISTROS_LOCALIZADOS');
  expect(criterion.toCheck).toEqual([
    expect.stringContaining('participação de professores e estudantes'),
  ]);
});

test('saturdays name no offer in a single-offer calendar', () => {
  const state = calendarOffersFixture();
  state.offers = state.offers.filter((offer) => offer.id === 'integrado');
  state.events.push({
    id: 'sat-only',
    name: 'Reposição de aulas',
    start: civilDate('2027-03-13'),
    end: civilDate('2027-03-13'),
    effect: 'include',
    category: 'sabado',
    offers: ['integrado'],
  });
  const criterion = criterionOf(support(state), 'saturdays');
  expect(criterion.evidence).toEqual({
    kind: 'saturdays',
    rows: [
      {
        name: 'Reposição de aulas',
        start: '2027-03-13',
        end: '2027-03-13',
        offers: [],
      },
    ],
  });
});
