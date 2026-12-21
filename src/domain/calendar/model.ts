import { type CivilDate } from '../civil-date.ts';
import type { ActivityGroup, ActivityVariant } from './activities/metadata.ts';
import type { ActivityRef } from './activities/activity-ref.ts';

/** Shared contracts for calendar dates and generated activities. */
import type { AcademicTerm, Organization } from './config.ts';
export type { AcademicTerm, Organization } from './config.ts';
export type OfferKind = 'integrado' | 'subsequente' | 'graduacao' | 'posgraduacao';
export type OfferDelivery = 'presencial' | 'ead' | 'a-conferir';
/** Identity is immutable within the calendar; kind determines normative applicability. */
export interface CalendarOffer {
  id: string;
  kind: OfferKind;
  label?: string;
  delivery: OfferDelivery;
  organization: Organization;
  stages?: OfferStages;
  scope?: { status: 'covered' | 'own-regulation' };
  /** Cycles where the campus requires new-student registration by a local rule. */
  intake?: Partial<Record<AcademicTerm, true>>;
}
/** Assessment stages of each cycle of the offer's organization. */
export interface OfferStages {
  status: 'defined';
  perTerm: number;
}
export interface PeriodAssociation {
  status: 'defined';
  offers: string[];
  term: AcademicTerm;
}
/** Stored format version of a calendar's content (`calendarContents.state`). */
export const calendarSchemaVersion = 7;
/** Version seven keeps vacations as linked dates only, with `events` as their one source. */
export interface CalendarContent {
  schemaVersion: typeof calendarSchemaVersion;
  rulesetVersion?: string;
  offers: CalendarOffer[];
  weekdays: number[];
  weekConfirmed: boolean;
  periods: CalendarPeriod[];
  events: CalendarEvent[];
  observanceDates?: Record<string, CivilDate>;
}
/** How a date affects the count of school days (arts. 4º and 5º). */
export type EventEffect = 'include' | 'exclude' | 'note';
export const eventEffects: readonly EventEffect[] = ['include', 'exclude', 'note'];
/** Fields shared by local dates and institutional snapshot entries. */
export interface DateFields {
  id: string;
  name: string;
  start: CivilDate;
  end: CivilDate;
  effect: EventEffect;
  category?: string;
  hours?: number;
  assessmentAutoStart?: CivilDate;
  /**
   * Municipal cause that used to extend the regular notice deadline (Art. 3º, § 2º), retired in
   * `consup-292-2027-v13`. Kept only as stored in submissions and dates left untouched; it has no
   * effect, and editing the date drops it.
   */
  deadlineExtensionCause?: 'municipal-holiday' | 'municipal-recess';
}
/** A local date of the calendar (`state.events`). */
export interface CalendarEvent extends DateFields {
  /** Offers the date reaches: never empty. A linked date counts as fulfilment for every one. */
  offers: string[];
  /** Activity the date serves; absent for a campus date. */
  activity?: ActivityRef;
  /**
   * Date of internal organization of the campus (art. 18): only a date of the
   * campus with effect `note` and an allowed effective category (`internalDateIssue`). Absent
   * means official.
   */
  internal?: true;
}
/**
 * Institutional date copied into a calendar (`institutionalSnapshot`) or projected in the editor.
 * It lists the offers it reached when it was copied (`offers`, never empty).
 * `originalStart`/`originalEnd` keep the base date when an observance moved it; local dates
 * (`state.events`) never carry these fields.
 */
export interface InstitutionalEventSnapshot extends DateFields {
  offers: string[];
  evidence?: string;
  source?: string;
  originalStart?: CivilDate;
  originalEnd?: CivilDate;
  institutional?: boolean;
}

/** Lados fora do ano do calendário admitidos para datas informativas vinculadas. */
export type OutsideYearScope = 'prior' | 'following' | 'both';

