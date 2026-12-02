import type { readCalendarDates } from '../src/domain/calendar/civil-dates.ts';
import { modalityIds, academicTerms, assessmentStageValues } from '../src/domain/calendar/config';
import { calendarStatuses } from '../src/domain/calendar/lifecycle.ts';
import { v } from 'convex/values';
import type { Infer } from 'convex/values';

export const modality = v.union(...modalityIds.map((id) => v.literal(id)));
export const effect = v.union(v.literal('include'), v.literal('exclude'), v.literal('note'));
export const calendarStatus = v.union(...calendarStatuses.map((status) => v.literal(status)));
export const lifecycleAction = v.union(
  v.literal('submit'),
  v.literal('withdraw'),
  v.literal('startReview'),
  v.literal('return'),
  v.literal('conclude'),
  v.literal('reopen'),
  v.literal('publish'),
  v.literal('archive'),
  v.literal('reinstate'),
);
export const regime = v.union(
  v.literal('anual'),
  v.literal('semestral'),
  v.literal('misto'),
  v.null(),
);
export const academicTerm = v.union(...academicTerms.map((term) => v.literal(term)));
export const periodAssociation = v.object({
  status: v.literal('defined'),
  offers: v.array(v.string()),
  term: academicTerm,
});
export const stages = v.union(...assessmentStageValues.map((count) => v.literal(count)));
export const period = v.object({
  id: v.string(),
  name: v.string(),
  start: v.string(),
  end: v.string(),
  association: periodAssociation,
});
/**
 * Link of a date with the activity it serves: one shape per repetition base.
 * The declared IDs of each base are checked by the domain (`activityRef()`), not by prefix.
 */
const stagePosition = v.object({
  status: v.literal('defined'),
  term: academicTerm,
  number: v.number(),
});
export const activityRef = v.union(
  v.object({ activityId: v.string() }),
  v.object({ activityId: v.string(), term: academicTerm }),
  v.object({ activityId: v.string(), semester: v.union(v.literal('first'), v.literal('second')) }),
  v.object({ activityId: v.string(), offerId: v.string(), position: stagePosition }),
);
export const event = v.object({
  id: v.string(),
  name: v.string(),
  start: v.string(),
  end: v.string(),
  effect,
  category: v.optional(v.string()),
  activity: v.optional(activityRef),
  /** Internal date of the campus (art. 18); eligibility is checked by the domain. */
  internal: v.optional(v.literal(true)),
  /** Offers the date reaches; the domain checks that the list is not empty. */
  offers: v.array(v.string()),
  hours: v.optional(v.number()),
  assessmentAutoStart: v.optional(v.string()),
  deadlineExtensionCause: v.optional(
    v.union(v.literal('municipal-holiday'), v.literal('municipal-recess')),
  ),
});
export const institutionalEvent = v.object({
  name: v.string(),
  start: v.string(),
  end: v.string(),
  effect,
  category: v.string(),
  evidence: v.string(),
  modalities: v.array(modality),
  active: v.boolean(),
});
/** Institutional dates never carry an activity link. */
export const institutionalEventSnapshot = v.object({
  id: v.string(),
  name: v.string(),
  start: v.string(),
  end: v.string(),
  effect,
  evidence: v.string(),
  category: v.optional(v.string()),
  offers: v.array(v.string()),
  hours: v.optional(v.number()),
  assessmentAutoStart: v.optional(v.string()),
  deadlineExtensionCause: v.optional(
    v.union(v.literal('municipal-holiday'), v.literal('municipal-recess')),
  ),
  active: v.optional(v.boolean()),
  source: v.optional(v.string()),
  institutional: v.optional(v.boolean()),
  originalStart: v.optional(v.string()),
  originalEnd: v.optional(v.string()),
});
export const organization = v.union(v.literal('anual'), v.literal('semestral'));
export const calendarOffer = v.object({
  id: v.string(),
  kind: modality,
  label: v.optional(v.string()),
  delivery: v.union(v.literal('presencial'), v.literal('ead'), v.literal('a-conferir')),
  organization,
  stages: v.optional(
    v.object({
      status: v.literal('defined'),
      perTerm: v.union(v.literal(1), v.literal(2), v.literal(3), v.literal(4)),
    }),
  ),
  scope: v.optional(
    v.object({
      status: v.union(v.literal('covered'), v.literal('own-regulation')),
    }),
  ),
  intake: v.optional(v.record(v.string(), v.literal(true))),
});
export const contentState = v.object({
  schemaVersion: v.literal(7),
  rulesetVersion: v.optional(v.string()),
  offers: v.array(calendarOffer),
  weekdays: v.array(v.number()),
  weekConfirmed: v.boolean(),
  periods: v.array(period),
  events: v.array(event),
  observanceDates: v.optional(v.record(v.string(), v.string())),
});
export const domainState = v.object({
  ...contentState.fields,
  year: v.number(),
  campus: v.string(),
});
export const unavailableFile = v.object({
  sourceReference: v.string(),
  reason: v.literal('not_migrated'),
});
export const fileFields = {
  storageId: v.optional(v.id('_storage')),
  unavailableFile: v.optional(unavailableFile),
  hash: v.string(),
  filename: v.string(),
};
export const documentType = v.union(
  v.literal('norma'),
  v.literal('referencia'),
  v.literal('parecer'),
);
export const documentStatus = v.union(
  v.literal('rascunho'),
  v.literal('vigente'),
  v.literal('arquivado'),
);
export const documentSnapshot = v.object({
  id: v.id('documents'),
  year: v.number(),
  type: documentType,
  title: v.string(),
  source: v.string(),
  ...fileFields,
  size: v.optional(v.number()),
  status: documentStatus,
  version: v.number(),
  createdAt: v.number(),
  createdBy: v.optional(v.id('users')),
  publishedAt: v.optional(v.number()),
  publishedBy: v.optional(v.id('users')),
  archivedAt: v.optional(v.number()),
});
export const reviewEntry = v.object({
  id: v.string(),
  status: v.union(
    v.literal('PENDENTE'),
    v.literal('ATENDIDO'),
    v.literal('NAO_ATENDIDO'),
    v.literal('NAO_APLICAVEL'),
  ),
  notes: v.string(),
  reviewed: v.boolean(),
});
/**
 * What new rules reopened in a parecer and what it said before about each reopened criterion, kept
 * while the parecer answers the same submission. Absent from pareceres that never had one.
 */
