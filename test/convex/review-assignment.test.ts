import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { expect, test } from 'vitest';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, readyContent, saveReview, saveReviewAsIs } from '../helpers/lifecycle.ts';

const paginationOpts = { numItems: 10, cursor: null };

async function fixture() {
  const f = await createNativeFixture();
  const member = (name: string, email: string) =>
    f.client.run(async (ctx) => {
      const userId = await ctx.db.insert('users', {
        name,
        email,
        role: 'PARECERISTA',
        active: true,
        loginMethod: 'local',
      });
      const sessionId = await ctx.db.insert('authSessions', {
        userId,
        expirationTime: Date.now() + 3_600_000,
      });
      return { userId, identity: { subject: `${userId}|${sessionId}` } };
    });
  const ana = await member('Ana', 'ana@ifpr.edu.br');
  const bruno = await member('Bruno', 'bruno@ifpr.edu.br');
  const campus = f.asClient('campus-a');
  // Calendars of the same campus and year need distinct labels.
  let created = 0;
  const drafted = async () => {
    const { id } = await campus
      .mutation(api.calendars.createCalendar, {
        body: {
          campusId: f.ids.campuses.a,
          year: 2027,
          label: `Proposta ${++created}`,
          offers: [{ kind: 'integrado', organization: 'anual' }],
        },
      })
      .then(calendarRecordDates);
    await f.client.run(async (ctx) => {
      await ctx.db.patch(id, { courses: 'Curso sintético' });
      const content = await ctx.db
        .query('calendarContents')
        .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
        .unique();
      await ctx.db.patch(content!._id, { state: readyContent() as never });
    });
    return id;
  };
  const submitted = async () => {
    const id = await drafted();
    await act(campus, id, 'submit');
    return id;
  };
  return {
    ...f,
    campus,
    ana: f.client.withIdentity(ana.identity),
    anaId: ana.userId,
    bruno: f.client.withIdentity(bruno.identity),
    brunoId: bruno.userId,
    drafted,
    submitted,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
const holder = async (client: Fixture['ana'], id: Id<'calendars'>) =>
  (await client.query(api.reviews.review, { id })).assignee?.name ?? null;
const audit = (f: Fixture, id: Id<'calendars'>) =>
  f.client.run(async (ctx) =>
    (await ctx.db.query('audit').collect())
      .filter((row) => row.calendarId === id && row.action.endsWith('_REVIEW'))
      .map((row) => [row.action, row.details ?? null]),
  );

test('opening a parecer takes nothing; assuming it leaves the status for the first save', async () => {
  const f = await fixture();
  const id = await f.submitted();
  expect(await holder(f.ana, id)).toBeNull();
  await f.ana.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  const review = await f.ana.query(api.reviews.review, { id });
  expect(review.assignee?.name).toBe('Ana');
  // Assuming is not starting the review: the campus may still withdraw the submission.
  expect(review.status).toBe('enviado');
  await act(f.campus, id, 'withdraw');
});

test('only the holder saves: a parecer nobody holds is assumed first', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await expect(saveReviewAsIs(f.ana, id)).rejects.toThrow(/sem responsável/);
  await f.ana.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  await saveReviewAsIs(f.ana, id);
  await expect(saveReviewAsIs(f.bruno, id)).rejects.toThrow(/Ana assumiu este parecer/);
  // Released, it is nobody's again, whoever saved it before included.
  await f.ana.mutation(api.reviews.releaseReview, { id });
  await expect(saveReviewAsIs(f.ana, id)).rejects.toThrow(/sem responsável/);
  await f.bruno.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  await saveReviewAsIs(f.bruno, id);
  expect(await holder(f.ana, id)).toBe('Bruno');
});

test('a parecer is taken only from the holder the person saw, and the change is recorded', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await f.ana.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  await expect(
    f.bruno.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null }),
  ).rejects.toThrow(/Ana assumiu este parecer/);
  await f.bruno.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: f.anaId });
  expect(await holder(f.ana, id)).toBe('Bruno');
  await expect(saveReview(f.ana, id)).rejects.toThrow(/Bruno assumiu este parecer/);
  expect(await audit(f, id)).toEqual([
    ['ASSUME_REVIEW', null],
    ['ASSUME_REVIEW', 'Ana'],
  ]);
  await f.bruno.mutation(api.reviews.releaseReview, { id });
  await expect(
    f.ana.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: f.brunoId }),
  ).rejects.toThrow(/foi liberado/);
});

