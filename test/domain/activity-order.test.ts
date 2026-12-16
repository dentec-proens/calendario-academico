import { describe, expect, test } from 'vitest';
import { evaluatePlan } from '../../src/domain/calendar/activities/plan-evaluation.ts';
import {
  contentAssessment,
  releaseReadiness,
  submitRefusal,
} from '../../src/domain/calendar/readiness.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import type {
  ActivityState,
  CalendarEvent,
  CalendarOffer,
} from '../../src/domain/calendar/model.ts';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria.ts';
import { cycleLink } from '../helpers/activity-links.ts';
import { readyContent } from '../helpers/lifecycle.ts';

function dateEvent(
  id: string,
  activityId: 'final' | 'diary',
  term: 'annual' | 'first' | 'second',
  start: string,
  end: string,
  offers: string[],
): CalendarEvent {
  return {
    id,
    name: `${activityId}-${id}`,
    start: civilDate(start),
    end: civilDate(end),
    effect: 'note',
    category: 'prazo',
    offers,
    activity: cycleLink(activityId, term),
  };
}

function baseAnnualState(events: CalendarEvent[], offers?: CalendarOffer[]): ActivityState {
  const activeOffers: CalendarOffer[] = offers ?? [
    {
      id: 'integrado',
      kind: 'integrado',
      delivery: 'presencial',
      organization: 'anual',
      stages: { status: 'defined', perTerm: 4 },
      scope: { status: 'covered' },
    },
  ];
  return {
    schemaVersion: 7,
    year: 2027,
    offers: activeOffers,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: activeOffers.map((offer) => ({
      id: `period-${offer.id}`,
      name: 'Ano letivo',
      start: civilDate('2027-02-01'),
      end: civilDate('2027-12-17'),
      association: { status: 'defined', offers: [offer.id], term: 'annual' },
    })),
    events,
  };
}

function diaryRow(state: ActivityState, offerId = 'integrado', requirementId = 'diary-0') {
  return evaluatePlan(state).rows.find(
    (row) => row.offerId === offerId && row.requirement.id === requirementId,
  )!;
}

