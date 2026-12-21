import { expect, test } from 'vitest';
import { activityPlan } from '#src/domain/calendar/activities/plan.ts';
import { termsFor } from '#src/domain/calendar/organization/periods.ts';
import { expandRules } from '#src/domain/calendar/activities/rules.ts';
import { applicabilityFor, calendarYears, policyFor } from '#src/domain/policies/registry.ts';
import { rulesView } from '../../web/features/rules/rules-view.ts';
import { longDate } from '#src/domain/date-labels.ts';
import { selectableModalities } from '#src/domain/calendar/modalities.ts';
import type { AssessmentSettings } from '#src/domain/calendar/model.ts';

test('the rules page shows the applicability the editor computes for each offer', () => {
  expect(calendarYears.length).toBeGreaterThan(0);
  for (const year of calendarYears) {
    const view = rulesView(year);
    const state: AssessmentSettings = {
      year,
      offers: selectableModalities.map((kind) => ({
        id: kind,
        kind,
        delivery: 'a-conferir',
        organization: 'anual',
        stages: { status: 'defined', perTerm: 2 },
        scope: { status: 'covered' },
      })),
    };
    const rows = activityPlan(state);
    const declared = view.sections.flatMap((section) => section.activities);
    expect(declared.length).toBe(policyFor(year).catalogue!.length);
    for (const activity of declared)
      for (const { offer: id, status } of activity.byOffer) {
        const offer = state.offers.find((item) => item.id === id)!;
        // A row reaches its own offer or the offers it lists; an excluded offer reads any row.
        const row = rows.find(
          (item) =>
            item.id.replace(/-\d(:[a-z]+)?$/, '') === activity.id &&
            (!item.offerId || item.offerId === id) &&
            (!item.offerIds || item.offerIds.includes(id) || policyFor(year).excludes(offer)),
        );
        const expected = row ? applicabilityFor(state, row, offer) : 'absent';
        expect(status === 'intake' ? 'optional' : status, `${activity.id} ${id}`).toBe(expected);
      }
  }
});

test('family meeting is required only on integrated offers in 2027', () => {
  const family = rulesView(2027)
    .sections.flatMap((section) => section.activities)
    .find((activity) => activity.id === 'family-meeting')!;
  expect(Object.fromEntries(family.byOffer.map(({ offer, status }) => [offer, status]))).toEqual({
    integrado: 'required',
    subsequente: 'optional',
    graduacao: 'optional',
    posgraduacao: 'unconfigured',
  });
});

test('the rules view explains stages per cycle and exposes the unchanged minima with their sources', () => {
  const view = rulesView(2027);
  expect(view.sections[0].help).toContain('1 ou 2 etapas por semestre');
  expect(view.sections[0].help).toContain('2, 3 ou 4 etapas no ano letivo');
  expect(view.minimums.find((row) => row.offer === 'Graduação')).toMatchObject({
    annual: 200,
    semester: 100,
    annualBasis: expect.stringContaining('Art. 4º'),
    semesterBasis: expect.stringContaining('§ 1º'),
  });
  expect(view.minimumSources).toHaveLength(2);
});

test('applicability per offer depends on organisation or stage count only where a decision says so', () => {
  // The page shows one table per year; a norm that varies with them needs the page to show it.
  for (const year of calendarYears) {
    const policy = policyFor(year);
    const view = rulesView(year);
    const shown = new Map(
      view.sections.flatMap((section) =>
        section.activities.flatMap((activity) =>
          activity.byOffer.map(({ offer, status }) => [
            `${activity.id} ${offer}`,
            status === 'intake' ? 'optional' : status,
          ]),
        ),
      ),
    );
    const repeat = new Map(policy.catalogue!.map((rule) => [rule.id, rule.repeat]));
    const decisions = new Map(
      view.sections.flatMap((section) =>
        section.activities.map((activity) => [activity.id, activity.decision]),
      ),
    );
    const organizations = [
      ['anual', 'anual', 'anual', 'anual'],
      ['semestral', 'semestral', 'semestral', 'semestral'],
      ['anual', 'semestral', 'anual', 'semestral'],
    ] as const;
    for (const organization of organizations)
      for (const annualStages of [2, 3, 4])
        for (const semesterStages of [1, 2]) {
          const state: AssessmentSettings = {
            year,
            offers: selectableModalities.map((kind, index) => ({
              id: kind,
              kind,
              delivery: 'a-conferir',
              organization: organization[index],
              stages: {
                status: 'defined',
                perTerm: organization[index] === 'semestral' ? semesterStages : annualStages,
              },
              scope: { status: 'covered' },
            })),
          };
          const declared = new Set(
            expandRules(policy.catalogue!, state).map((item) => item.row.id),
          );
          // Legacy rows keep old IDs optional on purpose; only declared rows carry the table's rules.
          for (const row of activityPlan(state).filter((item) => declared.has(item.id))) {
            const id = row.id.replace(/-\d(:[a-z]+)?$/, '');
            for (const offer of state.offers) {
              if (row.offerId && row.offerId !== offer.id) continue;
              // A cycle row belongs to the offers organised in that cycle.
              if (repeat.get(id) === 'cycle' && !termsFor(state, offer.id).includes(row.term!))
                continue;
              // Organised in the cycle, an offer the row does not list is one the rule leaves out.
              if (row.offerIds && !row.offerIds.includes(offer.id) && !policy.excludes(offer)) {
                expect(shown.get(`${id} ${offer.id}`), `${row.id} ${offer.id}`).toBe('absent');
                continue;
              }
              // A rule may vary with the organisation only when it declares so and the page shows
              // a decision that names that organisation.
              if (row.optionalForOrganization?.[offer.organization] !== undefined) {
                expect(decisions.get(id), `${row.id} ${offer.id}`).toContain(
                  offer.organization === 'anual' ? 'anuais' : 'semestrais',
                );
                continue;
              }
              expect(
                applicabilityFor(state, row, offer),
                `${row.id} ${offer.id} ${organization.join('/')} ${annualStages}/${semesterStages}`,
              ).toBe(shown.get(`${id} ${offer.id}`));
            }
          }
        }
  }
});

const months = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
test('the rules page states the month, the minimum of hours and the deadline of each activity', () => {
  for (const year of calendarYears) {
    const declared = rulesView(year).sections.flatMap((section) => section.activities);
    for (const rule of policyFor(year).catalogue!) {
      const details = declared
        .find((activity) => activity.id === rule.id)!
        .details.join(' ')
        .toLocaleLowerCase('pt-BR');
      // The rules of this page give these as plain values, never per slot.
      if (typeof rule.month === 'number')
        expect(details, rule.id).toContain(months[rule.month - 1]);
      if (typeof rule.minHours === 'number')
        expect(details, rule.id).toContain(`${rule.minHours} horas`);
      if (typeof rule.deadline === 'string')
        expect(details, rule.id).toContain(`prazo: ${longDate(rule.deadline)}`);
      if (rule.endsNotBefore) {
        const predecessor = policyFor(year).catalogue!.find(
          (item) => item.id === rule.endsNotBefore,
        )!;
        const title = (predecessor.title ?? String(predecessor.name)).toLocaleLowerCase('pt-BR');
        expect(details, rule.id).toContain(title);
      }
    }
  }
});
