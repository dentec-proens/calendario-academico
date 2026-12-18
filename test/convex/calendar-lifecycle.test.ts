import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { expect, test } from 'vitest';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria.ts';
import { reviewNorm } from '../../src/domain/reviews/citation.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import {
  act,
  actAsIs,
  calendarStatus,
  confirmReview,
  freezeBase,
  readyContent,
  saveReview,
} from '../helpers/lifecycle.ts';
import { seedSubmittable } from '../helpers/required-vacations.ts';
import { mergePedagogicalMeetings } from '../../src/domain/calendar/normalization/pedagogical-meetings.ts';

const sei = '23411.000001/2027-11';

async function fixture() {
  const f = await createNativeFixture();
  const reviewerIdentity = await f.client.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      name: 'Parecerista',
      email: 'parecer@ifpr.edu.br',
      role: 'PARECERISTA',
      active: true,
      loginMethod: 'local',
    });
    const sessionId = await ctx.db.insert('authSessions', {
      userId,
      expirationTime: Date.now() + 3_600_000,
    });
    return { subject: `${userId}|${sessionId}` };
  });
  const campus = f.asClient('campus-a');
  // Calendars of the same campus and year need distinct labels.
  let created = 0;
  const create = async (
    kinds: ('integrado' | 'subsequente')[] = ['integrado'],
    options: { ready?: boolean; label?: string } = {},
  ) => {
    const record = await campus
      .mutation(api.calendars.createCalendar, {
        body: {
          campusId: f.ids.campuses.a,
          year: 2027,
          label: options.label ?? `Proposta ${++created}`,
          offers: kinds.map((kind) => ({ kind, organization: 'anual' as const })),
        },
      })
      .then(calendarRecordDates);
    // Courses are required to submit; the identity mutation has its own tests.
    await f.client.run((ctx) => ctx.db.patch(record.id, { courses: 'Curso sintético' }));
    if (options.ready)
      await f.client.run(async (ctx) => {
        const content = await ctx.db
          .query('calendarContents')
          .withIndex('by_calendarId', (q) => q.eq('calendarId', record.id))
          .unique();
        await ctx.db.patch(content!._id, { state: readyContent() as never });
      });
    return record.id;
  };
  const submissions = (id: Id<'calendars'>) =>
    f.client.run((ctx) =>
      ctx.db
        .query('calendarSubmissions')
        .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
        .collect(),
    );
  return {
    ...f,
    campus,
    otherCampus: f.asClient('campus-b'),
    reviewer: f.client.withIdentity(reviewerIdentity),
    admin: f.asClient('admin'),
    create,
    submissions,
  };
}

/** Takes a ready calendar from draft to published. */
async function publish(f: Awaited<ReturnType<typeof fixture>>, id: Id<'calendars'>) {
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id);
  await act(f.reviewer, id, 'conclude');
  return act(f.admin, id, 'publish', { sei });
}

test('a new calendar is a draft; submitting copies the content and locks every write', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { label: 'Proposta A' });
  const created = await calendarStatus(f.campus, id);
  expect(created.status).toBe('rascunho');
  expect(created.record.name).toBe('Calendário 2027 - Campus A — Proposta A');
  expect(created.record.submission).toBeNull();
  await act(f.campus, id, 'submit');
  const [submission] = await f.submissions(id);
  const content = await f.client.run((ctx) =>
    ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique(),
  );
  expect(submission).toMatchObject({
    sequence: 1,
    submittedFrom: 'rascunho',
    contentVersion: created.record.version,
    state: content!.state,
    // The base in force, kept as a record of what was sent.
    institutionalSnapshot: created.record.institutionalEvents,
    catalogueRevision: created.record.currentCatalogueRevision,
    offerKinds: ['integrado'],
    campusName: 'A',
    decisions: [],
  });
  expect(submission.contentHash).toMatch(/^[0-9a-f]{64}$/);
  const sent = await calendarStatus(f.campus, id);
  expect(sent.status).toBe('enviado');
  expect(sent.record.version, 'transitions never advance the content version').toBe(1);
  expect(sent.record.submission).toMatchObject({ id: submission._id, sequence: 1 });
  const record = sent.record;
  await expect(
    f.campus.mutation(api.calendars.saveCalendar, {
      id,
      body: { version: 1, catalogueRevision: record.currentCatalogueRevision, state: record.state },
    }),
  ).rejects.toThrow(/enviado para análise e não pode ser alterado/);
  await expect(f.campus.mutation(api.calendars.deleteCalendar, { id, version: 1 })).rejects.toThrow(
    /não pode ir para a lixeira/,
  );
  await expect(
    f.campus.mutation(api.calendars.transitionCalendar, {
      id,
      from: 'enviado',
      statusRevision: 0,
      action: 'withdraw',
    }),
  ).rejects.toThrow(/mudou em outra sessão/);
});

test('withdrawing keeps the submission, and the sequence is never reused', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await act(f.campus, id, 'withdraw');
  expect((await calendarStatus(f.campus, id)).status).toBe('rascunho');
  await act(f.campus, id, 'submit');
  const rows = await f.submissions(id);
  expect(rows.map((row) => [row.sequence, row.decisions.map((item) => item.action)])).toEqual([
    [1, ['withdrawn']],
    [2, []],
  ]);
  await expect(act(f.reviewer, id, 'withdraw')).rejects.toThrow(/não permitida/);
});

