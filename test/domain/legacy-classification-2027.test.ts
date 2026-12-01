import { describe, expect, test } from 'vitest';
import {
  activityKey,
  activityRef,
  type ActivityBase,
  type ActivityRef,
} from '../../src/domain/calendar/activities/activity-ref.ts';
import { evaluatePlan } from '../../src/domain/calendar/activities/plan-evaluation.ts';
import {
  generatedActivities,
  generatedActivity,
  linksToReview,
} from '../../src/domain/calendar/activities/links.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import type { ActivityState } from '../../src/domain/calendar/model.ts';
import { rules as policyRules } from '../../src/domain/policies/consup-292-2027/requirements.ts';
import {
  cascavelDraft,
  conflictingLinks,
  ivaiporaDraft,
  legacyOperationalLinks,
  stageLinksToReview,
} from '../fixtures/pending-links-2027.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { activityBases, released2027, releasedGlobal } from '../helpers/released-activities.ts';
import { storedCases, type StoredCase } from '../helpers/stored-fixtures.ts';

/**
 * The 2027 policy generates only its own declarations. Links of the removed operational checklist
 * are dates under “Vínculo a conferir”, never rebound, until the drafts that hold them are deleted.
 */
const stored = (item: StoredCase) =>
  ({
    ...item.content.state,
    year: item.year,
    campus: item.campus,
  }) as unknown as ActivityState;

const frozen2027 = storedCases().filter((item) => item.year === 2027);
const states2027: [string, ActivityState][] = [
  ...frozen2027.map((item) => [item.name, stored(item)] as [string, ActivityState]),
  ...[
    ivaiporaDraft,
    cascavelDraft,
    conflictingLinks,
    stageLinksToReview,
    legacyOperationalLinks,
  ].map((fixture) => [fixture.name, fixture() as ActivityState] as [string, ActivityState]),
];

const baseOf = (ref: ActivityRef): ActivityBase =>
  'position' in ref ? 'stage' : 'term' in ref ? 'cycle' : 'semester' in ref ? 'semester' : 'once';

describe('2027 generates only the declarations of its policy', () => {
  test.each(states2027)('%s generates only rows declared by the policy', (_name, state) => {
    const rows = activityPlan(state);
    expect(rows.length).toBeGreaterThan(0);
    // Every row is a declaration of the policy, with the policy's repetition base.
    for (const row of rows)
      expect(
        policyRules.some(
          (rule) => rule.id === row.activity.activityId && rule.repeat === baseOf(row.activity),
        ),
        activityKey(row.activity),
      ).toBe(true);
  });
});

describe('links of the operational catalogue stay to review in 2027', () => {
  test('a cycle teaching plan and a semester enrolment are reviewed, without fallback', () => {
    const state = legacyOperationalLinks() as ActivityState;
    const generated = generatedActivities(state);
    for (const event of state.events)
      expect(generatedActivity(generated, event.activity)).toBeUndefined();
    expect(Object.fromEntries(linksToReview(state))).toEqual({
      'legacy-teaching-plan': 'not-generated',
      'legacy-enrolment': 'not-generated',
    });
    // The policy declares the same activities with its own bases; none of them is fulfilled.
    expect(generated.has('teaching-plan:semester:first')).toBe(true);
    expect(generated.has('enrolment:cycle:annual')).toBe(true);
    for (const row of evaluatePlan(state).rows) expect(row.events).toEqual([]);
  });

  test('every frozen 2027 date linked to a retired row is reviewed with its link kept', () => {
    // The stored dates once linked to a row of “Classificação legada”. The transfer notice among
    // them is an activity once per calendar since v16, which every calendar generates.
    const retired = ['forms-teaching-plan-annual', 'legacy-enrolment'];
    const reviewed: string[] = [];
    for (const item of frozen2027) {
      const state = stored(item);
      const review = linksToReview(state);
      for (const event of state.events.filter((event) => retired.includes(event.id))) {
        expect(event.activity, event.id).toBeDefined();
        expect(review.get(event.id), event.id).toBe('not-generated');
        reviewed.push(event.id);
      }
    }
    expect(reviewed.sort()).toEqual(retired);
  });
});

/** A link of the shape its repetition base takes, for a date of the synthetic calendar. */
const linkOf = (id: string, base: ActivityBase): ActivityRef =>
  activityRef(
    {
      once: { activityId: id },
      cycle: { activityId: id, term: 'annual' },
      semester: { activityId: id, semester: 'first' },
      stage: {
        activityId: id,
        offerId: 'integrado',
        position: { status: 'defined', term: 'annual', number: 1 },
      },
    }[base],
  );

/**
 * A link is readable when any catalogue declares its pair; whether the configuration generates it
 * is a classification. A readable link the policy does not generate falls under “Vínculo a
 * conferir” (`not-generated`), and neither reading nor evaluating the plan throws.
 */
test('in 2027 every released pair is readable, and what the policy lacks is reviewed, not an error', () => {
  const base = legacyOperationalLinks() as ActivityState;
  const pairs = activityBases.flatMap((kind) => releasedGlobal[kind].map((id) => ({ id, kind })));
  const current = {
    ...base,
    events: pairs.map(({ id, kind }) => ({
      id: `${id}/${kind}`,
      name: `Data sintética ${id}/${kind}`,
      start: civilDate('2027-02-19'),
      end: civilDate('2027-02-19'),
      effect: 'note',
      category: 'prazo',
      activity: linkOf(id, kind),
      offers: ['integrado'],
    })),
  } as ActivityState;
  const missing = activityBases.flatMap((kind) =>
    releasedGlobal[kind]
      .filter((id) => !released2027[kind].includes(id))
      .map((id) => `${id}/${kind}`),
  );
  const review = linksToReview(current);
  expect(missing.length).toBeGreaterThan(0);
  for (const pair of missing) expect(review.get(pair), pair).toBe('not-generated');
  const generated = generatedActivities(current);
  for (const event of current.events)
    if (!generatedActivity(generated, event.activity))
      expect(review.get(event.id), event.id).toBe('not-generated');
  expect(() => evaluatePlan(current)).not.toThrow();
});
