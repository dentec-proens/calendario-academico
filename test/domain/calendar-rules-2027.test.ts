import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { cycleLink, definedStage, onceLink, semesterLink } from '../helpers/activity-links.ts';
import type { ActivityState, CalendarEvent } from '../../src/domain/calendar/model.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import { evaluatePlan } from '../../src/domain/calendar/activities/plan-evaluation.ts';
import { applicabilityFor, policyFor } from '../../src/domain/policies/registry.ts';
import { dropUnreachedOffers } from '../../src/domain/calendar/normalization/offer-kinds.ts';
import { rulesetVersion } from '../../src/domain/policies/registry.ts';

import { normalizeOfferCalendar } from '../../src/domain/calendar/normalization/normalize.ts';
import { applyDate } from '../helpers/date-commands.ts';
import { evaluateCalendar } from '../../src/domain/calendar/counting/evaluation.ts';

function calendar(): ActivityState {
  return {
    schemaVersion: 7 as const,
    year: 2027,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [
      {
        id: 'annual',
        name: 'Ano técnico',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined', offers: ['integrado', 'subsequente'], term: 'annual' },
      },
      {
        id: 'semester-one',
        name: '1º semestre graduação',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-06-30'),
        association: { status: 'defined', offers: ['graduacao'], term: 'first' },
      },
      {
        id: 'semester-two',
        name: '2º semestre graduação',
        start: civilDate('2027-08-02'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined', offers: ['graduacao'], term: 'second' },
      },
    ],
    events: [],
    offers: [
      {
        id: 'integrado',
        kind: 'integrado' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
        stages: { status: 'defined', perTerm: 4 },
      },
      {
        id: 'graduacao',
        kind: 'graduacao' as const,
        delivery: 'a-conferir' as const,
        organization: 'semestral' as const,
        stages: { status: 'defined', perTerm: 1 },
      },
      {
        id: 'subsequente',
        kind: 'subsequente' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
        stages: { status: 'defined', perTerm: 2 },
      },
    ],
  };
}
function notice(extra: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'notice',
    name: 'Edital sintético',
    effect: 'note' as const,
    start: civilDate('2026-12-10'),
    end: civilDate('2026-12-10'),
    offers: ['integrado'],
    activity: onceLink('admission-notice'),
    ...extra,
  };
}
test('2027 requirements use offer and academic cycle while PIT/RIT remain semester requirements and every offer owes the first teaching plan', () => {
  const state = calendar(),
    requirements = activityPlan(state);
  const enrolment = requirements.filter((r) => /^enrolment-/.test(r.id));
  expect(enrolment.find((r) => r.id === 'enrolment-0')?.modalities).toEqual([
    'integrado',
    'subsequente',
  ]);
  expect(
    applicabilityFor(
      state,
      enrolment.find((r) => r.id === 'enrolment-0')!,
      'integrado',
    ),
  ).toBe('optional');
  expect(
    applicabilityFor(
      state,
      enrolment.find((r) => r.id === 'enrolment-0')!,
      'subsequente',
    ),
  ).toBe('required');
  const required = (id: string, modality: string) =>
    applicabilityFor(
      state,
      requirements.find((r) => r.id === id)!,
      modality,
    );
  for (const prefix of ['pit', 'rit'])
    for (const n of [1, 2])
      for (const modality of ['integrado', 'subsequente', 'graduacao'])
        expect(required(`${prefix}-${n}`, modality)).toBe('required');
  for (const modality of ['integrado', 'subsequente', 'graduacao'])
    expect(required('teaching-plan-1', modality)).toBe('required');
  // Art. 11, XIII, asks for one council per stage of the integrated offer only (v11).
  expect(required('council-1:integrado', 'integrado')).toBe('required');
  expect(required('council-1:graduacao', 'graduacao')).toBe('optional');
  for (const modality of ['integrado', 'subsequente', 'graduacao'])
    expect(required('extraordinary-council', modality)).toBe('required');
  const familyMeeting = requirements.find((r) => r.id === 'family-meeting')!;
  expect(familyMeeting.modalities).toEqual(['integrado']);
  expect(applicabilityFor(state, familyMeeting, 'integrado')).toBe('required');
  for (const modality of ['subsequente', 'graduacao'])
    expect(applicabilityFor(state, familyMeeting, modality)).toBe('optional');
  expect(requirements.find((r) => r.id === 'ethics-week')).toMatchObject({
    month: 5,
    basis: 'Art. 11, XXV',
  });
});
test('art. 11, VII, reaches only subsequent and undergraduate offers', () => {
  const state = calendar();
  for (const activity of ['withdrawal', 'component-cancellation'])
    expect(
      Object.fromEntries(
        activityPlan(state)
          .filter((row) => row.activity.activityId === activity)
          .map((row) => [row.id, row.offerIds]),
      ),
    ).toEqual({
      [`${activity}-0`]: ['subsequente'],
      [`${activity}-1`]: ['graduacao'],
      [`${activity}-2`]: ['graduacao'],
    });
  // A calendar of integrated offers alone has nothing to register under the inciso.
  const integrated: ActivityState = {
    ...state,
    offers: state.offers.filter((offer) => offer.kind === 'integrado'),
    periods: [
      {
        ...state.periods[0]!,
        association: { status: 'defined', offers: ['integrado'], term: 'annual' },
      },
    ],
  };
  expect(activityPlan(integrated).filter((row) => row.reviewCriterionId === 'VII')).toEqual([]);
});
test('a withdrawal date loses the integrated offer and keeps one under its own regulation', () => {
  const state = calendar();
  const offers = [
    ...state.offers,
    { ...state.offers[0]!, id: 'especializacao', kind: 'posgraduacao' as const },
  ];
  const linked = {
    offers: ['integrado', 'especializacao', 'subsequente'],
    activity: cycleLink('withdrawal', 'annual'),
  };
  expect(dropUnreachedOffers([linked], offers, policyFor(2027))).toEqual([
    { ...linked, offers: ['especializacao', 'subsequente'] },
  ]);
});
test('one event covers only the explicitly declared offers and does not waive veterans for absent intake', () => {
  const state = calendar();
  state.events = [
    {
      ...notice({
        id: 'veterans',
        start: civilDate('2027-01-15'),
        end: civilDate('2027-01-15'),
        activity: cycleLink('enrolment', 'annual'),
        offers: ['subsequente'],
      }),
    },
  ];
  const rows = evaluatePlan(state).rows.filter((row) => row.requirement.id === 'enrolment-0');
  expect(rows.find((r) => r.offerId === 'subsequente')).toMatchObject({
    applicability: 'required',
    coverage: 'complete',
  });
  expect(rows.find((r) => r.offerId === 'integrado')?.applicability).toBe('optional');
  expect(
    evaluatePlan(state).rows.find(
      (r) => r.offerId === 'graduacao' && r.requirement.id === 'enrolment-1',
    ),
  ).toMatchObject({ applicability: 'required', coverage: 'pending' });
  expect(
    evaluatePlan(state).rows.find(
      (r) => r.offerId === 'subsequente' && r.requirement.id === 'registration-0',
    )?.applicability,
  ).toBe('optional');
});
test('mixed organizations count disjoint periods separately and keep simultaneous offers valid on roundtrip', () => {
  const state = calendar();
  const normalized = normalizeOfferCalendar(state),
    count = evaluateCalendar(normalized, []);
  expect(normalized.schemaVersion).toBe(7);
  expect(count.byOffer.integrado.byPeriod).toHaveProperty('annual');
  expect(count.byOffer.integrado.byPeriod).not.toHaveProperty('semester-one');
  expect(count.byOffer.graduacao.byPeriod).not.toHaveProperty('annual');
  expect(() =>
    normalizeOfferCalendar({
      ...state,
      periods: [
        ...state.periods,
        {
          id: 'bad',
          name: 'Sobreposição graduação',
          start: civilDate('2027-03-01'),
          end: civilDate('2027-04-01'),
          association: { status: 'defined', offers: ['graduacao'], term: 'first' },
        },
      ],
    }),
  ).toThrow();
});