test('reviews are bound to the submission and the first save starts the review', async () => {
  const f = await fixture();
  const id = await f.create();
  await expect(saveReview(f.reviewer, id)).rejects.toThrow(/enviado ou em revisão/);
  await act(f.campus, id, 'submit');
  const opened = await f.reviewer.query(api.reviews.review, { id });
  expect(opened.status).toBe('enviado');
  expect(opened.calendar.courses).toBe('Curso sintético');
  await act(f.campus, id, 'withdraw');
  await act(f.campus, id, 'submit');
  // A tab opened in the previous round cannot write to the new one, even without edits.
  await expect(
    f.reviewer.mutation(api.reviews.saveReview, {
      id,
      body: {
        schemaVersion: 7 as const,
        rulesetVersion: opened.rulesetVersion,
        baseIdentity: opened.baseIdentity,
        revision: 0,
        calendarVersion: opened.calendar.version,
        catalogueRevision: opened.catalogueRevision,
        conclusion: opened.initialConclusion,
        submissionId: opened.submission!.id,
        entries: [],
      },
    }),
  ).rejects.toThrow(/reenviado ou recolhido/);
  await saveReview(f.reviewer, id);
  const review = await f.reviewer.query(api.reviews.review, { id });
  expect(review.status).toBe('em_revisao');
  expect(review.stale).toBe(false);
  expect(review.review?.submissionId).toBe(review.submission?.id);
  // The norm is the one of the year, whatever the client states: the helper sends another.
  expect(review.review?.applicableNorm).toBe(reviewNorm(2027));
  const queue = await f.reviewer.query(api.reviews.reviewQueue, {
    status: 'em_revisao',
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(queue.page.map((item) => [item.id, item.submission?.sequence])).toEqual([[id, 2]]);
  const drafts = await f.reviewer.query(api.reviews.reviewQueue, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(drafts.page, 'the default tab lists submitted calendars only').toEqual([]);
});

test('the review queue filters by campus across pages and keeps each tab apart', async () => {
  const f = await fixture();
  const first = await f.create(['integrado'], { label: 'Primeiro' });
  const second = await f.create(['integrado'], { label: 'Segundo' });
  const reviewing = await f.create(['integrado'], { label: 'Em análise' });
  const concluded = await f.create(['integrado'], { label: 'Concluído antes' });
  const latest = await f.create(['integrado'], { label: 'Concluído depois' });
  // Set directly: this test is only about listing them, and the times run against creation, so
  // the order cannot come from it.
  await f.client.run(async (ctx) => {
    await ctx.db.patch(first, { status: 'enviado', statusAt: 2_000 });
    await ctx.db.patch(second, { status: 'enviado', statusAt: 1_000 });
    await ctx.db.patch(reviewing, { status: 'em_revisao', statusAt: 3_000 });
    await ctx.db.patch(concluded, { status: 'revisado', statusAt: 4_000 });
    await ctx.db.patch(latest, { status: 'revisado', statusAt: 5_000 });
  });
  const queue = async (args: {
    campusId: Id<'campuses'>;
    status?: 'enviado' | 'em_revisao' | 'revisado';
    holder?: 'none';
    cursor?: string | null;
  }) => {
    const { cursor = null, ...filters } = args;
    return f.reviewer.query(api.reviews.reviewQueue, {
      ...filters,
      paginationOpts: { numItems: 1, cursor },
    });
  };
  const campusId = f.ids.campuses.a;
  // Waiting submissions are served in arrival order, with or without the holder filter.
  for (const holder of [undefined, 'none'] as const) {
    const page = await queue({ campusId, holder });
    expect(
      page.page.map((item) => item.id),
      'submitted longest ago',
    ).toEqual([second]);
    const next = await queue({ campusId, holder, cursor: page.continueCursor });
    expect(next.page.map((item) => item.id)).toEqual([first]);
  }
  const inReview = await queue({ campusId, status: 'em_revisao' });
  expect(inReview.page.map((item) => item.id)).toEqual([reviewing]);
  // Past the wait, the tab leads with what moved last.
  const done = await queue({ campusId, status: 'revisado' });
  expect(done.page.map((item) => item.id)).toEqual([latest]);
  const earlier = await queue({ campusId, status: 'revisado', cursor: done.continueCursor });
  expect(earlier.page.map((item) => item.id)).toEqual([concluded]);
  expect((await queue({ campusId: f.ids.campuses.b })).page).toEqual([]);
  await expect(
    f.campus.query(api.reviews.reviewQueue, {
      campusId,
      paginationOpts: { numItems: 1, cursor: null },
    }),
    'the campus profile has no access to the queue, even for its own campus',
  ).rejects.toThrow(/exclusivo/);
});

test('every status change records when the calendar entered its status', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  // Each time is written in the same mutation as the fact it accompanies.
  const row = () => f.client.run(async (ctx) => (await ctx.db.get(id))!);
  const created = await row();
  expect(created.statusAt).toBe(created.updatedAt);
  await act(f.campus, id, 'submit');
  const submitted = (await row()).statusAt!;
  expect(submitted).toBe((await f.submissions(id))[0].submittedAt);
  // Saving the first parecer starts the review.
  await saveReview(f.reviewer, id);
  expect((await row()).status).toBe('em_revisao');
  expect((await row()).statusAt).toBeGreaterThanOrEqual(submitted);
  await act(f.reviewer, id, 'return', { note: 'Ajuste o recesso.' });
  const [returned] = (await f.submissions(id))[0].decisions;
  expect((await row()).statusAt).toBe(returned.at);
  const { record } = await calendarStatus(f.campus, id);
  await f.campus.mutation(api.calendars.deleteCalendar, { id, version: record.version });
  const deleted = await row();
  expect(deleted.statusAt, 'a returned calendar in the trash is a draft').toBe(deleted.deletedAt);
  await f.campus.mutation(api.calendars.restoreCalendar, { id, version: record.version });
  expect((await row()).statusAt, 'a draft restored stays a draft').toBe(deleted.deletedAt);
});

test('a calendar keeps naming its campus after the campus is archived', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await act(f.campus, id, 'submit');
  await f.client.run((ctx) => ctx.db.patch(f.ids.campuses.a, { archived: true }));
  const paginationOpts = { numItems: 10, cursor: null };
  const queue = await f.reviewer.query(api.reviews.reviewQueue, { paginationOpts });
  expect(queue.page.map((item) => item.campusName)).toEqual(['A']);
  const page = await f.reviewer.query(api.calendars.calendarPage, { paginationOpts });
  expect(page.page.map((item) => item.campusName)).toEqual(['A']);
});

test('returns, conclusions and reopenings accumulate decisions; the campus reads the note', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await expect(act(f.reviewer, id, 'return', { note: '  ' })).rejects.toThrow(/Descreva/);
  // No review saved in this round: the return carries no review revision.
  await act(f.reviewer, id, 'return', { note: 'Ajuste o recesso.' });
  const returned = await calendarStatus(f.campus, id);
  expect(returned.status).toBe('devolvido');
  expect(returned.record.lastReturn).toEqual({
    submissionId: returned.record.submission!.id,
    sequence: 1,
    at: expect.any(String),
    note: 'Ajuste o recesso.',
  });
  const [first] = await f.submissions(id);
  expect(first.decisions).toEqual([
    expect.objectContaining({ action: 'returned', note: 'Ajuste o recesso.' }),
  ]);
  expect(first.decisions[0]).not.toHaveProperty('reviewRevision');

  await act(f.campus, id, 'submit');
  const resent = await calendarStatus(f.campus, id);
  expect(resent.record.submission).toMatchObject({ sequence: 2, previousSubmissionId: first._id });
  // Withdrawing a resubmission points back to the returned submission and its note.
  await act(f.campus, id, 'withdraw');
  const back = await calendarStatus(f.campus, id);
  expect(back.status).toBe('devolvido');
  expect(back.record.submission?.id).toBe(first._id);
  expect(back.record.lastReturn?.note).toBe('Ajuste o recesso.');

  await act(f.campus, id, 'submit');
  const queued = await f.reviewer.query(api.reviews.reviewQueue, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(queued.page[0].review, 'a review without this round is not current').toBeNull();
  await expect(act(f.reviewer, id, 'conclude')).rejects.toThrow(/não se aplica/);
  await saveReview(f.reviewer, id, { status: 'NAO_ATENDIDO' });
  await expect(act(f.reviewer, id, 'conclude')).rejects.toThrow(/não atendido/);
  await saveReview(f.reviewer, id);
  await act(f.reviewer, id, 'conclude');
  await act(f.reviewer, id, 'reopen');
  await act(f.reviewer, id, 'conclude');
  await act(f.reviewer, id, 'return', { note: 'Confira as férias.' });
  const third = (await f.submissions(id)).at(-1)!;
  expect(third.decisions.map((item) => [item.action, item.reviewRevision])).toEqual([
    ['concluded', 2],
    ['reopened', 2],
    ['concluded', 2],
    ['returned', 2],
  ]);
  const listing = await f.campus.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(listing.page.map((item) => item.sequence)).toEqual([4, 3, 2, 1].slice(1));
  expect(listing.page[0]).not.toHaveProperty('state');
  expect(listing.page[0].decisions.at(-1)).toEqual({
    action: 'returned',
    at: expect.any(String),
    note: 'Confira as férias.',
  });
  expect(listing.defaultBases).toEqual([third._id]);
  const reviewerListing = await f.reviewer.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(reviewerListing.page[0].decisions.at(-1)).toMatchObject({ reviewRevision: 2 });
  await act(f.campus, id, 'submit');
  const resubmitted = await f.reviewer.query(api.reviews.reviewQueue, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(resubmitted.page[0].review).toMatchObject({
    otherSubmission: true,
    calendarChanged: false,
  });
});

test('calendars of the same campus, year and offer kind are under review and in force together', async () => {
  const f = await fixture();
  const bimestral = await f.create(['integrado'], { ready: true, label: 'Cursos bimestrais' });
  const trimestral = await f.create(['integrado'], { ready: true, label: 'Cursos trimestrais' });
  await act(f.campus, bimestral, 'submit');
  await act(f.campus, trimestral, 'submit');
  for (const id of [bimestral, trimestral]) {
    expect((await calendarStatus(f.campus, id)).status).toBe('enviado');
    await saveReview(f.reviewer, id);
    await act(f.reviewer, id, 'conclude');
  }
  await act(f.admin, bimestral, 'publish', { sei });
  await act(f.admin, trimestral, 'publish', { sei });
  for (const id of [bimestral, trimestral])
    expect((await calendarStatus(f.campus, id)).status).toBe('vigente');
});

test('a returned calendar restored from the trash is a draft that still answers the return', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await act(f.reviewer, id, 'return', { note: 'Ajuste.' });
  const { record } = await calendarStatus(f.campus, id);
  await f.campus.mutation(api.calendars.deleteCalendar, { id, version: record.version });
  await f.campus.mutation(api.calendars.restoreCalendar, { id, version: record.version });
  const restored = await calendarStatus(f.campus, id);
  expect(restored.status).toBe('rascunho');
  expect(restored.record.submission).toBeNull();
  expect(restored.record.lastReturn?.note).toBe('Ajuste.');
  expect(await f.submissions(id)).toHaveLength(1);
  // The next submission still answers that return, and withdrawing leaves no pointer in a draft.
  await act(f.campus, id, 'submit');
  const [returned, resent] = await f.submissions(id);
  expect(resent.previousSubmissionId).toBe(returned._id);
  const listing = await f.reviewer.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(listing.defaultBases).toEqual([returned._id]);
  await act(f.campus, id, 'withdraw');
  const withdrawn = await calendarStatus(f.campus, id);
  expect(withdrawn.status).toBe('rascunho');
  expect(withdrawn.record.submission).toBeNull();
});

test('publication checks the SEI, the review and the content, and archives what it replaces', async () => {
  const f = await fixture();
  const old = await f.create(['integrado'], { ready: true, label: 'Cursos integrados' });
  await publish(f, old);
  const published = await calendarStatus(f.campus, old);
  expect(published.status).toBe('vigente');
  expect(published.record.seiProcess).toBe(sei);
  expect(published.record.readiness.officialApproval).toBe(true);
  expect(
    (await f.reviewer.query(api.reviews.exportReview, { id: old, revision: 1 })).text,
    'the review stays exportable after publication',
  ).toMatch(/minuta/i);

  await expect(
    f.reviewer.mutation(api.calendars.createCalendarVersion, { id: old }),
  ).rejects.toThrow(/Pareceristas/);
  await expect(
    f.otherCampus.mutation(api.calendars.createCalendarVersion, { id: old }),
  ).rejects.toThrow(/Registro não encontrado/);
  const next = await f.campus.mutation(api.calendars.createCalendarVersion, { id: old });
  expect(next).toMatchObject({ status: 'rascunho', derivedFrom: old, version: 1 });
  // The new draft starts under the rules in force: meeting dates already in the council (v11).
  expect(next.state.events).toEqual(
    mergePedagogicalMeetings(published.record.state.events) ?? published.record.state.events,
  );
  expect(next.institutionalEvents).toEqual(published.record.institutionalEvents);
  await expect(
    f.campus.mutation(api.calendars.createCalendarVersion, { id: next.id }),
  ).rejects.toThrow(/Somente um calendário vigente/);
  await act(f.campus, next.id, 'submit');
  const listing = await f.reviewer.query(api.calendars.calendarSubmissions, {
    id: next.id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(listing.defaultBases).toEqual([published.record.submission!.id]);
  const base = await f.reviewer.query(api.calendars.submissionContent, {
    id: next.id,
    submissionId: listing.defaultBases[0],
  });
  expect(base.calendarId).toBe(old);
  await saveReview(f.reviewer, next.id);
  await act(f.reviewer, next.id, 'conclude');
  await expect(act(f.admin, next.id, 'publish', { sei: '123' })).rejects.toThrow(/formato/);
  await expect(act(f.campus, next.id, 'publish', { sei })).rejects.toThrow(/não permitida/);
  // Same version, different content: publication compares the submitted fingerprint.
  await f.client.run(async (ctx) => {
    const content = (await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', next.id))
      .unique())!;
    await ctx.db.patch(content._id, {
      state: { ...content.state, weekdays: [1, 2, 3, 4] },
    });
  });
  await expect(act(f.admin, next.id, 'publish', { sei })).rejects.toThrow(/difere do envio/);
  await f.client.run(async (ctx) => {
    const content = (await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', next.id))
      .unique())!;
    await ctx.db.patch(content._id, {
      state: { ...content.state, weekdays: [1, 2, 3, 4, 5] },
    });
  });
  // The version keeps the label of its origin and replaces it while in force.
  expect((await f.admin.query(api.calendars.replacementPreview, { id: next.id })).origin).toEqual({
    id: old,
    name: 'Calendário 2027 - Campus A — Cursos integrados',
    status: 'vigente',
  });
  await act(f.admin, next.id, 'publish', { sei: '23411.000002/2027-22' });
  const archived = await calendarStatus(f.campus, old);
  expect(archived.status).toBe('arquivado');
  expect(archived.record.supersededByName).toBe('Calendário 2027 - Campus A — Cursos integrados');
  await expect(act(f.admin, old, 'reinstate')).rejects.toThrow(
    'Calendário 2027 - Campus A — Cursos integrados está vigente no lugar deste calendário.',
  );
  await act(f.admin, next.id, 'archive');
  await act(f.admin, old, 'reinstate');
  expect((await calendarStatus(f.campus, old)).record.supersededByName).toBeUndefined();
});

test('sibling versions go through review together; the later one leaves the replaced origin as it is', async () => {
  const f = await fixture();
  const name = (label: string) => `Calendário 2027 - Campus A — ${label}`;
  const origin = await f.create(['integrado'], { ready: true, label: 'Todos os cursos' });
  await publish(f, origin);
  const published = (await calendarStatus(f.campus, origin)).record.submission!.id;
  const version = () =>
    f.campus.mutation(api.calendars.createCalendarVersion, { id: origin }).then((row) => row.id);
  const bimestral = await version();
  const trimestral = await version();
  // Both inherit the label of the origin; sibling versions, which do not replace each other, differ.
  await expect(act(f.campus, bimestral, 'submit')).rejects.toThrow(
    `Já há ${name('Todos os cursos')} neste campus e ano. Escolha outro complemento do nome.`,
  );
  for (const [id, label] of [
    [bimestral, 'Cursos bimestrais'],
    [trimestral, 'Cursos trimestrais'],
  ] as const)
    await f.campus.mutation(api.calendars.renameCalendar, {
      id,
      expected: 'Todos os cursos',
      label,
    });
  await act(f.campus, bimestral, 'submit');
  await act(f.campus, trimestral, 'submit');
  for (const id of [bimestral, trimestral]) {
    await saveReview(f.reviewer, id);
    await act(f.reviewer, id, 'conclude');
  }
  expect(await f.admin.query(api.calendars.replacementPreview, { id: bimestral })).toEqual({
    origin: { id: origin, name: name('Todos os cursos'), status: 'vigente' },
    others: [],
    // A new version keeps the process of the calendar it came from.
    seiProcess: sei,
  });
  await act(f.admin, bimestral, 'publish', { sei });
  expect((await calendarStatus(f.campus, origin)).record).toMatchObject({
    status: 'arquivado',
    supersededByName: name('Cursos bimestrais'),
  });

  // The other version still compares with the origin, and the dialog tells what replaced it.
  const listing = await f.reviewer.query(api.calendars.calendarSubmissions, {
    id: trimestral,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(listing.defaultBases).toEqual([published]);
  expect(await f.admin.query(api.calendars.replacementPreview, { id: trimestral })).toEqual({
    origin: {
      id: origin,
      name: name('Todos os cursos'),
      status: 'arquivado',
      successorName: name('Cursos bimestrais'),
    },
    others: [
      {
        id: bimestral,
        name: name('Cursos bimestrais'),
        offerKinds: ['integrado'],
        courses: 'Curso sintético',
      },
    ],
    seiProcess: sei,
  });
  await act(f.admin, trimestral, 'publish', { sei });
  for (const id of [bimestral, trimestral])
    expect((await calendarStatus(f.campus, id)).status).toBe('vigente');
  expect((await calendarStatus(f.campus, origin)).record).toMatchObject({
    status: 'arquivado',
    supersededByName: name('Cursos bimestrais'),
  });
});

test('submission and publication require a label distinct in the campus and year', async () => {
  const f = await fixture();
  const name = (label: string) => `Calendário 2027 - Campus A — ${label}`;
  const rename = async (
    client: typeof f.campus,
    id: Id<'calendars'>,
    label: string,
    expected = '',
  ) => client.mutation(api.calendars.renameCalendar, { id, expected, label });
  const id = await f.create(['integrado'], { ready: true });
  // A calendar created before the rule may have no label.
  await f.client.run((ctx) => ctx.db.patch(id, { label: undefined }));
  await expect(actAsIs(f.campus, id, 'submit')).rejects.toThrow(
    'Informe o complemento do nome para distinguir este calendário dos demais do campus.',
  );
  expect(await f.submissions(id)).toEqual([]);
  // A calendar restored from the trash may repeat a label taken meanwhile.
  await rename(f.campus, id, 'Cursos integrados');
  const { record } = await calendarStatus(f.campus, id);
  await f.campus.mutation(api.calendars.deleteCalendar, { id, version: record.version });
  const other = await f.create(['integrado'], { ready: true, label: 'Cursos Integrados' });
  await f.campus.mutation(api.calendars.restoreCalendar, { id, version: record.version });
  await expect(actAsIs(f.campus, id, 'submit')).rejects.toThrow(
    `Já há ${name('Cursos Integrados')} neste campus e ano. Escolha outro complemento do nome.`,
  );
  expect(await f.submissions(id)).toEqual([]);
  await rename(f.campus, id, 'Integrado noturno', 'Cursos integrados');
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id);
  await act(f.reviewer, id, 'conclude');
  // A label stored before the rule, repeated or missing, is checked again on publication.
  await f.client.run(async (ctx) => {
    await ctx.db.patch(other, { status: 'vigente', label: 'INTEGRADO NOTURNO' });
    await freezeBase(ctx, other);
  });
  await expect(act(f.admin, id, 'publish', { sei })).rejects.toThrow(
    `Já há ${name('INTEGRADO NOTURNO')} neste campus e ano.`,
  );
  await f.client.run((ctx) => ctx.db.patch(id, { label: undefined }));
  await expect(act(f.admin, id, 'publish', { sei })).rejects.toThrow(
    'Informe o complemento do nome para distinguir este calendário dos demais do campus.',
  );
  expect((await calendarStatus(f.campus, id)).status).toBe('revisado');
  await rename(f.admin, id, 'Integrado diurno');
  await act(f.admin, id, 'publish', { sei });
  expect((await calendarStatus(f.campus, id)).status).toBe('vigente');
});

test('reinstating is refused while a successor or a version is in force, or the label is taken', async () => {
  const f = await fixture();
  const name = (label: string) => `Calendário 2027 - Campus A — ${label}`;
  const [first, second, third] = [
    await f.create(['integrado'], { label: 'Versão 1' }),
    await f.create(['integrado'], { label: 'Versão 2' }),
    await f.create(['integrado'], { label: 'Versão 3' }),
  ];
  await f.client.run(async (ctx) => {
    await ctx.db.patch(first, { status: 'arquivado', statusRevision: 2, supersededBy: second });
    await ctx.db.patch(second, { status: 'arquivado', statusRevision: 2, supersededBy: third });
    await ctx.db.patch(third, { status: 'vigente', statusRevision: 1 });
    for (const id of [first, second, third]) await freezeBase(ctx, id);
  });
  // Down the chain of successors, not only the direct one.
  await expect(act(f.admin, first, 'reinstate')).rejects.toThrow(
    `${name('Versão 3')} está vigente no lugar deste calendário.`,
  );
  await act(f.admin, third, 'archive');
  await act(f.admin, first, 'reinstate');
  expect((await calendarStatus(f.campus, first)).record).toMatchObject({ status: 'vigente' });
  expect((await calendarStatus(f.campus, first)).record.supersededByName).toBeUndefined();

  // Archived by hand, a calendar is still replaced by its version in force.
  const origin = await f.create(['integrado'], { label: 'Origem' });
  const version = await f.create(['integrado'], { label: 'Nova versão' });
  await f.client.run(async (ctx) => {
    await ctx.db.patch(origin, { status: 'arquivado', statusRevision: 2 });
    await ctx.db.patch(version, { status: 'vigente', statusRevision: 1, derivedFrom: origin });
    for (const id of [origin, version]) await freezeBase(ctx, id);
  });
  await expect(act(f.admin, origin, 'reinstate')).rejects.toThrow(
    `${name('Nova versão')} está vigente no lugar deste calendário.`,
  );

  // An archived calendar left the current names, so another may have taken its label.
  const archived = await f.create(['integrado'], { label: 'Cursos técnicos' });
  await f.client.run(async (ctx) => {
    await ctx.db.patch(archived, { status: 'arquivado', statusRevision: 2 });
    await freezeBase(ctx, archived);
  });
  await f.create(['integrado'], { label: 'Cursos tecnicos' });
  await expect(act(f.admin, archived, 'reinstate')).rejects.toThrow(
    `Já há ${name('Cursos tecnicos')} neste campus e ano. Escolha outro complemento do nome.`,
  );
});

test('a base change outdates the parecer of a reviewed calendar, but never alters a published one', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await publish(f, id);
  const sent = await f.create(['integrado'], { ready: true });
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'arquivado' }));
  await act(f.campus, sent, 'submit');
  await saveReview(f.reviewer, sent);
  await act(f.reviewer, sent, 'conclude');
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'vigente' }));
  const before = (await calendarStatus(f.campus, id)).record;
  await f.admin.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 1,
      name: 'Feriado',
      active: true,
      start: '2027-04-21',
      end: '2027-04-21',
      effect: 'exclude',
      category: 'feriado',
      evidence: 'Lei',
      modalities: ['integrado'],
    },
  });
  const after = (await calendarStatus(f.campus, id)).record;
  expect(after.readiness).toEqual(before.readiness);
  expect(after.institutionalEvents).toEqual(before.institutionalEvents);
  const review = await f.reviewer.query(api.reviews.review, { id: sent });
  expect(review.stale).toBe(true);
  expect(review.baseChanges.join(' ')).toMatch(/Incluído: Feriado/);
  await expect(act(f.admin, sent, 'publish', { sei })).rejects.toThrow(
    'Os eventos da base institucional mudaram depois do parecer. Reabra a revisão, confira o efeito no calendário e confirme a reavaliação.',
  );
});

