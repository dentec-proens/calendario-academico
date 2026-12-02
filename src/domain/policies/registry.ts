import type {
  AssessmentSettings,
  ActivityPlanItem,
  CalendarOffer,
  OfferKind,
} from '../calendar/model.ts';
import { offerFor } from '../calendar/offers.ts';
import { DomainError } from '../errors.ts';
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
export const declaredActivityRules = (): readonly ActivityRule[] =>
  policies.flatMap((policy) => policy.catalogue);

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

/** The criteria a version reopens: none for a relaxation or a wording change. */
const reopenedBy = (change: RulesetChange): 'all' | readonly string[] =>
  change.effect === 'establishes' ? 'all' : change.effect === 'tightens' ? change.criteria : [];

/**
 * Review criteria whose saved assessment no longer holds when work done under `before` is opened
 * under `after`, in the policy's criteria order. It fails closed: a version missing from the
 * history, a `before` earlier than the policy's `criteriaFingerprintedSince` or later than `after`,
 * and a tightening that names no criteria reopen them all.
 */
export function reopenedCriteria(
  before: string | undefined,
  after: string | undefined,
): 'all' | readonly string[] {
  if (before === undefined || after === undefined) return 'all';
  if (equivalentRulesets(before, after)) return [];
  const policy = policies.find((item) => after.startsWith(item.rulesetPrefix));
  if (!policy) return 'all';
  const changes = policy.rulesetChanges;
  const start = changes.findIndex((change) => change.version === before);
  const end = changes.findIndex((change) => change.version === after);
  const tracked = changes.findIndex(
    (change) => change.version === policy.criteriaFingerprintedSince,
  );
  if (start < 0 || end < 0 || start > end || tracked < 0 || start < tracked) return 'all';
  const reopened = new Set<string>();
  for (const change of changes.slice(start + 1, end + 1)) {
    const criteria = reopenedBy(change);
    if (criteria === 'all' || (change.effect === 'tightens' && !criteria.length)) return 'all';
    for (const id of criteria) reopened.add(id);
  }
  const order = policy.review.criteria.map((criterion) => criterion.id);
  const position = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...reopened].sort((a, b) => position(a) - position(b) || a.localeCompare(b));
}

/** Versions adopted after `before` up to `after`, shown when new rules are adopted. */
export function rulesetChangesBetween(
  before: string | undefined,
  after: string | undefined,
): readonly RulesetChange[] {
  const changes = historyOf(after);
  const end = changes.findIndex((change) => change.version === after);
  return changes.slice(changes.findIndex((change) => change.version === before) + 1, end + 1);
}

/** The civil date in Brasília of an instant, the calendar in which versions are dated. */
const civilDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });

/**
 * What a campus needs to hear about: the versions adopted up to `current` since the calendar's last
 * save, since the rest already held when it was edited. Wording changes say nothing, and establishing
 * the rules is not news. No calendar stores the rules it follows before its publication, so the date
 * of the last save is the reference. A version carries only its day, so a save on that day may
 * precede it and still hears about it.
 */
export function announcedRuleChanges(current: string | undefined, updatedAt: string) {
  const saved = civilDay.format(new Date(updatedAt));
  return rulesetChangesBetween(undefined, current).filter(
    (change) =>
      change.effect !== 'editorial' && change.effect !== 'establishes' && change.date >= saved,
  );
}

export const rulesetVersion = (state: AssessmentSettings) =>
  policyFor(state.year).rulesetVersion(state);

/**
 * The ruleset version from the year and the offer kinds a calendar row mirrors, for lists that do
 * not read the content. A version depends only on which kinds of offer the norm covers;
 * `ruleset-history.test.ts` checks it against `rulesetVersion` over the reference configurations.
 */
export const rulesetVersionOfKinds = (year: number, offerKinds: readonly OfferKind[]) =>
  rulesetVersion({
    year,
    offers: offerKinds.map((kind) => ({
      id: kind,
      kind,
      delivery: 'a-conferir',
      organization: 'anual',
    })),
  });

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