test('a notice of the year before is kept as dated and fulfils the activity when saved', () => {
  const state = calendar(),
    event = notice();
  const saved = normalizeOfferCalendar(applyDate(state, event));
  expect(saved.events[0]).toMatchObject(event);
  expect(
    evaluatePlan(saved).rows.find(
      (r) => r.offerId === 'integrado' && r.requirement.id === 'admission-notice',
    )?.coverage,
  ).toBe('complete');
});
test('outside-year references are informative, bounded to adjacent years, and scoped per activity', () => {
  const state = calendar();
  for (const changes of [
    { effect: 'include' as const },
    { effect: 'exclude' as const },
    { hours: 40 },
    { activity: onceLink('pedagogical-training') },
    { activity: definedStage('stage', 'integrado', 'annual', 1) },
    { activity: semesterLink('rit', 'first') },
  ]) {
    const event = notice(changes);
    expect(() => applyDate(state, event)).toThrow();
    expect(() => normalizeOfferCalendar({ ...state, events: [event] })).toThrow();
  }
  expect(() =>
    applyDate(
      state,
      notice({
        start: civilDate('2027-12-23'),
        end: civilDate('2028-01-05'),
        effect: 'exclude',
        activity: undefined,
      }),
    ),
  ).toThrow(/Edital sintético.*31\/12\/2027/);
  expect(() => applyDate(state, notice({ effect: 'exclude' }))).toThrow(
    /Edital sintético.*apenas informativas/,
  );
  expect(() => applyDate(state, notice({ effect: 'exclude' }))).not.toThrow(/31\/12\/2027/);

  // Datas livres do campus aceitam ano anterior, ano seguinte e intervalos dentro de 2026..2028.
  for (const range of [
    { start: civilDate('2026-12-01'), end: civilDate('2027-01-02') },
    { start: civilDate('2027-12-20'), end: civilDate('2028-01-10') },
    { start: civilDate('2028-03-31'), end: civilDate('2028-03-31') },
    { start: civilDate('2026-12-01'), end: civilDate('2028-01-01') },
  ]) {
    const free = notice({ ...range, activity: undefined });
    expect(normalizeOfferCalendar(applyDate(state, free)).events[0]).toMatchObject(range);
  }

  // Datas além do intervalo adjacente (ano - 1 a ano + 1) ou datas civis inválidas são recusadas.
  for (const invalid of [
    { start: civilDate('2025-12-31'), end: civilDate('2027-01-02'), activity: undefined },
    { start: civilDate('2029-01-01'), end: civilDate('2029-01-01'), activity: undefined },
    {
      start: '2026-02-30' as CalendarEvent['start'],
      end: civilDate('2027-01-02'),
      activity: undefined,
    },
  ]) {
    const event = notice(invalid);
    expect(() => normalizeOfferCalendar({ ...state, events: [event] })).toThrow();
  }

  // Editais (prior) recusam datas posteriores a 2027 e intervalos invertidos.
  expect(() => applyDate(state, notice({ end: civilDate('2026-01-01') }))).toThrow(
    /término não pode ser anterior/,
  );
  for (const changes of [
    { start: civilDate('2028-01-01'), end: civilDate('2028-01-02') },
    { start: civilDate('2026-12-01'), end: civilDate('2028-01-01') },
  ])
    expect(() => applyDate(state, notice(changes))).toThrow(/posteriores a 2027/);
  expect(() =>
    applyDate(state, notice({ activity: undefined, effect: 'include' as const })),
  ).toThrow(/apenas informativas/);
});