test('submission copies are read only through their own calendar chain', async () => {
  const f = await fixture();
  const own = await f.create();
  const other = await f.create();
  await act(f.campus, own, 'submit');
  await act(f.campus, other, 'submit').catch(() => undefined);
  const [submission] = await f.submissions(own);
  await expect(
    f.campus.query(api.calendars.submissionContent, { id: other, submissionId: submission._id }),
  ).rejects.toThrow(/Envio não encontrado/);
  await expect(
    f.otherCampus.query(api.calendars.submissionContent, { id: own, submissionId: submission._id }),
  ).rejects.toThrow(/Registro não encontrado/);
  const copy = await f.campus.query(api.calendars.submissionContent, {
    id: own,
    submissionId: submission._id,
  });
  expect(copy.state).toMatchObject({ year: 2027, campus: 'A' });
});

test('the review of each decision is read from the current or the archived revision', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, { status: 'NAO_ATENDIDO' });
  await act(f.reviewer, id, 'return', { note: 'Ajuste o recesso.' });
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id);
  await confirmReview(f.reviewer, id);
  const [first, second] = await f.submissions(id);
  expect(first.decisions[0].reviewRevision).toBe(1);
  const archived = await f.reviewer.query(api.reviews.submissionReview, {
    id,
    submissionId: first._id,
    revision: 1,
  });
  expect(archived.revision).toBe(1);
  expect(archived.entries.every((entry) => entry.status === 'NAO_ATENDIDO')).toBe(true);
  const current = await f.reviewer.query(api.reviews.submissionReview, {
    id,
    submissionId: second._id,
    revision: 3,
  });
  expect(current.submissionId).toBe(second._id);
  await expect(
    f.campus.query(api.reviews.submissionReview, { id, submissionId: first._id, revision: 1 }),
  ).rejects.toThrow(/Acesso exclusivo/);
  const other = await f.create(['subsequente']);
  await expect(
    f.reviewer.query(api.reviews.submissionReview, {
      id: other,
      submissionId: first._id,
      revision: 1,
    }),
  ).rejects.toThrow(/Envio não encontrado/);
});