describe('activity-order (endsNotBefore)', () => {
  test('blocks when diary ends before final, and accepts same-day and overlapping windows', () => {
    const inverted = diaryRow(
      baseAnnualState([
        dateEvent('final-1', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-10', '2027-12-14', ['integrado']),
      ]),
    );
    expect(inverted.coverage).toBe('partial');
    expect(inverted.issues).toEqual([
      expect.objectContaining({
        check: 'activity-order',
        eventId: 'diary-1',
        detail: expect.stringContaining('15 de dezembro de 2027'),
      }),
    ]);
    expect(inverted.issues[0].detail).toContain(
      'Prazo de lançamento do resultado final (rendimento e frequência)',
    );
    expect(inverted.issues[0].detail).toContain('antecipe o prazo da atividade anterior');

    const sameDay = diaryRow(
      baseAnnualState([
        dateEvent('final-1', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-15', '2027-12-15', ['integrado']),
      ]),
    );
    expect(sameDay.coverage).toBe('complete');
    expect(sameDay.issues).toEqual([]);

    const overlapping = diaryRow(
      baseAnnualState([
        dateEvent('final-1', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-12', '2027-12-17', ['integrado']),
      ]),
    );
    expect(overlapping.coverage).toBe('complete');
    expect(overlapping.issues).toEqual([]);
  });

  test('supports multiple dates in a cycle (concluintes and demais turmas) and enforces both bounds', () => {
    const validMultiple = diaryRow(
      baseAnnualState([
        dateEvent('final-concl', 'final', 'annual', '2027-12-01', '2027-12-05', ['integrado']),
        dateEvent('final-demais', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-concl', 'diary', 'annual', '2027-12-04', '2027-12-06', ['integrado']),
        dateEvent('diary-demais', 'diary', 'annual', '2027-12-12', '2027-12-16', ['integrado']),
      ]),
    );
    expect(validMultiple.coverage).toBe('complete');
    expect(validMultiple.issues).toEqual([]);

    const oneBeforeMin = diaryRow(
      baseAnnualState([
        dateEvent('final-concl', 'final', 'annual', '2027-12-01', '2027-12-05', ['integrado']),
        dateEvent('final-demais', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-concl', 'diary', 'annual', '2027-12-02', '2027-12-04', ['integrado']),
        dateEvent('diary-demais', 'diary', 'annual', '2027-12-12', '2027-12-16', ['integrado']),
      ]),
    );
    expect(oneBeforeMin.coverage).toBe('partial');
    expect(oneBeforeMin.issues).toEqual([
      expect.objectContaining({
        check: 'activity-order',
        eventId: 'diary-concl',
        detail: expect.stringContaining('5 de dezembro de 2027'),
      }),
    ]);

    const lastBeforeMax = diaryRow(
      baseAnnualState([
        dateEvent('final-concl', 'final', 'annual', '2027-12-01', '2027-12-05', ['integrado']),
        dateEvent('final-demais', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-concl', 'diary', 'annual', '2027-12-04', '2027-12-06', ['integrado']),
        dateEvent('diary-demais', 'diary', 'annual', '2027-12-10', '2027-12-14', ['integrado']),
      ]),
    );
    expect(lastBeforeMax.coverage).toBe('partial');
    expect(lastBeforeMax.issues).toEqual([
      expect.objectContaining({
        check: 'activity-order',
        detail: expect.stringContaining('15 de dezembro de 2027'),
      }),
    ]);
    expect(lastBeforeMax.issues[0].eventId).toBeUndefined();

    const allBeforeMin = diaryRow(
      baseAnnualState([
        dateEvent('final-concl', 'final', 'annual', '2027-12-01', '2027-12-05', ['integrado']),
        dateEvent('final-demais', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-a', 'diary', 'annual', '2027-12-01', '2027-12-03', ['integrado']),
        dateEvent('diary-b', 'diary', 'annual', '2027-12-02', '2027-12-04', ['integrado']),
      ]),
    );
    expect(allBeforeMin.coverage).toBe('partial');
    expect(allBeforeMin.issues).toEqual([
      expect.objectContaining({ check: 'activity-order', eventId: 'diary-a' }),
      expect.objectContaining({ check: 'activity-order', eventId: 'diary-b' }),
    ]);

    const bothConditions = diaryRow(
      baseAnnualState([
        dateEvent('final-concl', 'final', 'annual', '2027-12-01', '2027-12-05', ['integrado']),
        dateEvent('final-demais', 'final', 'annual', '2027-12-10', '2027-12-15', ['integrado']),
        dateEvent('diary-early', 'diary', 'annual', '2027-12-02', '2027-12-04', ['integrado']),
        dateEvent('diary-mid', 'diary', 'annual', '2027-12-06', '2027-12-10', ['integrado']),
      ]),
    );
    expect(bothConditions.coverage).toBe('partial');
    expect(bothConditions.issues).toEqual([
      expect.objectContaining({
        check: 'activity-order',
        eventId: 'diary-early',
        detail: expect.stringContaining('5 de dezembro de 2027'),
      }),
      expect.objectContaining({
        check: 'activity-order',
        detail: expect.stringContaining('15 de dezembro de 2027'),
      }),
    ]);
    expect(bothConditions.issues[1].eventId).toBeUndefined();
  });

  test('does not block diary when final is absent, invalid, or under Vínculo a conferir', () => {
    const absentFinal = diaryRow(
      baseAnnualState([
        dateEvent('diary-1', 'diary', 'annual', '2027-12-10', '2027-12-10', ['integrado']),
      ]),
    );
    expect(absentFinal.coverage).toBe('complete');
    expect(absentFinal.issues).toEqual([]);

    const invalidFinal = diaryRow(
      baseAnnualState([
        // Inverted range fails validateActivityRecord.
        dateEvent('final-bad', 'final', 'annual', '2027-12-20', '2027-12-15', ['integrado']),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-10', '2027-12-10', ['integrado']),
      ]),
    );
    expect(invalidFinal.coverage).toBe('complete');
    expect(invalidFinal.issues).toEqual([]);

    const reviewFinal = diaryRow(
      baseAnnualState([
        // Semester cycle link on an annual offer is under "Vínculo a conferir" (not-generated).
        dateEvent('final-sem', 'final', 'first', '2027-12-20', '2027-12-20', ['integrado']),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-10', '2027-12-10', ['integrado']),
      ]),
    );
    expect(reviewFinal.coverage).toBe('complete');
    expect(reviewFinal.issues).toEqual([]);
  });

  test('evaluates each offer and semester cycle independently', () => {
    const offers: CalendarOffer[] = [
      {
        id: 'graduacao',
        kind: 'graduacao',
        delivery: 'presencial',
        organization: 'semestral',
        stages: { status: 'defined', perTerm: 2 },
        scope: { status: 'covered' },
      },
      {
        id: 'subsequente',
        kind: 'subsequente',
        delivery: 'presencial',
        organization: 'semestral',
        stages: { status: 'defined', perTerm: 2 },
        scope: { status: 'covered' },
      },
    ];
    const state: ActivityState = {
      schemaVersion: 7,
      year: 2027,
      offers,
      weekdays: [1, 2, 3, 4, 5],
      weekConfirmed: true,
      periods: [
        {
          id: 'p1',
          name: '1º semestre',
          start: civilDate('2027-02-01'),
          end: civilDate('2027-07-10'),
          association: { status: 'defined', offers: ['graduacao', 'subsequente'], term: 'first' },
        },
        {
          id: 'p2',
          name: '2º semestre',
          start: civilDate('2027-08-01'),
          end: civilDate('2027-12-17'),
          association: { status: 'defined', offers: ['graduacao', 'subsequente'], term: 'second' },
        },
      ],
      events: [
        // 1st semester: graduacao final ends 07-10, subsequente final ends 07-05; shared diary ends 07-08.
        dateEvent('final-grad-1', 'final', 'first', '2027-07-08', '2027-07-10', ['graduacao']),
        dateEvent('final-sub-1', 'final', 'first', '2027-07-03', '2027-07-05', ['subsequente']),
        dateEvent('diary-1', 'diary', 'first', '2027-07-07', '2027-07-08', [
          'graduacao',
          'subsequente',
        ]),
        // 2nd semester: both OK (independent of 1st semester).
        dateEvent('final-2', 'final', 'second', '2027-12-10', '2027-12-12', [
          'graduacao',
          'subsequente',
        ]),
        dateEvent('diary-2', 'diary', 'second', '2027-12-12', '2027-12-15', [
          'graduacao',
          'subsequente',
        ]),
      ],
    };

    expect(diaryRow(state, 'graduacao', 'diary-1').issues).toEqual([
      expect.objectContaining({ check: 'activity-order', eventId: 'diary-1' }),
    ]);
    expect(diaryRow(state, 'subsequente', 'diary-1').issues).toEqual([]);
    expect(diaryRow(state, 'graduacao', 'diary-2').issues).toEqual([]);
    expect(diaryRow(state, 'subsequente', 'diary-2').issues).toEqual([]);
  });

  test('does not block offers outside the norm (own regulation or excluded)', () => {
    const offers: CalendarOffer[] = [
      {
        id: 'integrado',
        kind: 'integrado',
        delivery: 'presencial',
        organization: 'anual',
        stages: { status: 'defined', perTerm: 2 },
        scope: { status: 'covered' },
      },
      {
        id: 'graduacao',
        kind: 'graduacao',
        delivery: 'ead',
        organization: 'anual',
        stages: { status: 'defined', perTerm: 2 },
        scope: { status: 'own-regulation' },
      },
      {
        id: 'posgraduacao',
        kind: 'posgraduacao',
        delivery: 'presencial',
        organization: 'anual',
        stages: { status: 'defined', perTerm: 2 },
      },
    ];
    const state = baseAnnualState(
      [
        dateEvent('final-1', 'final', 'annual', '2027-12-10', '2027-12-15', [
          'integrado',
          'graduacao',
          'posgraduacao',
        ]),
        dateEvent('diary-1', 'diary', 'annual', '2027-12-05', '2027-12-08', [
          'integrado',
          'graduacao',
          'posgraduacao',
        ]),
      ],
      offers,
    );
    const covered = diaryRow(state, 'integrado', 'diary-0');
    const ownRegulation = diaryRow(state, 'graduacao', 'diary-0');
    const excluded = diaryRow(state, 'posgraduacao', 'diary-0');
    expect(covered.applicability).toBe('required');
    expect(covered.issues).toEqual([
      expect.objectContaining({ check: 'activity-order', eventId: 'diary-1' }),
    ]);
    expect(ownRegulation.applicability).toBe('unconfigured');
    expect(ownRegulation.issues).toEqual([]);
    expect(excluded.applicability).toBe('unconfigured');
    expect(excluded.issues).toEqual([]);
  });

  test('blocks submission and publication readiness when diary precedes final', () => {
    const content = readyContent();
    const finalEvent = content.events.find((event) => event.id === 'final-0')!;
    const diaryEvent = content.events.find((event) => event.id === 'diary-0')!;
    finalEvent.start = civilDate('2027-12-10');
    finalEvent.end = civilDate('2027-12-15');
    diaryEvent.start = civilDate('2027-12-08');
    diaryEvent.end = civilDate('2027-12-12');

    const state: ActivityState = { ...content, year: 2027 };
    const assessment = contentAssessment({ state, institutionalSnapshot: [] });
    expect(assessment.issues).toContainEqual(
      expect.objectContaining({ check: 'activity-order', offerId: 'integrado' }),
    );
    expect(submitRefusal(assessment.issues)).toContain('15 de dezembro de 2027');

    const readiness = releaseReadiness(
      { id: 'cal-1', version: 1, state, institutionalSnapshot: [] },
      {
        base: { identity: 'base-v3:abc' },
        reviews: [
          {
            calendarId: 'cal-1',
            calendarVersion: 1,
            catalogueRevision: 1,
            baseIdentity: 'base-v3:abc',
            rulesetVersion: 'consup-292-2027-v20',
            applicableNorm: 'Resolução CONSUP/IFPR nº 292/2026',
            entries: reviewCriteriaFor(2027).map((c) => ({
              id: c.id,
              status: 'ATENDIDO',
              reviewed: true,
            })),
          },
        ],
      },
    );
    expect(readiness.ready).toBe(false);
    expect(readiness.issues.some((issue) => issue.includes('15 de dezembro de 2027'))).toBe(true);
  });
});