test('2nd-semester RIT accepts a following-year date while 1st-semester RIT stays within the calendar year', () => {
  const state = calendar();
  const ritSecond: CalendarEvent = {
    id: 'rit-second',
    name: 'Prazo de entrega do RIT — 2º semestre',
    start: civilDate('2028-03-31'),
    end: civilDate('2028-03-31'),
    effect: 'note',
    activity: semesterLink('rit', 'second'),
    offers: ['integrado', 'subsequente', 'graduacao'],
  };
  const saved = normalizeOfferCalendar(applyDate(state, ritSecond));
  expect(saved.events[0]).toMatchObject(ritSecond);
  expect(
    evaluatePlan(saved).rows.find((r) => r.offerId === 'integrado' && r.requirement.id === 'rit-2')
      ?.coverage,
  ).toBe('complete');

  // RIT do 2º semestre também aceita intervalo cruzando dezembro/2027 a janeiro/2028.
  const ritCrossing = {
    ...ritSecond,
    id: 'rit-second-crossing',
    start: civilDate('2027-12-20'),
    end: civilDate('2028-01-10'),
  };
  expect(normalizeOfferCalendar(applyDate(state, ritCrossing)).events[0]).toMatchObject(
    ritCrossing,
  );

  // RIT do 2º semestre não aceita ano anterior (nem cruzando 2026 → 2028) nem além de ano + 1.
  for (const range of [
    { start: civilDate('2026-12-15'), end: civilDate('2026-12-15') },
    { start: civilDate('2026-12-15'), end: civilDate('2028-01-10') },
  ])
    expect(() => applyDate(state, { ...ritSecond, ...range })).toThrow(/anteriores a 2027/);
  expect(() =>
    applyDate(state, {
      ...ritSecond,
      start: civilDate('2029-01-10'),
      end: civilDate('2029-01-10'),
    }),
  ).toThrow(/entre 2026 e 2028/);

  // RIT do 1º semestre continua restrito ao ano do calendário.
  for (const date of ['2026-12-15', '2028-01-15'] as const) {
    expect(() =>
      applyDate(state, {
        ...ritSecond,
        id: 'rit-first',
        name: 'Prazo de entrega do RIT — 1º semestre',
        start: civilDate(date),
        end: civilDate(date),
        activity: semesterLink('rit', 'first'),
      }),
    ).toThrow(/não aceita datas fora de 2027/);
  }
});
test('annual offers deliver the teaching plan once a year, keeping a 2nd-semester date linked', () => {
  const state = calendar();
  const secondPlan = activityPlan(state).find((r) => r.id === 'teaching-plan-2')!;
  // Integrado e subsequente são anuais nesta configuração; a graduação é semestral.
  expect(applicabilityFor(state, secondPlan, 'integrado')).toBe('optional');
  expect(applicabilityFor(state, secondPlan, 'subsequente')).toBe('optional');
  expect(applicabilityFor(state, secondPlan, 'graduacao')).toBe('required');
  expect(
    policyFor(2027).applicabilityNote?.(
      secondPlan,
      state.offers!.find((o) => o.id === 'integrado')!,
    ),
  ).toMatch(/uma vez no ano/);

  const plan: CalendarEvent = {
    id: 'teaching-plan-second',
    name: 'Prazo de entrega do Plano de Ensino — 2º semestre',
    start: civilDate('2027-08-13'),
    end: civilDate('2027-08-13'),
    effect: 'note',
    activity: semesterLink('teaching-plan', 'second'),
    offers: ['integrado', 'subsequente', 'graduacao'],
  };
  const saved = normalizeOfferCalendar(applyDate(state, plan));
  expect(saved.events[0]).toMatchObject(plan);
  const rows = evaluatePlan(saved).rows.filter((r) => r.requirement.id === 'teaching-plan-2');
  expect(rows.map((r) => [r.offerId, r.applicability, r.coverage])).toEqual([
    ['integrado', 'optional', 'complete'],
    ['graduacao', 'required', 'complete'],
    ['subsequente', 'optional', 'complete'],
  ]);
});