// Decision of 12/11/2026: every content pendency keeps the campus from submitting.
test('a draft with pendencies is refused, says how many there are and writes nothing', async () => {
  const f = await fixture();
  const id = await f.create();
  await expect(actAsIs(f.campus, id, 'submit')).rejects.toThrow(
    /Há pendências de conteúdo a corrigir antes do envio/,
  );
  expect(await f.submissions(id)).toEqual([]);
  expect((await calendarStatus(f.campus, id)).status).toBe('rascunho');
  await f.client.run((ctx) => seedSubmittable(ctx, id));
  // What the review judges or only informs stays, and does not keep the campus from submitting.
  const { record } = await calendarStatus(f.campus, id);
  expect(record.readiness.warnings.length).toBeGreaterThan(0);
  await actAsIs(f.campus, id, 'submit');
  expect((await calendarStatus(f.campus, id)).status).toBe('enviado');
});

test('a submission above 900 KiB is refused with its own message and writes nothing', async () => {
  const f = await fixture();
  const id = await f.create();
  // Content without pendencies, made large by dates of the campus that change none of them.
  await f.client.run((ctx) => seedSubmittable(ctx, id));
  await f.client.run(async (ctx) => {
    const content = (await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique())!;
    const events = Array.from({ length: 860 }, (_, index) => ({
      id: `large-${index}`,
      name: 'x'.repeat(1100),
      start: '2027-03-01',
      end: '2027-03-01',
      effect: 'note' as const,
      offers: ['integrado'],
    }));
    await ctx.db.patch(content._id, {
      state: { ...content.state, events: [...content.state.events, ...events] },
    });
  });
  await expect(actAsIs(f.campus, id, 'submit')).rejects.toThrow(/grande demais para ser enviado/);
  expect(await f.submissions(id)).toEqual([]);
  expect((await calendarStatus(f.campus, id)).status).toBe('rascunho');
});