test('only the holder releases a parecer', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await f.ana.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null });
  await expect(f.bruno.mutation(api.reviews.releaseReview, { id })).rejects.toThrow(
    /Só essa pessoa/,
  );
  await f.ana.mutation(api.reviews.releaseReview, { id });
  expect(await holder(f.ana, id)).toBeNull();
  expect(await audit(f, id)).toContainEqual(['RELEASE_REVIEW', null]);
});

test('the campus neither assumes nor releases a parecer', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await expect(
    f.campus.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: null }),
  ).rejects.toThrow(/pareceristas/);
  await expect(f.campus.mutation(api.reviews.releaseReview, { id })).rejects.toThrow(
    /pareceristas/,
  );
});

test('the holder stays visible during a return and lasts through resubmission', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await saveReview(f.ana, id);
  await act(f.ana, id, 'return', { note: 'Ajustar datas.' });
  expect(await holder(f.ana, id)).toBe('Ana');
  await expect(
    f.bruno.mutation(api.reviews.assumeReview, { id, expectedAssigneeId: f.anaId }),
  ).rejects.toThrow(/enviado ou em revisão/);
  await act(f.campus, id, 'submit');
  expect(await holder(f.bruno, id)).toBe('Ana');
});

test('returning without a holder assigns the returning actor, respecting prior releases', async () => {
  const f = await fixture();
  const released = await f.submitted();
  await saveReview(f.ana, released);
  await f.ana.mutation(api.reviews.releaseReview, { id: released });
  await act(f.bruno, released, 'return', { note: 'Ajustar datas.' });
  expect(await holder(f.bruno, released)).toBe('Bruno');

  const withoutReview = await f.submitted();
  await act(f.bruno, withoutReview, 'return', { note: 'Faltam informações.' });
  expect(await holder(f.ana, withoutReview)).toBe('Bruno');
});

test('resubmitting a returned calendar assigns back to an active reviewer and clears an inactive holder', async () => {
  const f = await fixture();
  const activeCase = await f.submitted();
  await saveReview(f.ana, activeCase);
  await act(f.ana, activeCase, 'return', { note: 'Ajustar.' });
  // Simulate an older calendar returned before assignee tracking existed.
  await f.client.run((ctx) => ctx.db.patch(activeCase, { assignee: undefined }));
  await act(f.campus, activeCase, 'submit');
  expect(await holder(f.bruno, activeCase)).toBe('Ana');

  // If the holder (or previous reviewer) is no longer active, resubmission clears it to redistribute.
  const inactiveHolder = await f.submitted();
  await saveReview(f.ana, inactiveHolder);
  await act(f.ana, inactiveHolder, 'return', { note: 'Ajustar.' });
  await f.client.run((ctx) => ctx.db.patch(f.anaId, { active: false }));
  await act(f.campus, inactiveHolder, 'submit');
  expect(await holder(f.bruno, inactiveHolder)).toBeNull();
});

test('a late release after a return keeps the holder for the resubmission', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await saveReview(f.ana, id);
  await act(f.bruno, id, 'return', { note: 'Ajustar datas.' });
  await expect(f.ana.mutation(api.reviews.releaseReview, { id })).rejects.toThrow(
    /enviado ou em revisão/,
  );
  await act(f.campus, id, 'submit');
  expect(await holder(f.bruno, id)).toBe('Ana');
});

test('concluding does not depend on being the holder', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await saveReview(f.ana, id);
  await act(f.bruno, id, 'conclude');
  await act(f.bruno, id, 'reopen');
  expect((await f.bruno.query(api.reviews.review, { id })).status).toBe('em_revisao');
});

