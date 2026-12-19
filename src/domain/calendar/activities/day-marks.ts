import { isAssessmentStage, type ActivityRef } from './activity-ref.ts';
import { eventCategory } from './categories.ts';

/**
 * Whether a date marks only its first and last days on a calendar grid. A stage or another limit
 * says when something starts and ends; painting every day between would hide the dates within it.
 */
export const marksOnlyLimits = (date: {
  category?: string;
  effect?: string;
  activity?: ActivityRef;
}) => eventCategory(date) === 'limite' || isAssessmentStage(date.activity);

/**
 * What a limit starts or ends, for a label that says which of the two it is: stage names generated
 * from the checklist already carry "— início e término".
 */
export const limitSubject = (name: string) =>
  name.replace(/\s*[—–-]\s*início e término\b/i, '').trim();