test('publication replaces the calendars in force that the administration chose, and only them', async () => {
  const f = await fixture();
  const name = (label: string) => `Calendário 2027 - Campus A — ${label}`;
  const integrated = await f.create(['integrado'], { label: 'Integrados' });
  const subsequent = await f.create(['subsequente'], { label: 'Subsequentes' });
  const kept = await f.create(['integrado'], { label: 'Integrados noturnos' });
  const archived = await f.create(['integrado'], { label: 'Anterior' });
  const foreign = (
    await f.otherCampus.mutation(api.calendars.createCalendar, {
      body: {
        campusId: f.ids.campuses.b,
        year: 2027,
        label: 'Integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    })
  ).id;
  await f.client.run(async (ctx) => {
    for (const id of [integrated, subsequent, kept, foreign])
      await ctx.db.patch(id, { status: 'vigente', statusRevision: 1 });
    await ctx.db.patch(archived, { status: 'arquivado', statusRevision: 2 });
    for (const id of [integrated, subsequent, kept, foreign, archived]) await freezeBase(ctx, id);
  });
  const combined = await f.create(['integrado', 'subsequente'], {
    ready: true,
    label: 'Todos os cursos',
  });
  await act(f.campus, combined, 'submit');
  const other = (id: Id<'calendars'>, label: string, kind: 'integrado' | 'subsequente') => ({
    id,
    name: name(label),
    offerKinds: [kind],
    courses: 'Curso sintético',
  });
  expect(await f.admin.query(api.calendars.replacementPreview, { id: combined })).toEqual({
    origin: null,
    others: [
      other(integrated, 'Integrados', 'integrado'),
      other(subsequent, 'Subsequentes', 'subsequente'),
      other(kept, 'Integrados noturnos', 'integrado'),
    ],
    seiProcess: '',
  });
  await saveReview(f.reviewer, combined);
  await act(f.reviewer, combined, 'conclude');

  await expect(act(f.admin, combined, 'publish', { sei, replaces: [combined] })).rejects.toThrow(
    'Um calendário não substitui a si mesmo.',
  );
  // A choice outside the calendars in force of the campus and year is reviewed, not skipped.
  for (const chosen of [archived, foreign])
    await expect(
      act(f.admin, combined, 'publish', { sei, replaces: [integrated, chosen] }),
    ).rejects.toThrow(/não está mais vigente neste campus e ano\. Reveja a escolha/);
  expect((await calendarStatus(f.campus, integrated)).status).toBe('vigente');
  expect((await calendarStatus(f.campus, combined)).status).toBe('revisado');

  await act(f.admin, combined, 'publish', { sei, replaces: [integrated, subsequent, integrated] });
  expect((await calendarStatus(f.campus, combined)).status).toBe('vigente');
  for (const id of [integrated, subsequent])
    expect((await calendarStatus(f.campus, id)).record).toMatchObject({
      status: 'arquivado',
      supersededByName: name('Todos os cursos'),
    });
  const left = (await calendarStatus(f.campus, kept)).record;
  expect(left.status).toBe('vigente');
  expect(left.supersededByName).toBeUndefined();
});

test('the review starts only by saving, and changed events are reassessed and frozen at publication, without a return', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await act(f.campus, id, 'submit');
  await expect(act(f.reviewer, id, 'startReview')).rejects.toThrow(/começa ao salvar o parecer/);
  await saveReview(f.reviewer, id);
  await f.admin.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 1,
      name: 'Feriado',
      active: true,
      start: '2027-04-21',
      end: '2027-04-21',
      effect: 'exclude',
      category: 'feriado',
      evidence: 'Lei',
      modalities: ['integrado'],
    },
  });
  await expect(act(f.reviewer, id, 'conclude')).rejects.toThrow(/confirme a reavaliação/);
  const review = await f.reviewer.query(api.reviews.review, { id });
  expect(review.baseChanges.join(' ')).toMatch(/Incluído: Feriado/);
  await act(f.reviewer, id, 'conclude', {
    reassessed: true,
    reviewRevision: review.review!.revision,
  });
  await act(f.admin, id, 'publish', { sei });
  const published = (await calendarStatus(f.campus, id)).record;
  expect(published.status).toBe('vigente');
  expect(published.institutionalEvents.map((event) => event.name)).toContain('Feriado');
  // A later change of the catalogue never reaches the calendar in force.
  await f.admin.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 2,
      name: 'Recesso posterior',
      active: true,
      start: '2027-05-03',
      end: '2027-05-03',
      effect: 'exclude',
      category: 'recesso',
      evidence: 'Portaria',
      modalities: ['integrado'],
    },
  });
  const later = (await calendarStatus(f.campus, id)).record;
  expect(later.institutionalEvents).toEqual(published.institutionalEvents);
  expect(later.currentCatalogueRevision).toBe(published.currentCatalogueRevision);
  expect(later.state.rulesetVersion).toBe(published.state.rulesetVersion);
  expect(later.readiness.humanReview?.current).toBe(true);
});

test('restoring always returns a draft, even for a row deleted outside the lifecycle', async () => {
  const f = await fixture();
  const id = await f.create();
  await f.client.run((ctx) =>
    ctx.db.patch(id, { status: 'revisado', statusRevision: 4, deletedAt: Date.now() }),
  );
  await expect(
    f.campus.mutation(api.calendars.restoreCalendar, { id, version: 2 }),
  ).rejects.toThrow(/Atualize a lixeira/);
  await f.campus.mutation(api.calendars.restoreCalendar, { id, version: 1 });
  expect(await calendarStatus(f.campus, id)).toMatchObject({
    status: 'rascunho',
    statusRevision: 5,
  });
});

test('a suggestion sent without an assessment is saved as pending, and a decision stays', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await act(f.campus, id, 'submit');
  const support = await f.reviewer.query(api.reviews.review, { id });
  const [assessed, suggested] = reviewCriteriaFor(2027).map((criterion) => criterion.id);
  await f.reviewer.mutation(api.reviews.assumeReview, { id: id, expectedAssigneeId: null });
  await f.reviewer.mutation(api.reviews.saveReview, {
    id,
    body: {
      schemaVersion: 7 as const,
      revision: 0,
      calendarVersion: support.calendar.version,
      catalogueRevision: support.catalogueRevision,
      baseIdentity: support.baseIdentity,
      rulesetVersion: support.rulesetVersion,
      conclusion: support.initialConclusion,
      submissionId: support.submission?.id,
      entries: reviewCriteriaFor(2027).map((criterion) => ({
        id: criterion.id,
        status: 'ATENDIDO' as const,
        notes: 'Observação preservada.',
        reviewed: criterion.id === assessed,
      })),
    },
  });
  const saved = await f.reviewer.query(api.reviews.review, { id });
  const entry = (criterion: string) => saved.review!.entries.find((e) => e.id === criterion)!;
  expect(entry(assessed)).toMatchObject({ status: 'ATENDIDO', reviewed: true });
  expect(entry(suggested)).toMatchObject({
    status: 'PENDENTE',
    reviewed: false,
    notes: 'Observação preservada.',
  });
});

const unmet = (notes: Record<string, string>) => (id: string) =>
  id in notes ? { status: 'NAO_ATENDIDO' as const, notes: notes[id] } : undefined;

