import { civilDate } from '../../src/domain/civil-date.ts';
import type {
  CalendarContent,
  CalendarEvent,
  CalendarOffer,
} from '../../src/domain/calendar/model.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria.ts';
import { rulesetVersion } from '../../src/domain/policies/registry.ts';
import type { CalendarStatus, LifecycleAction } from '../../src/domain/calendar/lifecycle.ts';
import type { Id } from '../../convex/_generated/dataModel.js';
import type { MutationCtx } from '../../convex/_generated/server.js';
import { api } from '../../convex/_generated/api.js';
import { catalogue } from '../../convex/catalogue/model.ts';
import { clean } from '../../convex/lib/shared.ts';
import { applicableEvents } from '../../src/domain/calendar/base.ts';
import type { createNativeFixture } from './native-database.ts';
import { seedSubmittable } from './required-vacations.ts';

type Client = Pick<
  ReturnType<Awaited<ReturnType<typeof createNativeFixture>>['asClient']>,
  'query' | 'mutation' | 'run'
>;

const integrado: CalendarOffer = {
  id: 'integrado',
  kind: 'integrado',
  delivery: 'presencial',
  organization: 'anual',
};

/**
 * Content that passes every machine check for 2027, as in the release test, for the offers given
 * (by default one integrated offer). Each offer becomes annual, with four stages and the norm.
 */
export function readyContent(given: readonly CalendarOffer[] = [integrado]): CalendarContent {
  const offers = given.map((offer) => ({
    ...offer,
    organization: 'anual' as const,
    stages: { status: 'defined' as const, perTerm: 4 },
    scope: { status: 'covered' as const },
  }));
  const ids = offers.map((offer) => offer.id);
  const state = {
    schemaVersion: 7 as const,
    year: 2027,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [
      {
        id: 'year',
        name: 'Ano',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined' as const, offers: ids, term: 'annual' as const },
      },
    ],
    events: [] as CalendarEvent[],
    offers,
  };
  state.events = reviewCriteriaFor(2027).map((criterion, index) => ({
    id: 'criterion-' + index,
    name: criterion.title,
    start: civilDate('2027-02-01'),
    end: civilDate('2027-02-01'),
    effect: 'note',
    category: 'institucional',
    offers: ids,
  }));
  for (const requirement of activityPlan(state)) {
    // A retired activity asks for nothing: a ready calendar has no date for it.
    if (requirement.retired) continue;
    const event: CalendarEvent = {
      id: requirement.id.replace(/:/g, '-'),
      activity: requirement.activity,
      offers: requirement.offerId ? [requirement.offerId] : ids,
      name: requirement.name,
      start: civilDate('2027-02-01'),
      end: civilDate('2027-02-01'),
      effect: 'note',
    };
    // From the start of the year: 45 days for teachers, as the norm asks; they reach February.
    if (requirement.variant === 'vacation') {
      event.effect = 'exclude';
      event.category = 'ferias';
      event.start = civilDate('2027-01-01');
      if (requirement.exactDays) event.end = civilDate('2027-02-14');
      else event.end = civilDate('2027-01-31');
    }
    if (requirement.minHours) event.hours = requirement.minHours;
    if (requirement.month)
      event.start = event.end = civilDate(`2027-${String(requirement.month).padStart(2, '0')}-10`);
    // Stages follow one another; overlapping stages would be under “Vínculo a conferir”.
    const stage = /^(?:stage|results|council|pedagogical-meeting)-(\d):/.exec(requirement.id);
    if (stage) event.start = event.end = civilDate(`2027-0${Number(stage[1]) + 1}-01`);
    state.events.push(event);
  }
  // What the campus writes: until publication the calendar follows the rules in force.
  const { year: _year, ...content } = state;
  return content;
}

export async function calendarStatus(client: Client, id: Id<'calendars'>) {
  const record = await client.query(api.calendars.calendar, { id });
  return { status: record.status as CalendarStatus, statusRevision: record.statusRevision, record };
}

/**
 * Submitting needs content without pendencies: `act` completes it first, as `seedSubmittable`
 * does; `actAsIs` submits the calendar as it is, for what the checks themselves decide.
 */
export async function act(...args: Parameters<typeof actAsIs>) {
  const [client, id, action] = args;
  if (action === 'submit') await client.run((ctx) => seedSubmittable(ctx, id));
  return actAsIs(...args);
}

/** The transition over the calendar as it is, for what the vacations themselves decide. */
export async function actAsIs(
  client: Client,
  id: Id<'calendars'>,
  action: LifecycleAction,
  extra: {
    note?: string;
    sei?: string;
    replaces?: Id<'calendars'>[];
    version?: number;
    baseIdentity?: string;
    reassessed?: boolean;
    reviewRevision?: number;
  } = {},
  reader: Client = client,
) {
  const { status, statusRevision } = await calendarStatus(reader, id);
  return client.mutation(api.calendars.transitionCalendar, {
    id,
    from: status,
    statusRevision,
    action,
    ...extra,
  });
}