test('postgraduate is not implicitly certified by 2027', () => {
  expect(
    rulesetVersion({
      year: 2027,
      offers: [
        {
          id: 'posgraduacao',
          kind: 'posgraduacao' as const,
          delivery: 'a-conferir' as const,
          organization: 'anual' as const,
        },
      ],
    }),
  ).toBe('unconfigured:2027');
  const state = {
    ...calendar(),
    offers: [
      {
        id: 'posgraduacao',
        kind: 'posgraduacao' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
      },
    ],
  };
  expect(evaluatePlan(state).rows.every((r) => r.applicability === 'unconfigured')).toBe(true);
});

test('repeating the same command is idempotent and another ID cannot duplicate the same occurrence', () => {
  const state = calendar(),
    event = notice(),
    once = applyDate(state, event);
  expect(applyDate(once, event).events).toHaveLength(1);
  expect(() => applyDate(once, { ...event, name: 'Mudança silenciosa' })).toThrow('identificador');
  const other = notice({ id: 'different-source' });
  expect(() => applyDate(once, other)).toThrow('mesmas datas');
});

test('a linked date over several offers covers each of them in 2027', () => {
  const state = calendar();
  state.events = [
    {
      ...notice({
        start: civilDate('2027-02-01'),
        end: civilDate('2027-02-01'),
        activity: onceLink('campus-events'),
        offers: state.offers.map((offer) => offer.id),
      }),
    },
  ];
  const rows = evaluatePlan(state).rows.filter((row) => row.requirement.id === 'campus-events');
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.map((row) => row.offerId)).toEqual(state.offers.map((offer) => offer.id));
  for (const row of rows) {
    expect(row.coverage, row.offerId).toBe('complete');
    expect(row.events).toHaveLength(1);
    expect(row.issues).toEqual([]);
  }
});

