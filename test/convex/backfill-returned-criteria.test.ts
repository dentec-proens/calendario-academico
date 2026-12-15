import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, confirmReview, readyContent, saveReview } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

test('backfillReturnedCriteria populates status and observations from current and archived reviews, and is idempotent', async () => {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const admin = fixture.asClient('admin');
  const created = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: fixture.ids.campuses.a!,
      year: 2027,
      label: 'Backfill de devoluções',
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

  // Round 1: returned with 1 unmet + 1 pending note + 1 met note, then superseded by round 2
  // so round 1's review lives in `reviewVersions`.
  await act(campus, id, 'submit');
  await saveReview(admin, id, {
    entry: (criterion) =>
      criterion === 'VI'
        ? { status: 'NAO_ATENDIDO', notes: 'Falta o prazo.', reviewed: true }
        : criterion === 'annual'
          ? { status: 'PENDENTE', notes: 'Confirmar atividades nos sábados.', reviewed: false }
          : criterion === 'minutes'
            ? { status: 'ATENDIDO', notes: 'Ata aprovada com ressalvas.', reviewed: true }
            : undefined,
  });
  await act(admin, id, 'return', { note: 'Envio 1.' });

  // Round 2: confirm reassessment so the review binds to round 2, then return from current `reviews` row.
  await act(campus, id, 'submit');
  await confirmReview(admin, id);
  await saveReview(admin, id, {
    entry: (criterion) =>
      criterion === 'VI'
        ? { status: 'NAO_APLICAVEL', notes: 'Não se aplica à oferta.', reviewed: true }
        : undefined,
  });
  await act(admin, id, 'return', { note: 'Envio 2.' });

  // Simulate pre-migration stored decisions: only `NAO_ATENDIDO` without `status`.
  await fixture.client.run(async (ctx) => {
    const subs = await ctx.db
      .query('calendarSubmissions')
      .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
      .collect();
    await ctx.db.patch(subs[0]._id, {
      decisions: [
        {
          ...subs[0].decisions[0],
          returnedCriteria: [
            { criterionId: 'VI', title: 'Aproveitamento e certificação', note: 'Falta o prazo.' },
          ],
        },
      ],
    });
    const { returnedCriteria: _dropped, ...round2Decision } = subs[1].decisions[0];
    await ctx.db.patch(subs[1]._id, { decisions: [round2Decision] });
  });

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await fixture.client.query(internal.migrations.status, {})).toMatchObject([
    { name: 'migrations:clearReviewProcess', state: 'success', error: null },
    { name: 'migrations:clearReviewVersionProcess', state: 'success', error: null },
    { name: 'migrations:backfillReturnedCriteria', state: 'success', error: null },
  ]);

  const readSubs = () =>
    fixture.client.run((ctx) =>
      ctx.db
        .query('calendarSubmissions')
        .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
        .collect(),
    );
  const afterFirst = await readSubs();
  expect(afterFirst[0].decisions[0].returnedCriteria).toEqual([
    {
      criterionId: 'annual',
      title: 'Dias letivos anuais',
      status: 'PENDENTE',
      note: 'Confirmar atividades nos sábados.',
    },
    {
      criterionId: 'minutes',
      title: 'Atas do CGPC e do Codic',
      status: 'ATENDIDO',
      note: 'Ata aprovada com ressalvas.',
    },
    {
      criterionId: 'VI',
      title: 'Aproveitamento e certificação',
      status: 'NAO_ATENDIDO',
      note: 'Falta o prazo.',
    },
  ]);
  expect(afterFirst[1].decisions[0].returnedCriteria).toEqual([
    {
      criterionId: 'VI',
      title: 'Aproveitamento e certificação',
      status: 'NAO_APLICAVEL',
      note: 'Não se aplica à oferta.',
    },
  ]);

  // Running again with reset is idempotent and changes nothing.
  await fixture.client.mutation(internal.migrations.run, {
    fn: 'migrations:backfillReturnedCriteria',
    reset: true,
  });
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await readSubs()).toEqual(afterFirst);
});
