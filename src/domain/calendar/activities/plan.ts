import type { AssessmentSettings, ActivityPlanItem } from '../model.ts';
import { policyFor } from '../../policies/registry.ts';

export const activityPlan = (state: AssessmentSettings): ActivityPlanItem[] =>
  policyFor(state.year).requirements(state);