test('the holder filter continues across pages', async () => {
  const f = await fixture();
  const [first, second] = [await f.drafted(), await f.drafted()];
  await f.client.run(async (ctx) => {
    for (const id of [first, second]) await ctx.db.patch(id, { status: 'enviado' });
  });
  const page = await f.ana.query(api.reviews.reviewQueue, {
    holder: 'none',
    paginationOpts: { numItems: 1, cursor: null },
  });
  expect(page.page.map((item) => item.id)).toEqual([first]);
  const next = await f.ana.query(api.reviews.reviewQueue, {
    holder: 'none',
    paginationOpts: { numItems: 1, cursor: page.continueCursor },
  });
  expect(next.page.map((item) => item.id)).toEqual([second]);
});

test('the queue filters by holder, alone and within a campus', async () => {
  const f = await fixture();
  const [mine, theirs, free] = [await f.drafted(), await f.drafted(), await f.drafted()];
  // Set directly: this test is only about listing them.
  await f.client.run(async (ctx) => {
    for (const id of [mine, theirs, free]) await ctx.db.patch(id, { status: 'enviado' });
  });
  await f.ana.mutation(api.reviews.assumeReview, { id: mine, expectedAssigneeId: null });
  await f.bruno.mutation(api.reviews.assumeReview, { id: theirs, expectedAssigneeId: null });
  const ids = async (
    holderFilter?: 'mine' | 'none' | Id<'users'>,
    campusId?: Id<'campuses'>,
    status: 'enviado' | 'devolvido' = 'enviado',
  ) =>
    (
      await f.ana.query(api.reviews.reviewQueue, {
        paginationOpts,
        status,
        ...(holderFilter ? { holder: holderFilter } : {}),
        ...(campusId ? { campusId } : {}),
      })
    ).page.map((item) => item.id);
  expect(await ids()).toEqual([mine, theirs, free]);
  expect(await ids('mine')).toEqual([mine]);
  expect(await ids('none')).toEqual([free]);
  expect(await ids(f.brunoId)).toEqual([theirs]);
  expect(await ids('mine', f.ids.campuses.a)).toEqual([mine]);
  expect(await ids('none', f.ids.campuses.b)).toEqual([]);
  const { page } = await f.ana.query(api.reviews.reviewQueue, { paginationOpts });
  expect(page.map((item) => item.assignee?.name ?? null)).toEqual(['Ana', 'Bruno', null]);
  // Returning a calendar keeps its reviewer so filtering works in "Aguardando retorno do campus".
  await f.client.run(async (ctx) => {
    await ctx.db.patch(theirs, { status: 'devolvido', statusAt: 1000 });
  });
  expect(await ids(f.brunoId, undefined, 'devolvido')).toEqual([theirs]);
  expect(await ids('mine', undefined, 'devolvido')).toEqual([]);
});

test('the stage counts follow the same filters across all review statuses', async () => {
  const f = await fixture();
  const [mine, returned, free] = [await f.drafted(), await f.drafted(), await f.drafted()];
  await f.client.run(async (ctx) => {
    await ctx.db.patch(mine, { status: 'em_revisao' });
    await ctx.db.patch(returned, {
      status: 'devolvido',
      assignee: { id: f.brunoId, name: 'Bruno', at: Date.now() },
    });
    await ctx.db.patch(free, { status: 'enviado' });
  });
  await f.ana.mutation(api.reviews.assumeReview, { id: mine, expectedAssigneeId: null });
  const empty = { count: 0, more: false };
  const one = { count: 1, more: false };
  expect(await f.ana.query(api.reviews.reviewQueueCounts, {})).toEqual({
    enviado: one,
    em_revisao: one,
    devolvido: one,
    revisado: empty,
    vigente: empty,
    arquivado: empty,
  });
  expect(await f.ana.query(api.reviews.reviewQueueCounts, { holder: 'mine' })).toEqual({
    enviado: empty,
    em_revisao: one,
    devolvido: empty,
    revisado: empty,
    vigente: empty,
    arquivado: empty,
  });
  expect(await f.ana.query(api.reviews.reviewQueueCounts, { holder: f.brunoId })).toEqual({
    enviado: empty,
    em_revisao: empty,
    devolvido: one,
    revisado: empty,
    vigente: empty,
    arquivado: empty,
  });
});

