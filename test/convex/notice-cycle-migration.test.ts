import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { contentHash } from '../../convex/calendars/lifecycle';
import { withoutNoticeCycles } from '../../convex/migrations';
import { readActivityDates } from '../../src/domain/calendar/civil-dates.ts';
import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { cycleLink, onceLink } from '../helpers/activity-links.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { preserveSubmission } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

type Fixture = Awaited<ReturnType<typeof createNativeFixture>>;
type StoredEvent = Doc<'calendarContents'>['state']['events'][number];

/** A notice as stored before v16, linked to a cycle. */
const byCycle: StoredEvent = {
  id: 'transfer-notice',
  name: 'Edital de transferência',
  start: '2026-12-10',
  end: '2026-12-10',
  effect: 'note',
  category: 'prazo',
  offers: ['integrado'],
  activity: { activityId: 'admission-notice', term: 'annual' },
};
const once: StoredEvent = { ...byCycle, activity: { activityId: 'admission-notice' } };
/** Another cycle activity keeps its cycle. */
const recognition: StoredEvent = {
  ...byCycle,
  id: 'recognition',
  name: 'Aproveitamento de estudos',
  start: '2027-03-10',
  end: '2027-03-10',
  activity: cycleLink('recognition', 'annual'),
};

/** A returned calendar whose content and submission both link the notice by cycle. */
async function returnedWithCycleNotice() {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const created = calendarRecordDates(
    await campus.mutation(api.calendars.createCalendar, {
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
    const state = { ...content.state, events: [...content.state.events, byCycle, recognition] };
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

test('until migrated, a notice linked by cycle reads as the activity once per calendar', () => {
  expect(readActivityDates(byCycle).activity).toEqual(onceLink('admission-notice'));
});

test('every stored notice loses its cycle, and nothing else changes', async () => {
  const { fixture, read } = await returnedWithCycleNotice();
  const before = await read();
  expect(await migrate(fixture)).toMatchObject([
    { name: 'migrations:dropNoticeCyclesFromContents', state: 'success', error: null },
    { name: 'migrations:dropNoticeCyclesFromSubmissions', state: 'success', error: null },
  ]);
  const after = await read();
  const events = [...before.content.state.events.slice(0, -2), once, recognition];
  expect(after.content).toEqual({
    ...before.content,
    state: { ...before.content.state, events },
  });
  expect(after.calendar).toEqual(before.calendar);
  // The submission keeps its fingerprint coherent and still matches the content it came from.
  expect(after.submission).toEqual({
    ...before.submission,
    state: { ...before.submission.state, events },
    contentHash: contentHash(after.submission),
  });
  expect(contentHash(after.content)).toBe(after.submission.contentHash);
});

test('a submission whose fingerprint does not match its content stops the migration untouched', async () => {
  const { fixture, read } = await returnedWithCycleNotice();
  const { submission } = await read();
  await fixture.client.run((ctx) =>
    ctx.db.patch('calendarSubmissions', submission._id, { contentHash: 'divergent' }),
  );
  const before = await read();
  expect(await migrate(fixture)).toMatchObject([
    { name: 'migrations:dropNoticeCyclesFromContents', state: 'success' },
    {
      name: 'migrations:dropNoticeCyclesFromSubmissions',
      state: 'failed',
      error: expect.stringContaining('hash divergente'),
    },
  ]);
  expect((await read()).submission).toEqual(before.submission);
});

test('a state without a notice linked by cycle needs no write', () => {
  const state = (events: StoredEvent[]) => ({
    schemaVersion: 7 as const,
    offers: [],
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [],
    events,
  });
  expect(withoutNoticeCycles(state([once, recognition]))).toBeUndefined();
  expect(withoutNoticeCycles(state([byCycle, recognition]))).toEqual(state([once, recognition]));
});
