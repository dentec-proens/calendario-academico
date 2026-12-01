import type { AssessmentSettings, ActivityPlanItem, CalendarOffer } from '../calendar/model.ts';
import { offerFor } from '../calendar/offers.ts';
import { DomainError } from '../errors.ts';
import { pendingPurgeRules } from '../calendar/activities/pending-purge.ts';
import type { ActivityRule } from '../calendar/activities/rules.ts';
import { consup2922027Policy } from './consup-292-2027/index.ts';
import type { CalendarPolicy, RulesetChange } from './contract.ts';

const policies: readonly CalendarPolicy[] = [consup2922027Policy];

/** Years a calendar may have: those with a configured norm, oldest first. */
export const calendarYears: readonly number[] = policies.map((policy) => policy.year);

const withoutNorm = (year: number | string | undefined) =>
  new DomainError(
    year === undefined || year === ''
      ? 'Informe o ano do calendário.'
      : `Não há norma configurada para ${year}. Os calendários são de ${calendarYears.join(', ')}.`,
  );

/** Refuses a year without a configured norm; a calendar is created only for a year that has one. */
export function assertCalendarYear(year: number) {
  if (!Number.isInteger(year)) throw new DomainError('Ano inválido.');
  if (!calendarYears.includes(year)) throw withoutNorm(year);
}

/** The single place that maps a calendar year to its norm. */
export function policyFor(year: number | string | undefined): CalendarPolicy {
  const policy = policies.find((item) => item.year === Number(year));
  if (!policy) throw withoutNorm(year);
  return policy;
}

/**
 * Every activity a date can be linked to: the declared catalogues of the policies. A link is valid
 * by these declarations, never by the rows a configuration generates.
 */
export const declaredActivityRules = (): readonly Pick<ActivityRule, 'id' | 'repeat'>[] => [
  ...policies.flatMap((policy) => policy.catalogue),
  ...pendingPurgeRules,
];

/** Most recent configured year, offered by default when creating a calendar. */
export const defaultCalendarYear = Math.max(...calendarYears);

/** Whether a persisted ruleset version binds base identity and reviews to its exact version. */
export function bindsRuleset(version: string | undefined): boolean {
  return policies.some((policy) => version?.startsWith(policy.rulesetPrefix));
}

const historyOf = (version: string | undefined): readonly RulesetChange[] =>
  policies.find((policy) => version?.startsWith(policy.rulesetPrefix))?.rulesetChanges ?? [];

/**
 * The version a review or base made under `version` is bound to: the latest one up to it that
 * establishes or tightens requirements. Versions missing from the history are their own boundary.
 */
export function reviewBoundary(
  version: string | undefined,
  changes: readonly RulesetChange[] = historyOf(version),
): string | undefined {
  const index = changes.findIndex((change) => change.version === version);
  if (index < 0) return version;
  return (
    changes
      .slice(0, index + 1)
      .findLast((change) => change.effect === 'establishes' || change.effect === 'tightens')
      ?.version ?? version
  );
}

/** Whether work done under `before` still holds under `after`, since only relaxations or wording changed. */
export const equivalentRulesets = (before: string | undefined, after: string | undefined) =>
  before === after || (before !== undefined && reviewBoundary(before) === reviewBoundary(after));

/** Versions adopted after `before` up to `after`, shown when new rules are adopted. */
export function rulesetChangesBetween(
  before: string | undefined,
  after: string | undefined,
): readonly RulesetChange[] {
  const changes = historyOf(after);
  const end = changes.findIndex((change) => change.version === after);
  return changes.slice(changes.findIndex((change) => change.version === before) + 1, end + 1);
}

/**
 * What a campus needs to hear about: wording changes say nothing, and establishing the rules is not
 * news. A calendar with no recorded version only hears of changes after its last save, since the
 * rest already held when it was edited.
 */
export function announcedRuleChanges(
  rules: { before: string | undefined; changes: readonly RulesetChange[] },
  updatedAt: string,
) {
  return rules.changes.filter(
    (change) =>
      change.effect !== 'editorial' &&
      change.effect !== 'establishes' &&
      (rules.before !== undefined || change.date > updatedAt.slice(0, 10)),
  );
}

export const rulesetVersion = (state: AssessmentSettings) =>
  policyFor(state.year).rulesetVersion(state);

export const applicabilityFor = (
  state: AssessmentSettings,
  requirement: ActivityPlanItem,
  offer: CalendarOffer | string,
) => policyFor(state.year).applicability(state, requirement, resolveOffer(state, offer));

function resolveOffer(state: AssessmentSettings, offer: CalendarOffer | string): CalendarOffer {
  if (typeof offer !== 'string') return offer;
  const resolved = offerFor(state, offer);
  if (!resolved) throw new DomainError('A oferta não pertence ao calendário.');
  return resolved;
}

export const countingMinimums = (state: AssessmentSettings, offer: CalendarOffer | string) =>
  policyFor(state.year).countingMinimums(state, resolveOffer(state, offer));