test('the tab counts stop at their cap and refuse the campus profile', async () => {
  const f = await fixture();
  const id = await f.drafted();
  const row = await f.client.run((ctx) => ctx.db.get(id));
  await f.client.run(async (ctx) => {
    const { _id, _creationTime, ...fields } = row!;
    for (let index = 0; index < 100; index++)
      await ctx.db.insert('calendars', { ...fields, status: 'enviado' });
  });
  expect((await f.ana.query(api.reviews.reviewQueueCounts, {})).enviado).toEqual({
    count: 99,
    more: true,
  });
  await expect(f.campus.query(api.reviews.reviewQueueCounts, {})).rejects.toThrow();
});

test('reviewers lists active reviewers and admins sorted by name, supports inactive selectedId, and refuses campus accounts', async () => {
  const f = await fixture();
  const inactiveId = await f.client.run((ctx) =>
    ctx.db.insert('users', {
      name: 'Zilda Inativa',
      email: 'zilda@ifpr.edu.br',
      role: 'PARECERISTA',
      active: false,
      loginMethod: 'local',
    }),
  );
  const removedId = await f.client.run((ctx) =>
    ctx.db.insert('users', {
      name: 'Carlos Removido',
      email: 'carlos@ifpr.edu.br',
      role: 'PARECERISTA',
      active: true,
      removedAt: Date.now(),
      loginMethod: 'local',
    }),
  );
  const list = await f.ana.query(api.reviews.reviewers, {});
  const names = list.map((person) => person.name);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  expect(names).toContain('Ana');
  expect(names).toContain('Bruno');
  expect(list.map((person) => person.id)).not.toContain(f.ids.users.campusA);
  expect(list.map((person) => person.id)).not.toContain(inactiveId);
  expect(list.map((person) => person.id)).not.toContain(removedId);
  const withSelected = await f.ana.query(api.reviews.reviewers, { selectedId: inactiveId });
  expect(withSelected).toContainEqual({ id: inactiveId, name: 'Zilda Inativa (inativo)' });
  await expect(f.campus.query(api.reviews.reviewers, {})).rejects.toThrow();
});

test('invalid holder string returns an empty queue and zero counts without throwing', async () => {
  const f = await fixture();
  const id = await f.drafted();
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'enviado' }));
  const queue = await f.ana.query(api.reviews.reviewQueue, {
    holder: 'not-a-valid-user-id',
    paginationOpts,
  });
  expect(queue).toEqual({ page: [], isDone: true, continueCursor: '' });
  const counts = await f.ana.query(api.reviews.reviewQueueCounts, {
    holder: 'not-a-valid-user-id',
  });
  const zero = { count: 0, more: false };
  expect(counts).toEqual({
    enviado: zero,
    em_revisao: zero,
    devolvido: zero,
    revisado: zero,
    vigente: zero,
    arquivado: zero,
  });
});

