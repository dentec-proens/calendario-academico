import type { ActivityRule } from './rules.ts';

/**
 * Links that only three drafts of 2027 still hold, from the operational checklist of years without
 * a norm, now removed. They stay declared so those drafts keep reading until
 * `purgeOperationalDrafts` (`convex/migrations.ts`) deletes them; the contraction removes this
 * file with the migration (docs/plans/somente-anos-com-norma.md).
 */
export const pendingPurgeRules: readonly Pick<ActivityRule, 'id' | 'repeat'>[] = [
  { id: 'teaching-plan', repeat: 'cycle' },
  { id: 'enrolment', repeat: 'semester' },
  { id: 'adjustment', repeat: 'semester' },
  { id: 'withdrawal', repeat: 'semester' },
  { id: 'component-cancellation', repeat: 'semester' },
];
