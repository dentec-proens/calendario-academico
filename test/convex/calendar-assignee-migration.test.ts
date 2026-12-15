import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, readyContent, saveReview } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

test('backfillCalendarAssignee fills returned and concluded calendars, skips open/draft/deleted and inactive returned reviewers', async () => {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const admin = fixture.asClient('admin');
  const inactiveReviewerId = await fixture.client.run((ctx) =>
    ctx.db.insert('users', {
      name: 'Parecerista Inativo',
      email: 'inativo@ifpr.edu.br',
      role: 'PARECERISTA',
      active: false,
      loginMethod: 'local',
    }),
  );

  let count = 0;
  async function createCalendar() {
    const created = await campus.mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label: `Backfill ${++count}`,
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    });
    const id = created.id as Id<'calendars'>;
    await fixture.client.run(async (ctx) => {
      await ctx.db.patch(id, { courses: 'Curso sintético' });
      const content = await ctx.db
        .query('calendarContents')
        .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
        .unique();
      await ctx.db.patch(content!._id, { state: readyContent() as never });
    });
    return id;
  }

  // (a) Returned without assignee + active reviewer -> backfilled
  const returnedActive = await createCalendar();
  await act(campus, returnedActive, 'submit');
  await saveReview(admin, returnedActive);
  await act(admin, returnedActive, 'return', { note: 'Ajustar.' });
  await fixture.client.run((ctx) => ctx.db.patch(returnedActive, { assignee: undefined }));

  // (b) Returned with existing assignee -> untouched (idempotent)
  const alreadyAssigned = await createCalendar();
  await act(campus, alreadyAssigned, 'submit');
  await saveReview(admin, alreadyAssigned);
  await act(admin, alreadyAssigned, 'return', { note: 'Ajustar.' });
  const originalAssignee = await fixture.client.run(
    async (ctx) => (await ctx.db.get(alreadyAssigned))!.assignee,
  );

  // (c) Open em_revisao explicitly released -> skipped
  const releasedInReview = await createCalendar();
  await act(campus, releasedInReview, 'submit');
  await saveReview(admin, releasedInReview);
  await admin.mutation(api.reviews.releaseReview, { id: releasedInReview });

  // (d) Returned without assignee + inactive reviewer -> skipped
  const returnedInactive = await createCalendar();
  await act(campus, returnedInactive, 'submit');
  await saveReview(admin, returnedInactive);
  await act(admin, returnedInactive, 'return', { note: 'Ajustar.' });
  await fixture.client.run(async (ctx) => {
    await ctx.db.patch(returnedInactive, { assignee: undefined });
    const rev = await ctx.db
      .query('reviews')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', returnedInactive))
      .unique();
    await ctx.db.patch(rev!._id, {
      reviewer: { id: inactiveReviewerId, name: 'Parecerista Inativo' },
    });
  });

  // (e) Draft and returned-without-review -> skipped
  const draft = await createCalendar();
  const returnedNoReview = await createCalendar();
  await act(campus, returnedNoReview, 'submit');
  await act(admin, returnedNoReview, 'return', { note: 'Sem parecer.' });
  await fixture.client.run((ctx) => ctx.db.patch(returnedNoReview, { assignee: undefined }));

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);

  const states = await fixture.client.query(internal.migrations.status, {});
  expect(states).toContainEqual(
    expect.objectContaining({
      name: 'migrations:backfillCalendarAssignee',
      state: 'success',
      error: null,
    }),
  );

  const assigneeOf = (id: Id<'calendars'>) =>
    fixture.client.run(async (ctx) => (await ctx.db.get(id))?.assignee ?? null);

  expect((await assigneeOf(returnedActive))?.id).toBe(fixture.ids.users.admin);
  expect(await assigneeOf(alreadyAssigned)).toEqual(originalAssignee);
  expect(await assigneeOf(releasedInReview)).toBeNull();
  expect(await assigneeOf(returnedInactive)).toBeNull();
  expect(await assigneeOf(draft)).toBeNull();
  expect(await assigneeOf(returnedNoReview)).toBeNull();
});