test('returned calendars are ordered oldest waiting first and paginated search finds matches on later pages', async () => {
  const f = await fixture();
  const [older, newer] = [await f.drafted(), await f.drafted()];
  await f.client.run(async (ctx) => {
    await ctx.db.patch(older, {
      status: 'devolvido',
      statusAt: 1000,
    });
    await ctx.db.patch(newer, {
      campusId: f.ids.campuses.b,
      status: 'devolvido',
      statusAt: 2000,
    });
    await ctx.db.insert('campusYears', {
      campusId: f.ids.campuses.a,
      year: 2027,
      seiProcess: '23411.015619/2026-20',
      manualFlow: false,
    });
    await ctx.db.insert('campusYears', {
      campusId: f.ids.campuses.b,
      year: 2027,
      seiProcess: '23411.099999/2026-01',
      manualFlow: false,
    });
  });
  const ordered = await f.ana.query(api.reviews.reviewQueue, {
    status: 'devolvido',
    paginationOpts,
  });
  expect(ordered.page.map((item) => item.id)).toEqual([older, newer]);
  expect(ordered.page[0].statusAt).toBe(new Date(1000).toISOString());
  const firstPage = await f.ana.query(api.reviews.reviewQueue, {
    status: 'devolvido',
    search: '099999',
    paginationOpts: { numItems: 1, cursor: null },
  });
  expect(firstPage.page).toEqual([]);
  expect(firstPage.isDone).toBe(false);
  const secondPage = await f.ana.query(api.reviews.reviewQueue, {
    status: 'devolvido',
    search: '099999',
    paginationOpts: { numItems: 1, cursor: firstPage.continueCursor },
  });
  expect(secondPage.page.map((item) => item.id)).toEqual([newer]);
});

test('rules adopted after the parecer reopen only the criteria they changed', async () => {
  const f = await fixture();
  const id = await f.submitted();
  await saveReview(f.ana, id);
  const stamp = (rulesetVersion: string | undefined, drop?: string) =>
    f.client.run(async (ctx) => {
      const row = await ctx.db
        .query('reviews')
        .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
        .unique();
      await ctx.db.patch(row!._id, {
        rulesetVersion,
        ...(drop ? { entries: row!.entries.filter((entry) => entry.id !== drop) } : {}),
      });
    });
  const opened = async (status: 'em_revisao' | 'revisado' = 'em_revisao') => {
    const support = await f.ana.query(api.reviews.review, { id });
    const { page } = await f.ana.query(api.reviews.reviewQueue, { status, paginationOpts });
    const { reviewed, total, reopened } = page.find((item) => item.id === id)!.review!;
    return { criteria: support.reopenedCriteria, reviewed, total, reopened };
  };
  const current = await opened();
  expect(current).toMatchObject({ criteria: null, reopened: null });
  expect(current.reviewed).toBe(current.total);

  // v20 adds Saturdays as a criterion of its own (absent from v19 entries) and v21 orders
  // diary closure after final results (XI).
  await stamp('consup-292-2027-v19', 'saturdays');
  expect(await opened()).toEqual({
    criteria: ['saturdays', 'XI'],
    reviewed: current.total - 2,
    total: current.total,
    reopened: 2,
  });

  // Once the parecer can no longer change, the list counts what was saved, as its page shows it.
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'revisado' }));
  expect(await opened('revisado')).toMatchObject({
    reviewed: current.total - 1,
    total: current.total,
    reopened: null,
  });
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'em_revisao' }));

  // Saved with Saturdays still to assess, the parecer is current under the new rules and keeps
  // what they reopened, so the list still counts it to reassess.
  const saturdaysPending = (criterion: string) =>
    criterion === 'saturdays' ? { status: 'ATENDIDO' as const, reviewed: false } : undefined;
  await saveReview(f.ana, id, { acknowledgeStale: false, entry: saturdaysPending });
  expect(await opened()).toEqual({
    criteria: null,
    reviewed: current.total - 1,
    total: current.total,
    reopened: 1,
  });
  expect((await f.ana.query(api.reviews.review, { id })).stale).toBe(false);
  // Once reassessed, nothing is left, while the reference stays with the parecer.
  await saveReview(f.ana, id, { acknowledgeStale: false });
  expect(await opened()).toEqual({
    criteria: null,
    reviewed: current.total,
    total: current.total,
    reopened: null,
  });
  expect((await f.ana.query(api.reviews.review, { id })).review?.reassessment).toMatchObject({
    reopened: ['saturdays', 'XI'],
    rulesetVersion: 'consup-292-2027-v19',
  });

  // A parecer saved without a ruleset version cannot tell what still holds.
  await stamp(undefined);
  expect(await opened()).toEqual({
    criteria: 'all',
    reviewed: 0,
    total: current.total,
    reopened: 'all',
  });
});
