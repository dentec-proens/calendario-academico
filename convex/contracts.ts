import { v } from 'convex/values';
import { publicMember } from './access/contracts';
import {
  domainState,
  contentState,
  organization,
  calendarOffer,
  modality,
  effect,
  calendarStatus,
  regime,
  returnedCriterion,
  submissionDecision,
  reviewFields,
  reviewEntry,
  institutionalEventSnapshot,
} from './validators';

export const readiness = v.object({
  humanReview: v.optional(
    v.object({
      current: v.boolean(),
      reviewedCriterionIds: v.array(v.string()),
    }),
  ),
  /** Omitted for another campus: being ready depends on the review, which only the owner sees. */
  ready: v.optional(v.boolean()),
  issues: v.array(v.string()),
  warnings: v.array(v.string()),
  /** True only for a published calendar. */
  officialApproval: v.boolean(),
});
export const campusDto = v.object({
  id: v.id('campuses'),
  name: v.string(),
  archived: v.boolean(),
});
export const catalogueEventDto = v.object({
  id: v.string(),
  name: v.string(),
  start: v.string(),
  end: v.string(),
  effect,
  category: v.string(),
  evidence: v.string(),
  modalities: v.array(modality),
  active: v.boolean(),
});
export const catalogueDto = v.object({
  revision: v.number(),
  events: v.array(catalogueEventDto),
});
export const summary = v.object({
  id: v.id('calendars'),
  name: v.string(),
  campusId: v.id('campuses'),
  campusName: v.string(),
  year: v.number(),
  offerKinds: v.array(modality),
  status: calendarStatus,
  statusRevision: v.number(),
  label: v.optional(v.string()),
  derivedFrom: v.optional(v.id('calendars')),
  seiProcess: v.optional(v.string()),
  publishedAt: v.optional(v.string()),
  archivedAt: v.optional(v.string()),
  supersededByName: v.optional(v.string()),
  courses: v.string(),
  classes: v.string(),
  shifts: v.string(),
  version: v.number(),
  updatedAt: v.string(),
  createdByName: v.optional(v.string()),
  updatedByName: v.optional(v.string()),
  deletedAt: v.optional(v.string()),
});
export const reviewAssignee = v.union(
  v.null(),
  v.object({ id: v.id('users'), name: v.string(), at: v.string() }),
);
export const reviewerOption = v.object({ id: v.id('users'), name: v.string() });
export const queueCount = v.object({ count: v.number(), more: v.boolean() });

