import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { contentHash } from '../../convex/calendars/lifecycle';
import { withoutRuleInNames } from '../../convex/migrations';
import { calendarRecordDates, calendarSaveDates } from '../../web/shared/convex/calendar-dates.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { preserveSubmission } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

type Fixture = Awaited<ReturnType<typeof createNativeFixture>>;
type StoredEvent = Doc<'calendarContents'>['state']['events'][number];

/** A date created before v18, with the name the activity then carried. */
const showcase: StoredEvent = {
  id: 'showcase',
  name: 'Mostra de Cursos do campus — até 30/09/2027',
  start: '2027-09-01',
  end: '2027-09-03',
  effect: 'note',
  category: 'evento',
  offers: ['integrado'],
  activity: { activityId: 'course-showcase' },
};
const renamed: StoredEvent = { ...showcase, name: 'Mostra de Cursos do campus' };
/** A name the campus wrote keeps its words, even with the month in them. */
const written: StoredEvent = {
  ...showcase,
  id: 'cultural',
  name: 'Semana Cultural Interescolar — outubro, aberta a estudantes, famílias e comunidade',
  start: '2027-10-04',
  end: '2027-10-08',
  activity: { activityId: 'cultural-week' },
};
/** The old name of an activity on a date linked to another one is not that activity's default. */
const elsewhere: StoredEvent = {
  ...showcase,
  id: 'elsewhere',
  start: '2027-09-10',
  end: '2027-09-10',
  activity: { activityId: 'campus-events' },
};

/** A returned calendar whose content and submission both hold the old names. */
async function returnedWithOldNames() {
  const fixture = await createNativeFixture();
  const created = calendarRecordDates(
    await fixture.asClient('campus-a').mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label: 'Cursos integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    }),
  );
  const id = created.id as Id<'calendars'>;
  await preserveSubmission(fixture, id);
  await fixture.client.run(async (ctx) => {
    const content = (await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique())!;
    const state = {
      ...content.state,
      events: [...content.state.events, showcase, written, elsewhere],
    };
    await ctx.db.patch('calendarContents', content._id, { state });
    const submission = (await ctx.db
      .query('calendarSubmissions')
      .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
      .unique())!;
    await ctx.db.patch('calendarSubmissions', submission._id, {
      state,
      contentHash: contentHash({ ...submission, state }),
    });
  });
  const read = () =>
    fixture.client.run(async (ctx) => ({
      calendar: (await ctx.db.get('calendars', id))!,
      content: (await ctx.db
        .query('calendarContents')
        .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
        .unique())!,
      submission: (await ctx.db
        .query('calendarSubmissions')
        .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
        .unique())!,
    }));
  return { fixture, read };
}

async function migrate(fixture: Fixture) {
  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  return fixture.client.query(internal.migrations.status, {});
}

test('the dates still named after the old activity name take the new one; nothing else changes', async () => {
  const { fixture, read } = await returnedWithOldNames();
  const before = await read();
  expect(await migrate(fixture)).toMatchObject([
    { name: 'migrations:renameDatesInContents', state: 'success', error: null },
    { name: 'migrations:renameDatesInSubmissions', state: 'success', error: null },
  ]);
  const after = await read();
  const events = [...before.content.state.events.slice(0, -3), renamed, written, elsewhere];
  expect(after.content).toEqual({ ...before.content, state: { ...before.content.state, events } });
  expect(after.calendar).toEqual(before.calendar);
  // The submission keeps its fingerprint coherent and still matches the content it came from.
  expect(after.submission).toEqual({
    ...before.submission,
    state: { ...before.submission.state, events },
    contentHash: contentHash(after.submission),
  });
  expect(contentHash(after.content)).toBe(after.submission.contentHash);
});

test('a submission whose fingerprint does not match its state stops the migration untouched', async () => {
  const { fixture, read } = await returnedWithOldNames();
  const { submission } = await read();
  await fixture.client.run((ctx) =>
    ctx.db.patch('calendarSubmissions', submission._id, { contentHash: 'divergent' }),
  );
  const before = await read();
  expect(await migrate(fixture)).toMatchObject([
    { name: 'migrations:renameDatesInContents', state: 'success' },
    {
      name: 'migrations:renameDatesInSubmissions',
      state: 'failed',
      error: expect.stringContaining('hash divergente'),
    },
  ]);
  expect((await read()).submission).toEqual(before.submission);
});

test('an editor opened before the migration saves the old name as the new one', async () => {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const opened = calendarRecordDates(
    await campus.mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label: 'Cursos integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    }),
  );
  // The page still holds the old default; written, and another activity's, names stay.
  const saved = await campus
    .mutation(api.calendars.saveCalendar, {
      id: opened.id as Id<'calendars'>,
      body: {
        version: opened.version,
        catalogueRevision: opened.currentCatalogueRevision,
        state: { ...opened.state, events: [...opened.state.events, showcase, written, elsewhere] },
      },
    })
    .then(calendarSaveDates);
  expect(saved.state.events.slice(-3).map((event) => event.name)).toEqual([
    renamed.name,
    written.name,
    elsewhere.name,
  ]);
});

test('a state without an old name needs no write', () => {
  const state = (events: StoredEvent[]) => ({
    schemaVersion: 7 as const,
    offers: [],
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [],
    events,
  });
  expect(withoutRuleInNames(state([renamed, written, elsewhere]))).toBeUndefined();
  expect(withoutRuleInNames(state([showcase, written]))).toEqual(state([renamed, written]));
});