test('a return copies the unmet criteria of the saved parecer, and the campus reads only their names and observations', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, {
    entry: (criterion) =>
      criterion === 'VI'
        ? { status: 'NAO_ATENDIDO', notes: '  Falta o prazo de aproveitamento.  ' }
        : criterion === 'minutes'
          ? { status: 'NAO_ATENDIDO' }
          : undefined,
  });
  // The client states only the note: a list in the request does not reach the mutation.
  const { status, statusRevision } = await calendarStatus(f.campus, id);
  await expect(
    f.reviewer.mutation(api.calendars.transitionCalendar, {
      id,
      from: status,
      statusRevision,
      action: 'return',
      note: 'Ajuste.',
      returnedCriteria: [{ criterionId: 'forged', title: 'Forjado' }],
    } as never),
  ).rejects.toThrow(/returnedCriteria/);
  await expect(act(f.campus, id, 'return', { note: 'Ajuste.' })).rejects.toThrow(/não permitida/);
  await expect(act(f.otherCampus, id, 'return', { note: 'Ajuste.' }, f.campus)).rejects.toThrow();

  await act(f.reviewer, id, 'return', { note: 'Ajuste.' });
  const [stored] = await f.submissions(id);
  const expected = [
    { criterionId: 'minutes', title: 'Atas do CGPC e do Codic', status: 'NAO_ATENDIDO' },
    {
      criterionId: 'VI',
      title: 'Aproveitamento e certificação',
      status: 'NAO_ATENDIDO',
      note: 'Falta o prazo de aproveitamento.',
    },
  ];
  expect(stored.decisions[0].returnedCriteria).toEqual(expected);
  // Authorship comes from the session, as for every decision.
  expect(stored.decisions[0].by.name).toBe('Parecerista');

  const campusRead = await calendarStatus(f.campus, id);
  expect(campusRead.record.lastReturn).toEqual({
    submissionId: stored._id,
    sequence: 1,
    at: expect.any(String),
    note: 'Ajuste.',
    returnedCriteria: expected,
  });
  const history = await f.campus.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(history.page[0].decisions[0]).toEqual({
    action: 'returned',
    at: expect.any(String),
    note: 'Ajuste.',
    returnedCriteria: expected,
  });
  // The copy is what the campus gets: the parecer stays closed to it, and to other campuses too.
  await expect(f.campus.query(api.reviews.review, { id })).rejects.toThrow(/exclusivo/);
  // Another campus follows the calendar itself, not its submission, return, review or authors.
  const foreign = await f.otherCampus.query(api.calendars.calendar, { id });
  expect(campusRead.record).toMatchObject({
    submission: expect.any(Object),
    createdByName: expect.any(String),
    readiness: { humanReview: expect.any(Object), ready: false },
  });
  expect(foreign).toMatchObject({ id, status: 'devolvido', submission: null, lastReturn: null });
  expect(foreign.createdByName).toBeUndefined();
  expect(foreign.updatedByName).toBeUndefined();
  expect(foreign.readiness).toEqual({
    issues: expect.any(Array),
    warnings: expect.any(Array),
    officialApproval: false,
  });
  // What only the review resolves tells how the parecer is going: the owner sees it, not others.
  const fromReview = (issues: readonly string[]) =>
    issues.filter((issue) =>
      /revisão desta versão|norma vigente aplicável|aguardando avaliação/.test(issue),
    );
  expect(fromReview(campusRead.record.readiness.issues)).not.toEqual([]);
  expect(fromReview(foreign.readiness.issues)).toEqual([]);
  await expect(
    f.otherCampus.query(api.calendars.calendarSubmissions, {
      id,
      paginationOpts: { numItems: 10, cursor: null },
    }),
  ).rejects.toThrow();

  const reviewerRead = await calendarStatus(f.reviewer, id);
  expect(reviewerRead.record.lastReturn).toMatchObject({
    by: 'Parecerista',
    returnedCriteria: expected,
  });
  const reviewerHistory = await f.reviewer.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(reviewerHistory.page[0].decisions[0]).toMatchObject({
    by: { name: 'Parecerista' },
    reviewRevision: 1,
    returnedCriteria: expected,
  });
});

test('the list of a return stays with the draft restored from it', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, { entry: unmet({ VI: 'Falta o prazo.' }) });
  await act(f.reviewer, id, 'return', { note: 'Ajuste.' });
  const { record } = await calendarStatus(f.campus, id);
  await f.campus.mutation(api.calendars.deleteCalendar, { id, version: record.version });
  await f.campus.mutation(api.calendars.restoreCalendar, { id, version: record.version });
  const restored = await calendarStatus(f.campus, id);
  expect(restored.status).toBe('rascunho');
  expect(restored.record.lastReturn?.returnedCriteria).toEqual([
    {
      criterionId: 'VI',
      title: 'Aproveitamento e certificação',
      status: 'NAO_ATENDIDO',
      note: 'Falta o prazo.',
    },
  ]);
});

test('a return carries no list without an assessment of this round', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  // With no criterion to say what to adjust, only the note can.
  await expect(act(f.reviewer, id, 'return', {})).rejects.toThrow(/Descreva o que o campus/);
  await act(f.reviewer, id, 'return', { note: 'Sem parecer salvo.' });
  const withoutReview = await calendarStatus(f.campus, id);
  expect(withoutReview.record.lastReturn).not.toHaveProperty('returnedCriteria');
  expect((await f.submissions(id))[0].decisions[0]).not.toHaveProperty('returnedCriteria');

  // A suggestion saved without an assessment and without notes is not a finding; observations on
  // pending or met criteria ARE carried to the campus.
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, {
    entry: (criterion) =>
      criterion === 'VI' ? { status: 'NAO_ATENDIDO', notes: '', reviewed: false } : undefined,
  });
  await act(f.reviewer, id, 'return', { note: 'Só a sugestão.' });
  expect((await f.submissions(id))[1].decisions[0]).not.toHaveProperty('returnedCriteria');

  // A parecer of the previous round is not inherited.
  await act(f.campus, id, 'submit');
  await confirmReview(f.reviewer, id);
  await saveReview(f.reviewer, id, { entry: unmet({ VI: 'Falta o prazo.' }) });
  // The unmet criteria say what to adjust, so the return needs no note of its own.
  await act(f.reviewer, id, 'return', {});
  expect((await calendarStatus(f.campus, id)).record.lastReturn?.note).toBe('');
  await act(f.campus, id, 'submit');
  await act(f.reviewer, id, 'return', { note: 'Rodada sem parecer.' });
  const rounds = await f.submissions(id);
  expect(rounds[2].decisions[0].returnedCriteria).toHaveLength(1);
  expect(rounds[3].decisions[0]).not.toHaveProperty('returnedCriteria');
});

test('a return carries observations written on pending and met criteria alongside unmet ones', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, {
    entry: (criterion) =>
      criterion === 'VI'
        ? { status: 'NAO_ATENDIDO', notes: 'Falta o prazo.', reviewed: true }
        : criterion === 'annual'
          ? { status: 'PENDENTE', notes: 'Confirmar atividades nos sábados.', reviewed: false }
          : criterion === 'minutes'
            ? { status: 'ATENDIDO', notes: 'Ata aprovada com ressalvas.', reviewed: true }
            : undefined,
  });
  await act(f.reviewer, id, 'return', {});
  const { record } = await calendarStatus(f.campus, id);
  expect(record.lastReturn?.returnedCriteria).toEqual([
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
});

test('a return with only a clarification observation and no general note is accepted', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, {
    entry: (criterion) =>
      criterion === 'annual'
        ? { status: 'PENDENTE', notes: 'Esclarecer sábado letivo.', reviewed: false }
        : undefined,
  });
  await act(f.reviewer, id, 'return', {});
  const { record } = await calendarStatus(f.campus, id);
  expect(record.lastReturn?.note).toBe('');
  expect(record.lastReturn?.returnedCriteria).toEqual([
    {
      criterionId: 'annual',
      title: 'Dias letivos anuais',
      status: 'PENDENTE',
      note: 'Esclarecer sábado letivo.',
    },
  ]);
});

test('a return recorded before the list keeps showing only its note', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id, { entry: unmet({ VI: 'Falta o prazo.' }) });
  await act(f.reviewer, id, 'return', { note: 'Devolução antiga.' });
  const [stored] = await f.submissions(id);
  const { returnedCriteria: _dropped, ...older } = stored.decisions[0];
  await f.client.run((ctx) => ctx.db.patch(stored._id, { decisions: [older] }));
  const { record } = await calendarStatus(f.campus, id);
  expect(record.lastReturn).toEqual({
    submissionId: stored._id,
    sequence: 1,
    at: expect.any(String),
    note: 'Devolução antiga.',
  });
});

test('a return is refused whole when its criteria do not fit, never cut', async () => {
  const f = await fixture();
  const id = await f.create();
  await act(f.campus, id, 'submit');
  // Within the limit of each observation, but over the limit of the list: 2 bytes per character.
  await saveReview(f.reviewer, id, {
    entry: () => ({ status: 'NAO_ATENDIDO', notes: 'ç'.repeat(2000) }),
  });
  await expect(act(f.reviewer, id, 'return', { note: 'Ajuste.' })).rejects.toThrow(
    /Encurte-as no parecer/,
  );
  expect((await calendarStatus(f.reviewer, id)).status).toBe('em_revisao');
  expect((await f.submissions(id))[0].decisions).toEqual([]);
  // A list that fits is refused too when the submission has no room left for it.
  await saveReview(f.reviewer, id, { entry: unmet({ VI: 'Falta o prazo.' }) });
  const [stored] = await f.submissions(id);
  await f.client.run((ctx) => ctx.db.patch(stored._id, { campusName: 'c'.repeat(1000 * 1024) }));
  await expect(act(f.reviewer, id, 'return', { note: 'Ajuste.' })).rejects.toThrow(
    /Encurte-as no parecer/,
  );
  await f.client.run((ctx) => ctx.db.patch(stored._id, { campusName: stored.campusName }));
  await act(f.reviewer, id, 'return', { note: 'Ajuste.' });
  expect((await calendarStatus(f.campus, id)).record.lastReturn?.returnedCriteria).toHaveLength(1);
});