test('commands and direct import reject teaching inclusion outside the selected offer periods', () => {
  const state = calendar();
  const event: CalendarEvent = {
    id: 'outside-undergraduate',
    name: 'Inclusão sintética',
    start: civilDate('2027-07-20'),
    end: civilDate('2027-07-20'),
    effect: 'include' as const,
    offers: ['graduacao'],
  };
  expect(() => applyDate(state, event)).toThrow('período letivo');
  expect(() => normalizeOfferCalendar({ ...state, events: [event] })).toThrow('período letivo');
  const integrated = { ...event, offers: ['integrado'] };
  expect(normalizeOfferCalendar({ ...state, events: [integrated] }).events).toHaveLength(1);
});

test('duplicate occurrences remain editable one by one', () => {
  const first = notice({ id: 'preserved-first' });
  const second = notice({ id: 'preserved-second' });
  const third = notice({ id: 'third', name: 'Outra ocorrência' });
  const state = { ...calendar(), events: [first, second, third] };
  const edited = applyDate(state, { ...first, name: 'Publicação corrigida' }, true);
  expect(edited.events.map((item) => item.id)).toEqual(state.events.map((item) => item.id));
  expect(edited.events[0].name).toBe('Publicação corrigida');
  const expectedSecond = second;
  expect(edited.events[1]).toEqual(expectedSecond);
  const cleaned = applyDate(state, first);
  expect(cleaned.events.map((item) => item.id)).toEqual(state.events.map((item) => item.id));
  expect(cleaned.events.every((item) => !Object.hasOwn(item, 'evidence'))).toBe(true);
  expect(applyDate(cleaned, cleaned.events[0])).toBe(cleaned);
  expect(() => applyDate(state, { ...first, id: 'new-duplicate' })).toThrow('mesmas datas');
  expect(() => applyDate(state, { ...third, name: first.name }, true)).toThrow('mesmas datas');
});
