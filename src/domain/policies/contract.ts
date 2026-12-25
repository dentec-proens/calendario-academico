import { type CivilDate } from '../civil-date.ts';
import type { ActivityPlanItem, AssessmentSettings, CalendarOffer } from '../calendar/model.ts';
import type { ActivityRule } from '../calendar/activities/rules.ts';
import type { ReviewCriterion, ReviewSection, ReviewSource } from '../reviews/criterion.ts';

export type Applicability = 'required' | 'optional' | 'unconfigured';

/** What the system does not check about a criterion, shown to the reviewer. */
export interface ReviewNote {
  text: string;
}

/**
 * Effect of a ruleset version on work done under the previous ones. Only `establishes` and
 * `tightens` reopen reviews and base incorporation; a change that both tightens and relaxes
 * is a `tightens`.
 */
export type RulesetEffect = 'establishes' | 'tightens' | 'relaxes' | 'editorial';

interface RulesetChangeFields {
  version: string;
  /** Date the change was adopted, `YYYY-MM-DD`. */
  date: CivilDate;
  /** Provision of the norm the change applies, never a management decision. */
  source: string;
  summary: string;
}

/**
 * One version of a ruleset. The criteria of a `tightens` version are the review criteria it
 * reopens, so they are required: `'all'` when the change reaches every criterion or none can be
 * named. Establishing the rules reopens every criterion. For the other effects they only tell the
 * reader which criteria the change touched.
 */
export type RulesetChange = RulesetChangeFields &
  (
    | { effect: 'establishes'; criteria?: never }
    | { effect: 'tightens'; criteria: readonly string[] | 'all' }
    | { effect: 'relaxes' | 'editorial'; criteria?: readonly string[] }
  );

export interface CalendarWindow {
  start: CivilDate;
  latestStart: CivilDate;
  end: CivilDate;
  basis: string;
}

export interface Minimum {
  days: number;
  basis: string;
}

/**
 * Everything that varies with the norm governing a calendar year. Consumers ask the policy
 * selected by `policyFor(year)` instead of comparing years, so a new year is one new module
 * registered in `registry.ts`.
 */
/** Dates a campus may choose: a closed list, or any day of an inclusive interval. */
export type ObservanceDates =
  | { kind: 'list'; dates: readonly CivilDate[] }
  | { kind: 'range'; start: CivilDate; end: CivilDate };

export interface ObservanceRule {
  key: string;
  eventCode: string;
  label: string;
  allowed: ObservanceDates;
  /** What the campus reads instead of the technical limits, as the norm words it. */
  guidance?: string;
  basis: string;
}

export interface CalendarPolicy {
  observances: readonly ObservanceRule[];
  /** Civil year governed by the policy: a calendar exists only for a year with a policy. */
  year: number;
  /**
   * Prefix of persisted ruleset versions bound to this policy. The base identity and human reviews
   * are tied to the exact ruleset version, so a rules change needs a new review.
   */
  rulesetPrefix: string;
  /**
   * Ordered history of the ruleset. The last entry is the current version; versions after the
   * latest `establishes`/`tightens` one are equivalent.
   */
  rulesetChanges: readonly RulesetChange[];
  /**
   * First version from which the `criteria` of every tightening are checked against fingerprints
   * of each criterion (`ruleset-history.test.ts`). Earlier lists were written by hand and may leave
   * out a criterion the change reached, so work saved under an earlier version reopens every
   * criterion.
   */
  criteriaFingerprintedSince: string;
  rulesetVersion(state: AssessmentSettings): string;
  /**
   * Declared activity rules. `requirements` expands them, and the portal's rules page (`/regras`)
   * shows them for review against the norm.
   */
  catalogue: readonly ActivityRule[];
  /** Requirements linked to coverage. */
  requirements(state: AssessmentSettings): ActivityPlanItem[];
  /** The precedence among a requirement's fields belongs to each policy. */
  applicability(
    state: AssessmentSettings,
    requirement: ActivityPlanItem,
    offer: CalendarOffer,
  ): Applicability;
  /** Short explanation shown next to an activity the norm leaves optional for an offer. */
  applicabilityNote?(requirement: ActivityPlanItem, offer: CalendarOffer): string | undefined;
  window(state: AssessmentSettings): CalendarWindow | null;
  /** Minimum teaching days actually enforced by counting; `null` means not configured. */
  countingMinimums(
    state: AssessmentSettings,
    offer: CalendarOffer,
  ): { annual: Minimum | null; semester: Minimum | null };
  /** Offers the norm leaves to their own regulation. */
  excludes(offer: CalendarOffer): boolean;
  /**
   * Which declared activities may make a day a school day (`schoolDayNature`). Absent: dates keep
   * any effect. Activities in neither list are deadlines or milestones.
   */
  schoolDay?: {
    basis: string;
    /** Activities with the effective participation of teachers and students. */
    schoolDayActivities: readonly string[];
    /** Activities that take a day without students: classes kept or suspended. */
    meetings: readonly string[];
  };
  /** Human confirmation of the norm's scope, required before asserting compliance. */
  scope?: {
    /** Short name of the norm shown in the editor. */
    norm: string;
    readinessIssue: string;
  };
  review: {
    source: ReviewSource;
    criteria: readonly ReviewCriterion[];
    /**
     * Semantic presentation groups for the review screen only. Does not alter `criteria` order,
     * SEI export or policy fingerprints.
     */
    sections?: readonly ReviewSection[];
    /** Full citation of the applicable norm, when the policy identifies it. */
    citation?: string;
    /** Official publication of that norm. */
    citationUrl?: string;
    /** Thresholds compared in the review findings. */
    dayMinimums: { annual: number; semester: number };
    /** What the reviewer must check by hand, by criterion. */
    notes?: Readonly<Record<string, readonly ReviewNote[]>>;
    /** Records the name search of a criterion must leave out. */
    excludeFromSearch?(criterionId: string, event: { id: string; name: string }): boolean;
    /** Devices of the norm with no criterion of their own, listed for the reviewer. */
    notEvaluated?: readonly string[];
  };
}