export const reviewQueueItem = v.object({
  ...summary.fields,
  statusAt: v.string(),
  assignee: reviewAssignee,
  submission: v.union(
    v.null(),
    v.object({
      id: v.id('calendarSubmissions'),
      sequence: v.number(),
      submittedAt: v.string(),
      resubmission: v.boolean(),
    }),
  ),
  review: v.union(
    v.null(),
    v.object({
      revision: v.number(),
      reviewerName: v.string(),
      updatedAt: v.string(),
      reviewed: v.number(),
      total: v.number(),
      calendarChanged: v.boolean(),
      otherSubmission: v.boolean(),
      /**
       * Criteria to reassess after new rules: `'all'` when the rules adopted after the parecer was
       * saved reopened every criterion; otherwise how many they reopened plus those of the
       * reassessment the parecer carries still to assess (possibly 0 when the rules changed),
       * or `null` when nothing is left. `reviewed` never counts a reopened criterion.
       */
      reopened: v.union(v.null(), v.literal('all'), v.number()),
      /**
       * Whether rules were adopted after the parecer was saved; otherwise `reopened` counts only
       * what its saved reassessment still has to assess. Absent in rows of older servers.
       */
      rulesChanged: v.optional(v.boolean()),
    }),
  ),
});
export const decisionDto = v.object({
  ...submissionDecision.fields,
  at: v.string(),
  by: v.optional(submissionDecision.fields.by),
});
export const currentSubmissionDto = v.object({
  id: v.id('calendarSubmissions'),
  sequence: v.number(),
  submittedAt: v.string(),
  submittedBy: v.string(),
  submittedFrom: v.union(v.literal('rascunho'), v.literal('devolvido')),
  previousSubmissionId: v.optional(v.id('calendarSubmissions')),
  outcome: v.union(
    v.literal('submitted'),
    v.literal('withdrawn'),
    v.literal('returned'),
    v.literal('concluded'),
    v.literal('reopened'),
    v.literal('published'),
    v.literal('unpublished'),
  ),
});
export const lastReturnDto = v.object({
  submissionId: v.id('calendarSubmissions'),
  sequence: v.number(),
  at: v.string(),
  note: v.string(),
  by: v.optional(v.string()),
  returnedCriteria: v.optional(v.array(returnedCriterion)),
});
export const submissionListItem = v.object({
  id: v.id('calendarSubmissions'),
  calendarId: v.id('calendars'),
  sequence: v.number(),
  submittedAt: v.string(),
  submittedBy: v.string(),
  submittedFrom: v.union(v.literal('rascunho'), v.literal('devolvido')),
  previousSubmissionId: v.optional(v.id('calendarSubmissions')),
  contentVersion: v.number(),
  decisions: v.array(decisionDto),
});
export const submissionContentDto = v.object({
  ...submissionListItem.fields,
  state: domainState,
  catalogueRevision: v.number(),
  institutionalSnapshot: v.array(institutionalEventSnapshot),
  offerKinds: v.array(modality),
});
export const reviewDto = v.object({
  ...reviewFields,
  updatedAt: v.string(),
  officialApproval: v.literal(false),
});
export const calendarDto = v.object({
  ...summary.fields,
  state: domainState,
  /**
   * The effective base again, as in `institutionalEvents` and `currentCatalogueRevision`, for tabs
   * opened before the release that froze the base only on publication: they map over it. The client
   * no longer reads them; they leave in a release after the contraction of that migration.
   */
  catalogueRevision: v.number(),
  institutionalSnapshot: v.array(institutionalEventSnapshot),
  submission: v.union(v.null(), currentSubmissionDto),
  lastReturn: v.union(v.null(), lastReturnDto),
  readiness,
  institutionalEvents: v.array(institutionalEventSnapshot),
  currentCatalogueRevision: v.number(),
});
export const bootstrapDto = v.object({
  user: publicMember,
  campuses: v.array(campusDto),
  catalogue: catalogueDto,
  calendars: v.array(summary),
  users: v.array(publicMember),
});
export const createInput = v.object({
  campusId: v.id('campuses'),
  year: v.number(),
  /** The label that tells the calendar apart from the others of its campus and year. */
  label: v.string(),
  offers: v.array(v.object({ kind: modality, organization, label: v.optional(v.string()) })),
  /** Optional: the campus may not have the SEI process yet and informs it later in the editor. */
  seiProcess: v.optional(v.string()),
});
export const identityInput = v.object({
  courses: v.string(),
  classes: v.string(),
  shifts: v.string(),
});
export const saveState = v.object({
  ...contentState.fields,
  /** Ignored: sent by tabs opened before a save stopped checking the ruleset stamp. */
  rulesetVersion: v.optional(v.string()),
  year: v.number(),
  campus: v.string(),
});
const saveFields = {
  version: v.number(),
  /** Ignored: sent by tabs opened before a save stopped recording the base. */
  catalogueRevision: v.optional(v.number()),
};
export const saveInput = v.object({ ...saveFields, state: saveState });
export const baseSnapshotDto = v.object({
  rulesetVersion: v.optional(v.string()),
  revision: v.number(),
  events: v.array(institutionalEventSnapshot),
});
export const saveResult = v.object({
  /**
   * The base in force, which the editor already reads from the calendar. Only tabs opened before a
   * save stopped recording the base read it here.
   */
  base: baseSnapshotDto,
  version: v.number(),
  state: domainState,
  updatedAt: v.string(),
  unchanged: v.optional(v.boolean()),
  readiness,
});
export const reviewInput = v.object({
  /**
   * Format of the calendar the reviewer opened. Criteria entries name no date, so without it a
   * client built for an earlier format could still save a review over a converted calendar; the literal
   * refuses it.
   */
  schemaVersion: v.literal(7),
  rulesetVersion: v.optional(v.string()),
  baseIdentity: v.optional(v.string()),
  revision: v.number(),
  calendarVersion: v.number(),
  catalogueRevision: v.number(),
  conclusion: v.string(),
  entries: v.array(reviewEntry),
  applicableNorm: v.optional(v.string()),
  /**
   * Sent by tabs opened before the reassessment had its own confirmation: it stamps the parecer
   * with the current calendar, base and submission, as "Confirmo que reavaliei" does.
   */
  acknowledgeStale: v.optional(v.boolean()),
  /** The round the reviewer opened; a review never lands on a later submission. */
  submissionId: v.optional(v.id('calendarSubmissions')),
});
export const catalogueInput = v.object({
  ...catalogueEventDto.fields,
  id: v.optional(v.string()),
  revision: v.number(),
});
const candidate = v.object({
  id: v.string(),
  name: v.string(),
  start: v.string(),
  end: v.string(),
  evidence: v.string(),
  origin: v.union(v.literal('base'), v.literal('campus')),
  category: v.optional(v.string()),
  baseStart: v.optional(v.string()),
  /** The offers the date reaches, by name; empty in a calendar with a single offer. */
  offers: v.array(v.string()),
});
const planCoverage = v.union(v.literal('pending'), v.literal('partial'), v.literal('complete'));
const planApplicability = v.union(
  v.literal('required'),
  v.literal('optional'),
  v.literal('unconfigured'),
);
const reviewEvidence = v.union(
  v.object({
    kind: v.literal('counts'),
    provisional: v.boolean(),
    issue: v.optional(v.string()),
    rows: v.array(
      v.object({
        offer: v.string(),
        period: v.optional(v.string()),
        days: v.number(),
        minimum: v.union(v.number(), v.null()),
        met: v.union(v.boolean(), v.null()),
      }),
    ),
  }),
  v.object({
    kind: v.literal('dates'),
    state: v.union(
      v.literal('compared'),
      v.literal('scope'),
      v.literal('empty'),
      v.literal('listed'),
    ),
    withinWindow: v.optional(v.boolean()),
    rows: v.array(v.object({ label: v.string(), start: v.string(), end: v.string() })),
  }),
  v.object({
    kind: v.literal('coverage'),
    rows: v.array(
      v.object({
        offer: v.string(),
        activity: v.string(),
        title: v.string(),
        slot: v.union(v.string(), v.null()),
        dates: v.array(v.object({ name: v.string(), start: v.string(), end: v.string() })),
        applicability: planApplicability,
        coverage: planCoverage,
        issues: v.array(v.string()),
        warnings: v.array(v.string()),
      }),
    ),
  }),
  v.object({
    kind: v.literal('saturdays'),
    rows: v.array(
      v.object({
        name: v.string(),
        start: v.string(),
        end: v.string(),
        offers: v.array(v.string()),
      }),
    ),
  }),
  v.object({ kind: v.literal('search') }),
  v.object({ kind: v.literal('documental') }),
  v.object({ kind: v.literal('unavailable'), reason: v.string() }),
);
const criterion = v.object({
  id: v.string(),
  title: v.string(),
  item: v.string(),
  pattern: v.union(v.string(), v.number(), v.null()),
  requirement: v.union(v.string(), v.null()),
  source: v.string(),
  evidence: reviewEvidence,
  /** What the norm asks of each offer under the criterion. */
  scope: v.array(
    v.object({
      applicability: planApplicability,
      offers: v.array(v.string()),
      /** Why the norm leaves the activity optional for these offers, when the policy says. */
      note: v.union(v.string(), v.null()),
    }),
  ),
  /** Records found only by name and category: a hint, never evidence. */
  candidates: v.array(candidate),
  /** Internal dates (art. 18): listed apart, never evidence of the criterion. */
  internalDates: v.array(candidate),
  toCheck: v.array(v.string()),
  suggestion: v.union(
    v.literal('ATENDIDO'),
    v.literal('NAO_ATENDIDO'),
    v.literal('NAO_APLICAVEL'),
    v.null(),
  ),
  initial: v.object({ ...reviewEntry.fields, finding: v.string() }),
});
export const reviewSupportDto = v.object({
  assignee: reviewAssignee,
  rulesetVersion: v.optional(v.string()),
  source: v.object({
    id: v.string(),
    year: v.number(),
    title: v.string(),
    norm: v.string(),
  }),
  scopeConfirmed: v.boolean(),
  notEvaluated: v.array(v.string()),
  officialApproval: v.boolean(),
  status: calendarStatus,
  statusRevision: v.number(),
  submission: v.union(v.null(), currentSubmissionDto),
  calendar: v.object({
    id: v.id('calendars'),
    name: v.string(),
    campus: v.string(),
    courses: v.string(),
    year: v.number(),
    offerKinds: v.array(modality),
    offers: v.array(calendarOffer),
    regime,
    version: v.number(),
    /** The calendar's, which the reviewers change while it is under review. */
    seiProcess: v.optional(v.string()),
  }),
  criteria: v.array(criterion),
  /** Every date and period limit of the calendar, with the criteria each one serves. */
  dates: v.array(
    v.object({
      key: v.string(),
      name: v.string(),
      start: v.string(),
      end: v.string(),
      edge: v.optional(v.union(v.literal('start'), v.literal('end'))),
      drawn: v.optional(v.literal('limits')),
      category: v.optional(v.string()),
      origin: v.union(v.literal('base'), v.literal('campus'), v.literal('period')),
      internal: v.boolean(),
      offers: v.array(v.string()),
      criteria: v.array(
        v.object({
          id: v.string(),
          as: v.union(v.literal('evidence'), v.literal('hint'), v.literal('internal')),
        }),
      ),
    }),
  ),
  teachingDays: v.array(
    v.object({
      offerId: v.string(),
      label: v.string(),
      total: v.number(),
      byPeriod: v.record(v.string(), v.number()),
      provisional: v.boolean(),
    }),
  ),
  conflicts: v.array(
    v.object({
      date: v.string(),
      code: v.string(),
      inclusionIds: v.array(v.string()),
      exclusionIds: v.array(v.string()),
    }),
  ),
  countError: v.union(v.string(), v.null()),
  initialConclusion: v.string(),
  catalogueRevision: v.number(),
  /** The institutional events changed since the submission, and their effect on teaching days. */
  baseChanges: v.array(v.string()),
  /** The content pendencies under the rules and base in force: only a return resolves them. */
  contentIssues: v.array(v.string()),
  review: v.union(reviewDto, v.null()),
  /**
   * Criteria the rules adopted since the saved parecer reopened, from `reopenedCriteria`: `null`
   * without a saved parecer or under rules equivalent to its own; `'all'` when every criterion
   * goes back to the reviewer. The other criteria keep their saved entries.
   */
  reopenedCriteria: v.union(v.null(), v.literal('all'), v.array(v.string())),
  stale: v.boolean(),
  baseIdentity: v.string(),
});
export const exportDto = v.object({
  html: v.string(),
  body: v.string(),
  text: v.string(),
});
