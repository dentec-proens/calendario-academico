import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel';
import { withoutReviewProcess } from '../../convex/migrations';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, saveReview } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

const sei = '23411.000001/2027-11';

test('a parecer without the process needs no write', () => {
  expect(withoutReviewProcess({})).toBeUndefined();
  expect(withoutReviewProcess({ processNumber: '' })).toEqual({ processNumber: undefined });
  expect(withoutReviewProcess({ processNumber: sei })).toEqual({ processNumber: undefined });
});

test('the process leaves the parecer and its revisions; the calendar keeps it and nothing else changes', async () => {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const admin = fixture.asClient('admin');
  const created = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: fixture.ids.campuses.a!,
      year: 2027,
      label: 'Cursos integrados',
      offers: [{ kind: 'integrado', organization: 'anual' }],
      seiProcess: sei,
    },
  });
  const id = created.id as Id<'calendars'>;
  await fixture.client.run((ctx) => ctx.db.patch(id, { courses: 'Curso sintético' }));
  await act(campus, id, 'submit');
  await saveReview(admin, id);
  await saveReview(admin, id);
  // As saved before the process moved to the calendar.
  await fixture.client.run(async (ctx) => {
    for (const row of await ctx.db.query('reviews').collect())
      await ctx.db.patch(row._id, { processNumber: sei });
    for (const row of await ctx.db.query('reviewVersions').collect())
      await ctx.db.patch(row._id, { processNumber: '' });
  });
  const read = () =>
    fixture.client.run(async (ctx) => ({
      calendar: await ctx.db.get(id),
      reviews: await ctx.db.query('reviews').collect(),
      versions: await ctx.db.query('reviewVersions').collect(),
    }));
  const before = await read();
  expect(before.versions.length).toBeGreaterThan(0);

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await fixture.client.query(internal.migrations.status, {})).slice(0, 2)).toMatchObject([
    { name: 'migrations:clearReviewProcess', state: 'success', error: null },
    { name: 'migrations:clearReviewVersionProcess', state: 'success', error: null },
  ]);
  const after = await read();
  const without = <T extends { processNumber?: string }>({
    processNumber: _processNumber,
    ...rest
  }: T) => rest;
  expect(after.calendar).toEqual(before.calendar);
  expect(after.reviews).toEqual(before.reviews.map(without));
  expect(after.versions).toEqual(before.versions.map(without));
});