/** Changes the SEI process from the number stored now, as a panel opened at this moment would. */
async function changeSei(
  f: Awaited<ReturnType<typeof fixture>>,
  client: (typeof f)['campus'],
  id: Id<'calendars'>,
  seiProcess: string,
) {
  const expected = await f.client.run(async (ctx) => {
    const row = (await ctx.db.get(id))!;
    const campusYear = await ctx.db
      .query('campusYears')
      .withIndex('by_campusId_and_year', (q) => q.eq('campusId', row.campusId).eq('year', row.year))
      .unique();
    return campusYear?.seiProcess ?? '';
  });
  return client.mutation(api.calendars.updateCalendarSei, {
    id,
    expected,
    seiProcess,
  });
}

const seiChanges = (f: Awaited<ReturnType<typeof fixture>>, id: Id<'calendars'>) =>
  f.client.run((ctx) =>
    ctx.db
      .query('audit')
      .withIndex('by_calendarId_and_action_and_at', (q) =>
        q.eq('calendarId', id).eq('action', 'UPDATE_CALENDAR_SEI'),
      )
      .collect(),
  );

test('the campus informs the SEI process at creation or later, outside the submitted content', async () => {
  const f = await fixture();
  const body = {
    campusId: f.ids.campuses.a,
    year: 2027,
    offers: [{ kind: 'integrado' as const, organization: 'anual' as const }],
  };
  const informed = await f.campus.mutation(api.calendars.createCalendar, {
    body: { ...body, label: 'Com processo', seiProcess: ' 23411.000002/2027-12 ' },
  });
  expect(informed.seiProcess).toBe('23411.000002/2027-12');
  await expect(
    f.campus.mutation(api.calendars.createCalendar, {
      body: { ...body, label: 'Processo inválido', seiProcess: '23411/2027' },
    }),
  ).rejects.toThrow(/formato 00000\.000000\/0000-00/);

  const id = await f.create(['integrado'], { ready: true });
  const before = (await calendarStatus(f.campus, id)).record;
  expect(before.seiProcess).toBe('23411.000002/2027-12');
  await changeSei(f, f.campus, id, sei);
  const after = (await calendarStatus(f.campus, id)).record;
  expect(after.seiProcess).toBe(sei);
  // Neither a new content version nor a change of "Última alteração".
  expect(after.version).toBe(before.version);
  expect(after.updatedAt).toBe(before.updatedAt);
  expect((await seiChanges(f, id)).map((row) => row.details)).toEqual([sei]);
  await changeSei(f, f.campus, id, sei);
  expect(await seiChanges(f, id), 'an unchanged number writes nothing').toHaveLength(1);
  await expect(changeSei(f, f.otherCampus, id, '23411.000003/2027-13')).rejects.toThrow(
    'Registro não encontrado',
  );
  // Reviewers share the campus/year SEI rule and may update it before publication.
  await changeSei(f, f.reviewer, id, '23411.000003/2027-13');
  expect((await calendarStatus(f.campus, id)).record.seiProcess).toBe('23411.000003/2027-13');

  // Submitted, the campus and the reviewers still change it, and the parecer reads it.
  await act(f.campus, id, 'submit');
  await changeSei(f, f.campus, id, '23411.000003/2027-13');
  await saveReview(f.reviewer, id);
  await changeSei(f, f.reviewer, id, '23411.000004/2027-14');
  expect((await f.reviewer.query(api.reviews.review, { id })).calendar.seiProcess).toBe(
    '23411.000004/2027-14',
  );
  expect((await f.reviewer.query(api.reviews.exportReview, { id, revision: 1 })).text).toContain(
    '23411.000004/2027-14',
  );
  await expect(
    f.campus.mutation(api.calendars.updateCalendarSei, {
      id,
      expected: '23411.000003/2027-13',
      seiProcess: '23411.000005/2027-15',
    }),
  ).rejects.toThrow(/alterado em outra sessão/);
  // Optional until the publication: the campus may clear it.
  await changeSei(f, f.campus, id, '');
  const cleared = await calendarStatus(f.campus, id);
  expect(cleared.status).toBe('em_revisao');
  expect(cleared.record.seiProcess).toBeUndefined();
  expect((await seiChanges(f, id)).at(-1)?.details).toBe('');
  expect((await f.admin.query(api.calendars.replacementPreview, { id })).seiProcess).toBe('');
});

test('a published SEI process is corrected only by the administration, never cleared, and passes to a new version', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await publish(f, id);
  await expect(changeSei(f, f.campus, id, '23411.000002/2027-12')).rejects.toThrow(
    /só a administração corrige/,
  );
  await expect(changeSei(f, f.reviewer, id, '23411.000002/2027-12')).rejects.toThrow(
    /só a administração corrige/,
  );
  await expect(changeSei(f, f.admin, id, '')).rejects.toThrow(/mantém o processo SEI/);
  await changeSei(f, f.admin, id, '23411.000002/2027-12');
  expect((await calendarStatus(f.campus, id)).record.seiProcess).toBe('23411.000002/2027-12');
  const version = await f.campus.mutation(api.calendars.createCalendarVersion, { id });
  expect(version.status).toBe('rascunho');
  expect(version.seiProcess).toBe('23411.000002/2027-12');
});

test('only the administration unpublishes a calendar, requiring a note, clearing frozen publication, and allowing return or direct republish', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true, label: 'Técnico' });
  await publish(f, id);

  await expect(act(f.campus, id, 'unpublish', { note: 'Corrigir oferta' })).rejects.toThrow(
    /ação não permitida/,
  );
  await expect(act(f.reviewer, id, 'unpublish', { note: 'Corrigir oferta' })).rejects.toThrow(
    /ação não permitida/,
  );
  await expect(act(f.admin, id, 'unpublish', { note: '   ' })).rejects.toThrow(
    /Informe o motivo para despublicar/,
  );

  await act(f.admin, id, 'unpublish', { note: 'Corrigir descrição da oferta' });
  const unpublished = await calendarStatus(f.admin, id);
  expect(unpublished.status).toBe('revisado');
  expect(unpublished.record.seiProcess).toBe(sei);
  expect(unpublished.record.submission?.outcome).toBe('unpublished');

  const stored = await f.client.run(async (ctx) => {
    const row = await ctx.db.get(id);
    const content = await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique();
    const audit = await ctx.db
      .query('audit')
      .withIndex('by_calendarId_and_at', (q) => q.eq('calendarId', id))
      .collect();
    return { row, content, audit };
  });
  expect(stored.row?.publishedAt).toBeUndefined();
  expect(stored.row?.publishedBy).toBeUndefined();
  expect(stored.row?.publishedSubmissionId).toBeUndefined();
  expect(stored.content?.publication).toBeUndefined();
  expect(stored.audit.at(-1)).toMatchObject({
    action: 'UNPUBLISH_CALENDAR',
    details: 'Corrigir descrição da oferta',
  });
  // Campus sees the administrative unpublish decision, including its author and note.
  const campusSubmissions = await f.campus.query(api.calendars.calendarSubmissions, {
    id,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(campusSubmissions.page[0]?.decisions.at(-1)).toMatchObject({
    action: 'unpublished',
    note: 'Corrigir descrição da oferta',
    by: { name: 'Admin' },
  });

  // Direct republish from revisado works without re-submitting when only the SEI changed.
  const correctedSei = '23411.000009/2027-99';
  await act(f.admin, id, 'publish', { sei: correctedSei });
  expect((await calendarStatus(f.admin, id)).record).toMatchObject({
    status: 'vigente',
    seiProcess: correctedSei,
  });

  // Unpublish -> return -> edit offer label -> submit -> review -> conclude -> publish.
  await act(f.admin, id, 'unpublish', { note: 'Ajustar nome da oferta' });
  await act(f.admin, id, 'return', { note: 'Ajustar nome da oferta' });
  const editable = await calendarStatus(f.admin, id);
  const nextState = {
    ...editable.record.state,
    offers: editable.record.state.offers.map((offer) => ({
      ...offer,
      label: 'Técnico Integrado em Informática',
    })),
  };
  await f.admin.mutation(api.calendars.saveCalendar, {
    id,
    body: {
      version: editable.record.version,
      catalogueRevision: editable.record.currentCatalogueRevision,
      state: nextState,
    },
  });
  await act(f.admin, id, 'submit');
  await saveReview(f.reviewer, id);
  await act(f.reviewer, id, 'conclude', { reassessed: true });
  await act(f.admin, id, 'publish', { sei: correctedSei });
  const republished = await calendarStatus(f.admin, id);
  expect(republished.status).toBe('vigente');
  expect(republished.record.state.offers[0]?.label).toBe('Técnico Integrado em Informática');

  // Unpublishing unfreezes the base: a catalogue change made while published takes effect again.
  await f.admin.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 1,
      name: 'Feriado pós-publicação',
      active: true,
      start: '2027-04-21',
      end: '2027-04-21',
      effect: 'exclude',
      category: 'feriado',
      evidence: 'Lei',
      modalities: ['integrado'],
    },
  });
  await act(f.admin, id, 'unpublish', { note: 'Incorporar mudança na base' });
  const unfrozen = await calendarStatus(f.admin, id);
  expect(unfrozen.record.institutionalEvents.some((e) => e.name === 'Feriado pós-publicação')).toBe(
    true,
  );
  expect((await f.reviewer.query(api.reviews.review, { id })).stale).toBe(true);
  await expect(act(f.admin, id, 'publish', { sei: correctedSei })).rejects.toThrow(
    /eventos da base institucional mudaram/,
  );
});