/**
 * Saves a review of the current submission with every criterion confirmed. Only the holder saves:
 * `saveReview` first assumes a parecer nobody holds, as the reviewer does on the page;
 * `saveReviewAsIs` saves as things are, for what the holder rule itself decides.
 */
export async function saveReview(...args: Parameters<typeof saveReviewAsIs>) {
  const [reviewer, id] = args;
  const { assignee, status } = await reviewer.query(api.reviews.review, { id });
  if (!assignee && (status === 'enviado' || status === 'em_revisao'))
    await reviewer.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  return saveReviewAsIs(...args);
}

/** The save over the parecer as it is, with or without a holder. */
export async function saveReviewAsIs(
  reviewer: Client,
  id: Id<'calendars'>,
  options: {
    status?: 'ATENDIDO' | 'NAO_ATENDIDO' | 'PENDENTE';
    acknowledgeStale?: boolean;
    /** Overrides the entry of a criterion, for a parecer with mixed assessments. */
    entry?: (id: string) =>
      | {
          status: 'PENDENTE' | 'ATENDIDO' | 'NAO_ATENDIDO' | 'NAO_APLICAVEL';
          notes?: string;
          reviewed?: boolean;
        }
      | undefined;
  } = {},
) {
  const support = await reviewer.query(api.reviews.review, { id });
  const status = options.status ?? 'ATENDIDO';
  return reviewer.mutation(api.reviews.saveReview, {
    id,
    body: {
      schemaVersion: 7 as const,
      rulesetVersion: support.rulesetVersion,
      baseIdentity: support.baseIdentity,
      revision: support.review?.revision ?? 0,
      calendarVersion: support.calendar.version,
      catalogueRevision: support.catalogueRevision,
      conclusion: support.initialConclusion,
      applicableNorm: 'Resolução sintética',
      submissionId: support.submission?.id,
      // The legacy confirmation of tabs opened before "Confirmo que reavaliei"; see `confirmReview`.
      ...(options.acknowledgeStale ? { acknowledgeStale: true } : {}),
      entries: reviewCriteriaFor(2027).map((criterion) => ({
        id: criterion.id,
        status,
        notes: '',
        reviewed: status !== 'PENDENTE',
        ...options.entry?.(criterion.id),
      })),
    },
  });
}

/** "Confirmo que reavaliei": stamps the saved parecer with what the reviewer is seeing now. */
export async function confirmReview(reviewer: Client, id: Id<'calendars'>) {
  const support = await reviewer.query(api.reviews.review, { id });
  return reviewer.mutation(api.reviews.confirmReviewReassessment, {
    id,
    revision: support.review!.revision,
    submissionId: support.submission!.id,
    calendarVersion: support.calendar.version,
    baseIdentity: support.baseIdentity,
  });
}

/** Seeds the courses a calendar needs to be submitted, without an identity audit entry. */
export async function seedCourses(
  fixture: Pick<Awaited<ReturnType<typeof createNativeFixture>>, 'client'>,
  id: Id<'calendars'>,
  courses = 'Curso sintético',
) {
  await fixture.client.run(async (ctx) => {
    if (!(await ctx.db.get(id))?.courses) await ctx.db.patch(id, { courses });
  });
}

/**
 * Submits and returns a calendar so it stays editable while its submission keeps the content as
 * evidence. Returns a reader for that preserved copy, shaped like a calendar state.
 */
export async function preserveSubmission(
  fixture: Pick<Awaited<ReturnType<typeof createNativeFixture>>, 'client' | 'asClient'>,
  id: Id<'calendars'>,
) {
  const admin = fixture.asClient('admin');
  await seedCourses(fixture, id);
  await act(admin, id, 'submit');
  await act(admin, id, 'return', { note: 'Evidência preservada.' });
  return async () => {
    const rows = await fixture.client.run((ctx) =>
      ctx.db
        .query('calendarSubmissions')
        .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
        .collect(),
    );
    const calendar = await fixture.client.run((ctx) => ctx.db.get(id));
    const submission = rows.at(-1)!;
    return {
      ...submission,
      state: { ...submission.state, year: calendar!.year, campus: submission.campusName },
    };
  };
}

/**
 * What a publication writes beside the content, for a test that sets a published status directly:
 * the base and the rules in force, frozen.
 */
export async function freezeBase(ctx: MutationCtx, id: Id<'calendars'>) {
  const calendar = (await ctx.db.get(id))!;
  const content = (await ctx.db
    .query('calendarContents')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
    .unique())!;
  const base = await catalogue(ctx, calendar.year);
  const state = { ...content.state, year: calendar.year };
  await ctx.db.patch(content._id, {
    publication: {
      events: clean(applicableEvents(base, state as never)) as never,
      catalogueRevision: base.revision,
      rulesetVersion: rulesetVersion(state),
    },
  });
}
