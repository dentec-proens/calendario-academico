import { describe, expect, test } from 'vitest';
import {
  activityKey,
  type ActivityBase,
  type ActivityRef,
} from '../../src/domain/calendar/activities/activity-ref.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import type { ActivityState } from '../../src/domain/calendar/model.ts';
import { rules as policyRules } from '../../src/domain/policies/consup-292-2027/requirements.ts';
import {
  cascavelDraft,
  conflictingLinks,
  ivaiporaDraft,
  stageLinksToReview,
} from '../fixtures/pending-links-2027.ts';
import { storedCases, type StoredCase } from '../helpers/stored-fixtures.ts';

/** The 2027 policy generates only its own declarations, whatever the dates of a calendar link. */
const stored = (item: StoredCase) =>
  ({
    ...item.content.state,
    year: item.year,
    campus: item.campus,
  }) as unknown as ActivityState;

const states2027: [string, ActivityState][] = [
  ...storedCases().map((item) => [item.name, stored(item)] as [string, ActivityState]),
  ...[ivaiporaDraft, cascavelDraft, conflictingLinks, stageLinksToReview].map(
    (fixture) => [fixture.name, fixture() as ActivityState] as [string, ActivityState],
  ),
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