export const reviewReassessment = v.object({
  reopened: v.union(v.literal('all'), v.array(v.string())),
  rulesetVersion: v.optional(v.string()),
  previous: v.array(v.object({ ...reviewEntry.fields, rulesetVersion: v.optional(v.string()) })),
});
export const reviewFields = {
  rulesetVersion: v.optional(v.string()),
  /** Absent in reviews written before submissions existed; saving again binds the review. */
  submissionId: v.optional(v.id('calendarSubmissions')),
  baseIdentity: v.optional(v.string()),
  calendarId: v.id('calendars'),
  calendarVersion: v.number(),
  catalogueRevision: v.number(),
  revision: v.number(),
  source: v.string(),
  entries: v.array(reviewEntry),
  conclusion: v.string(),
  applicableNorm: v.string(),
  reviewer: v.object({ id: v.id('users'), name: v.string() }),
  updatedAt: v.number(),
  reassessment: v.optional(reviewReassessment),
};
export const actorRef = v.object({ id: v.id('users'), name: v.string() });
/** A return's copy of one unmet criterion: the name and the observation, nothing about the review. */
export const returnedCriterion = v.object({
  criterionId: v.string(),
  title: v.string(),
  note: v.optional(v.string()),
});
export const submissionDecision = v.object({
  action: v.union(
    v.literal('withdrawn'),
    v.literal('returned'),
    v.literal('concluded'),
    v.literal('reopened'),
    v.literal('published'),
  ),
  at: v.number(),
  by: actorRef,
  reviewRevision: v.optional(v.number()),
  note: v.optional(v.string()),
  /** Returns only, and absent from the older ones: the campus cannot read the parecer itself. */
  returnedCriteria: v.optional(v.array(returnedCriterion)),
});
/**
 * The base a publication froze: the applicable events, the catalogue revision they came from and
 * the rules the calendar was approved under. Written only by the publication and never removed.
 */
export const contentPublication = v.object({
  events: v.array(institutionalEventSnapshot),
  catalogueRevision: v.number(),
  rulesetVersion: v.string(),
});
/**
 * A legacy list of reference documents, copied into contents, submissions and pareceres. Nothing
 * reads it anymore.
 */
export const legacyDocumentSnapshot = v.optional(v.array(documentSnapshot));
export const contentFields = {
  calendarId: v.id('calendars'),
  /**
   * What the campus wrote. `rulesetVersion` is a legacy stamp only `migrateContentPublication`
   * removes; it stays accepted here because the submission shares this validator.
   */
  state: contentState,
  /** Present exactly when the calendar was published. */
  publication: v.optional(contentPublication),
  // Contraction pending: the copy of the base each content used to keep. `migrateContentPublication`
  // moves it into `publication` when published and removes it from every content.
  catalogueRevision: v.optional(v.number()),
  institutionalSnapshot: v.optional(v.array(institutionalEventSnapshot)),
  documentSnapshot: legacyDocumentSnapshot,
};
export const submissionFields = {
  calendarId: v.id('calendars'),
  sequence: v.number(),
  submittedAt: v.number(),
  submittedBy: actorRef,
  submittedFrom: v.union(v.literal('rascunho'), v.literal('devolvido')),
  /** The returned submission this one answers, when sent again after a return. */
  previousSubmissionId: v.optional(v.id('calendarSubmissions')),
  contentVersion: v.number(),
  contentHash: v.string(),
  state: contentState,
  catalogueRevision: v.number(),
  institutionalSnapshot: v.array(institutionalEventSnapshot),
  offerKinds: v.array(modality),
  campusName: v.string(),
  /** Append only: the current outcome is the last decision. */
  decisions: v.array(submissionDecision),
};
export const auditTarget = v.union(
  v.object({ type: v.literal('user'), id: v.id('users') }),
  v.object({ type: v.literal('calendar'), id: v.id('calendars') }),
  v.object({ type: v.literal('document'), id: v.id('documents') }),
  v.object({ type: v.literal('campus'), id: v.id('campuses') }),
  v.object({
    type: v.literal('institutionalEvent'),
    id: v.id('institutionalEvents'),
  }),
  v.object({ type: v.literal('archived'), reference: v.string() }),
);
export type ContentState = Infer<typeof contentState>;
export type DomainState = ReturnType<typeof readCalendarDates<Infer<typeof domainState>>>;
export type ReviewFields = {
  [K in keyof typeof reviewFields]: Infer<(typeof reviewFields)[K]>;
};