export interface ActivityPlanItem {
  id: string;
  /** Link a date of this row carries: the declaration, its base and the row's slot. */
  activity: ActivityRef;
  name: string;
  required?: boolean;
  deadline?: CivilDate;
  /** Activity in the same slot whose end date this activity's dates must not precede. */
  endsNotBefore?: ActivityRef;
  minHours?: number;
  /** Days the linked dates must add up to, exactly, within the calendar year. */
  exactDays?: number;
  month?: number;
  offerId?: string;
  offerIds?: string[];
  modalities?: string[];
  term?: AcademicTerm;
  basis?: string;
  /** Decision that narrows or widens `basis`, with the ruleset version that adopted it. */
  decision?: string;
  reviewCriterionId?: string;
  reason?: string;
  /** Lados fora do ano do calendário (ano ± 1) aceitos como registro informativo (`effect: 'note'`). */
  outsideYear?: OutsideYearScope;
  applicability?: 'required' | 'optional' | 'unconfigured';
  reviewInstruction?: string;
  /** Offers for which the norm leaves the activity optional, with the note shown ('' for none). */
  optionalFor?: Readonly<Record<string, string>>;
  /** Offer organizations for which the activity is optional, with the note shown ('' for none). */
  optionalForOrganization?: Readonly<Partial<Record<Organization, string>>>;
  /** Offer kinds where the activity is optional but recommended: a new record starts with them. */
  recommendedFor?: readonly string[];
  /**
   * Activity this one became part of. The row stays declared so stored links keep reading, but a
   * save moves its dates to that activity, and lists hide the row while it has no date.
   */
  mergedInto?: string;
  /**
   * Ruleset version that retired the activity. The row stays declared so stored links keep
   * reading; it asks for nothing, lists hide it while it has no date, and a save removes its dates.
   */
  retired?: string;
  /** New-student registration, required per offer and cycle by the intake configuration. */
  intake?: boolean;
  /** Subject that groups the activity in the plan, filled by the catalogue. */
  group?: ActivityGroup;
  /** Category prepared for a new record of this activity. */
  defaultCategory?: string;
  /** Form blocks a record of this activity needs. */
  variant?: ActivityVariant;
}

/** Structural inputs shared by pure rules, saved historical states and previews. */
export interface CalendarPeriod {
  id: string;
  name?: string;
  start: CivilDate;
  end: CivilDate;
  association: PeriodAssociation;
}
export interface AssessmentSettings {
  offers: CalendarOffer[];
  year?: number;
  schemaVersion?: typeof calendarSchemaVersion;
  rulesetVersion?: string;
}
export interface TeachingState extends AssessmentSettings {
  year: number;
  weekdays: number[];
  weekConfirmed: boolean;
  periods: CalendarPeriod[];
}
export interface ActivityState extends TeachingState {
  observanceDates?: Record<string, CivilDate>;
  events: CalendarEvent[];
  campus?: string;
}
export interface ReviewEntry {
  id: string;
  status: string;
  reviewed: boolean;
  notes?: string;
}
export interface CalendarReview {
  baseIdentity?: string;
  rulesetVersion?: string;
  calendarId: string;
  calendarVersion: number;
  catalogueRevision: number;
  submissionId?: string;
  applicableNorm?: string;
  entries: ReviewEntry[];
}
export type DateRange = { start: CivilDate; end: CivilDate };

/** A local or institutional date as the day count reads it. */
export type CountingEvent = Pick<
  InstitutionalEventSnapshot,
  'id' | 'effect' | 'start' | 'end' | 'offers' | 'evidence' | 'institutional'
>;
export type StageEvent = CountingEvent & Pick<CalendarEvent, 'activity' | 'assessmentAutoStart'>;

/** An institutional date in the editor projection, marked by its container. */
export type InstitutionalDate = InstitutionalEventSnapshot & { institutional: true };
/** A date of the editor projection (`projectDates`): local or institutional. */
export type ProjectedDate = CalendarEvent | InstitutionalDate;
/** A local date of the projection: the origin comes only from the container. */
export const isLocalDate = <T extends ProjectedDate>(
  event: T,
): event is Exclude<T, { institutional: true }> =>
  (event as { institutional?: boolean }).institutional !== true;

/**
 * Editor projection of a calendar's dates. The origin comes only from the container: every date
 * of the institutional base (snapshot or catalogue projection) is `institutional`, and no local
 * date (`state.events`) is, whatever its ID. The `inst:` prefix stays a key and observance target.
 */
export function projectDates<
  I extends Omit<InstitutionalEventSnapshot, 'institutional'>,
  L extends CalendarEvent,
>(institutional: readonly I[], local: readonly L[]) {
  return [
    ...institutional.map((event) => ({ ...event, institutional: true as const })),
    ...local.map((event) => {
      if (!('institutional' in event)) return event;
      const { institutional: _origin, ...rest } = event as L & { institutional?: unknown };
      return rest as L;
    }),
  ];
}