test('unpublish refuses a live derived version, detaches a trashed one and clears stale supersededBy pointers', async () => {
  const f = await fixture();
  const first = await f.create(['integrado'], { ready: true, label: 'Primeira' });
  await publish(f, first);
  const second = await f.create(['integrado'], { ready: true, label: 'Segunda' });
  await act(f.campus, second, 'submit');
  await saveReview(f.reviewer, second);
  await act(f.reviewer, second, 'conclude');
  await act(f.admin, second, 'publish', { sei, replaces: [first] });
  const archivedFirst = await calendarStatus(f.admin, first);
  expect(archivedFirst.status).toBe('arquivado');
  expect(archivedFirst.record.supersededByName).toContain('Segunda');

  // While second is in force, first cannot be reinstated.
  await expect(act(f.admin, first, 'reinstate')).rejects.toThrow(/está vigente no lugar/);

  // Unpublishing second leaves first archived without a stale supersededBy, and allows reinstating it.
  await act(f.admin, second, 'unpublish', { note: 'Publicação antecipada' });
  const detachedFirst = await calendarStatus(f.admin, first);
  expect(detachedFirst.status).toBe('arquivado');
  expect(detachedFirst.record.supersededByName).toBeUndefined();
  await act(f.admin, first, 'reinstate');
  expect((await calendarStatus(f.admin, first)).status).toBe('vigente');

  // Once a new version is derived from a published calendar, unpublishing it is refused.
  const derived = await f.campus.mutation(api.calendars.createCalendarVersion, { id: first });
  await expect(act(f.admin, first, 'unpublish', { note: 'Tentar despublicar' })).rejects.toThrow(
    /criado como nova versão deste calendário/,
  );

  // Moving the derived draft to the trash unblocks unpublish and detaches it if restored later.
  await f.campus.mutation(api.calendars.deleteCalendar, {
    id: derived.id,
    version: derived.version,
  });
  await act(f.admin, first, 'unpublish', { note: 'Versão descartada pelo campus' });
  await f.campus.mutation(api.calendars.restoreCalendar, {
    id: derived.id,
    version: derived.version,
  });
  const restored = await f.client.run((ctx) => ctx.db.get(derived.id));
  expect(restored?.derivedFrom).toBeUndefined();
});

test('the conclusion remains editable in revisado for any reviewer or admin, locks on publication and reopens on unpublish', async () => {
  const f = await fixture();
  const id = await f.create(['integrado'], { ready: true });
  await act(f.campus, id, 'submit');
  await saveReview(f.reviewer, id);
  const beforeConclude = await f.reviewer.query(api.reviews.review, { id });

  // Isolated conclusion edits are reserved for `revisado`; while under review, saveReview owns edits.
  await expect(
    f.reviewer.mutation(api.reviews.saveReviewConclusion, {
      id,
      revision: beforeConclude.review!.revision,
      conclusion: 'Ajuste prematuro.',
    }),
  ).rejects.toThrow(/enquanto o calendário está revisado/);

  await act(f.reviewer, id, 'conclude');
  const concluded = await f.reviewer.query(api.reviews.review, { id });
  expect(concluded.status).toBe('revisado');
  const revAtConclude = concluded.review!.revision;

  // Criteria remain locked in `revisado` (saveReview is refused), and CAMPUS cannot edit conclusions.
  await expect(saveReview(f.reviewer, id)).rejects.toThrow(/enviado ou em revisão/);
  await expect(
    f.campus.mutation(api.reviews.saveReviewConclusion, {
      id,
      revision: revAtConclude,
      conclusion: 'Tentativa do campus.',
    }),
  ).rejects.toThrow(/Acesso exclusivo/);

  // Another actor (ADMIN, not the original assignee) can refine the conclusion in `revisado`.
  const edited = await f.admin.mutation(api.reviews.saveReviewConclusion, {
    id,
    revision: revAtConclude,
    conclusion: 'Ajuste final para instrução no SEI.',
  });
  expect(edited.revision).toBe(revAtConclude + 1);

  // The previous revision recorded at conclude remains archived in `reviewVersions`.
  const submissionAtConclude = (await f.submissions(id))[0]!;
  const archivedAtConclude = await f.reviewer.query(api.reviews.submissionReview, {
    id,
    submissionId: submissionAtConclude._id,
    revision: revAtConclude,
  });
  expect(archivedAtConclude.revision).toBe(revAtConclude);
  expect(archivedAtConclude.conclusion).not.toContain('Ajuste final para instrução no SEI.');

  // Optimistic conflict refuses stale revisions.
  await expect(
    f.reviewer.mutation(api.reviews.saveReviewConclusion, {
      id,
      revision: revAtConclude,
      conclusion: 'Edição concorrente.',
    }),
  ).rejects.toThrow(/Outro revisor atualizou/);

  const afterEdit = await f.reviewer.query(api.reviews.review, { id });
  expect(afterEdit.review!.entries).toEqual(concluded.review!.entries);
  expect(afterEdit.review!.conclusion).toContain('Ajuste final para instrução no SEI.');
  const exported = await f.reviewer.query(api.reviews.exportReview, {
    id,
    revision: edited.revision,
  });
  expect(exported.text).toContain('Ajuste final para instrução no SEI.');

  // Publication records the updated review revision and freezes conclusion editing.
  await act(f.admin, id, 'publish', { sei });
  const submissions = await f.submissions(id);
  expect(submissions[0]?.decisions.findLast((d) => d.action === 'published')?.reviewRevision).toBe(
    edited.revision,
  );
  await expect(
    f.admin.mutation(api.reviews.saveReviewConclusion, {
      id,
      revision: edited.revision,
      conclusion: 'Edição pós-publicação.',
    }),
  ).rejects.toThrow(/enquanto o calendário está revisado/);

  // Unpublishing returns the calendar to `revisado`, allowing conclusion edits again while current.
  await act(f.admin, id, 'unpublish', { note: 'Ajustar texto do parecer no SEI' });
  const afterUnpublish = await f.reviewer.mutation(api.reviews.saveReviewConclusion, {
    id,
    revision: edited.revision,
    conclusion: 'Texto ajustado após despublicação.',
  });
  expect(afterUnpublish.revision).toBe(edited.revision + 1);

  // A base change that makes the parecer stale in `revisado` blocks conclusion edits until reopened.
  await f.admin.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 1,
      name: 'Feriado em revisado',
      active: true,
      start: '2027-04-21',
      end: '2027-04-21',
      effect: 'exclude',
      category: 'feriado',
      evidence: 'Lei',
      modalities: ['integrado'],
    },
  });
  await expect(
    f.reviewer.mutation(api.reviews.saveReviewConclusion, {
      id,
      revision: afterUnpublish.revision,
      conclusion: 'Edição sobre parecer desatualizado.',
    }),
  ).rejects.toThrow(/parecer está desatualizado/);
  await expect(
    f.reviewer.query(api.reviews.exportReview, {
      id,
      revision: afterUnpublish.revision,
    }),
  ).rejects.toThrow(/Reabra a revisão e reavalie os critérios antes de exportar/);
});
