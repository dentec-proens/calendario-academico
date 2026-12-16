import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { expect, test } from 'vitest';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, confirmReview, readyContent, saveReview } from '../helpers/lifecycle.ts';

async function fixture() {
  const f = await createNativeFixture();
  const { userId, identity } = await f.client.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      name: 'Ana',
      email: 'ana@ifpr.edu.br',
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
  const campus = f.asClient('campus-a');
  const ana = f.client.withIdentity(identity);
  let created = 0;
  /**
   * A calendar whose first round Ana assessed and returned, sent again: her parecer answers the
   * earlier submission.
   */
  const resubmitted = async () => {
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
    await act(campus, id, 'submit');
    await saveReview(ana, id);
    await act(ana, id, 'return', { note: 'Ajuste a semana letiva.' });
    await act(campus, id, 'submit');
    return id;
  };
  return { ...f, campus, ana, anaId: userId, resubmitted };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
const support = (f: Fixture, id: Id<'calendars'>) => f.ana.query(api.reviews.review, { id });
const confirm = (f: Fixture, id: Id<'calendars'>) => confirmReview(f.ana, id);
const lastDecision = (f: Fixture, id: Id<'calendars'>) =>
  f.client.run(async (ctx) => {
    const row = await ctx.db.get(id);
    const submissions = await ctx.db
      .query('calendarSubmissions')
      .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
      .collect();
    return { status: row!.status, decision: submissions.at(-1)!.decisions.at(-1) };
  });
const unmetFirst = (criterion: string) =>
  criterion === 'I' ? { status: 'NAO_ATENDIDO' as const, notes: 'Falta a data.' } : undefined;

test('an outdated parecer is saved without confirmation, and counts only once confirmed', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  expect((await support(f, id)).stale).toBe(true);
  const { revision } = await saveReview(f.ana, id, { entry: unmetFirst });
  expect(revision).toBe(2);
  const saved = await support(f, id);
  // The work is kept, but it still answers the earlier round.
  expect(saved.review?.entries.find((entry) => entry.id === 'I')?.notes).toBe('Falta a data.');
  expect(saved.review?.submissionId).not.toBe(saved.submission?.id);
  expect(saved.stale).toBe(true);
  expect(saved.status).toBe('em_revisao');
  await expect(f.ana.query(api.reviews.exportReview, { id, revision: 2 })).rejects.toThrow(
    /desatualizado/,
  );
  // Saving again keeps it as it is, without a confirmation.
  expect((await saveReview(f.ana, id)).revision).toBe(3);
  // Saving changes nothing there: only the confirmation does.
  await expect(act(f.ana, id, 'conclude')).rejects.toThrow(
    /situação anterior do calendário: confirme a reavaliação/,
  );

  expect(await confirm(f, id)).toEqual({ revision: 4 });
  const confirmed = await support(f, id);
  expect(confirmed.stale).toBe(false);
  expect(confirmed.review?.submissionId).toBe(confirmed.submission?.id);
  await f.ana.query(api.reviews.exportReview, { id, revision: 4 });
  await act(f.ana, id, 'conclude');
  expect(await lastDecision(f, id)).toMatchObject({
    status: 'revisado',
    decision: { action: 'concluded', reviewRevision: 4 },
  });
});

test('a confirmation states what the reviewer saw and is the holder’s', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  const opened = await support(f, id);
  const seen = {
    id,
    revision: opened.review!.revision,
    submissionId: opened.submission!.id,
    calendarVersion: opened.calendar.version,
    baseIdentity: opened.baseIdentity,
  };
  const confirmSeen = (changes: Partial<typeof seen>) =>
    f.ana.mutation(api.reviews.confirmReviewReassessment, { ...seen, ...changes });
  const earlier = opened.review!.submissionId!;
  await expect(confirmSeen({ calendarVersion: seen.calendarVersion - 1 })).rejects.toThrow(
    /O calendário ou a base mudou/,
  );
  await expect(confirmSeen({ baseIdentity: 'outra' })).rejects.toThrow(
    /O calendário ou a base mudou/,
  );
  await expect(confirmSeen({ submissionId: earlier })).rejects.toThrow(/reenviado ou recolhido/);
  await expect(confirmSeen({ revision: seen.revision - 1 })).rejects.toThrow(
    /Outro revisor atualizou/,
  );
  // Nothing is confirmed once the parecer can no longer change.
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'revisado' }));
  await expect(confirmSeen({})).rejects.toThrow(/enviado ou em revisão/);
  await f.client.run((ctx) => ctx.db.patch(id, { status: 'enviado' }));
  expect((await support(f, id)).review?.revision).toBe(seen.revision);
  await f.client.run(async (ctx) => {
    const other = await ctx.db.insert('users', {
      name: 'Bruno',
      email: 'bruno@ifpr.edu.br',
      role: 'PARECERISTA',
      active: true,
      loginMethod: 'local',
    });
    await ctx.db.patch(id, { assignee: { id: other, name: 'Bruno', at: Date.now() } });
  });
  await expect(confirm(f, id)).rejects.toThrow(/Bruno assumiu este parecer/);
  // Nor is a parecer nobody holds confirmed before it is assumed.
  await f.client.run((ctx) => ctx.db.patch(id, { assignee: undefined }));
  await expect(confirm(f, id)).rejects.toThrow(/sem responsável/);
});

test('a decision confirms the reassessment only for the holder', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  // The save starts the review of the new submission, which the decisions act on.
  await saveReview(f.ana, id);
  await f.ana.mutation(api.reviews.releaseReview, { id });
  await expect(act(f.ana, id, 'conclude', { reassessed: true })).rejects.toThrow(/sem responsável/);
  await expect(act(f.ana, id, 'return', { note: 'Ajuste.', reassessed: true })).rejects.toThrow(
    /sem responsável/,
  );
  // A return that confirms nothing does not depend on the holder.
  await act(f.ana, id, 'return', { note: 'Ajuste.' });
});

test('concluding with the reassessment stamps the parecer in the same decision', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  await saveReview(f.ana, id);
  // A refused conclusion confirms nothing.
  await saveReview(f.ana, id, { entry: unmetFirst });
  await expect(act(f.ana, id, 'conclude', { reassessed: true })).rejects.toThrow(/não atendido/);
  expect((await support(f, id)).review?.revision).toBe(3);
  await saveReview(f.ana, id);
  // The confirmation is of the revision the reviewer saw.
  await expect(act(f.ana, id, 'conclude', { reassessed: true, reviewRevision: 3 })).rejects.toThrow(
    /O parecer mudou em outra sessão/,
  );
  await act(f.ana, id, 'conclude', { reassessed: true, reviewRevision: 4 });
  expect(await lastDecision(f, id)).toMatchObject({
    status: 'revisado',
    decision: { action: 'concluded', reviewRevision: 5 },
  });
});

test('a return carries the unmet criteria of an earlier parecer only once reassessed', async () => {
  const f = await fixture();
  const unconfirmed = await f.resubmitted();
  await saveReview(f.ana, unconfirmed, { entry: unmetFirst });
  await act(f.ana, unconfirmed, 'return', { note: 'Ajuste.' });
  const without = (await lastDecision(f, unconfirmed)).decision;
  expect(without).toMatchObject({ action: 'returned', note: 'Ajuste.' });
  expect(without?.returnedCriteria).toBeUndefined();
  expect(without?.reviewRevision).toBeUndefined();

  const reassessed = await f.resubmitted();
  await saveReview(f.ana, reassessed, { entry: unmetFirst });
  await act(f.ana, reassessed, 'return', { note: 'Ajuste.', reassessed: true });
  expect((await lastDecision(f, reassessed)).decision).toMatchObject({
    action: 'returned',
    reviewRevision: 3,
    returnedCriteria: [{ criterionId: 'I', note: 'Falta a data.' }],
  });
});

test('new rules join the criteria they reopen to those the parecer still carries', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  await confirm(f, id);
  const previous = { id: 'I', status: 'ATENDIDO' as const, notes: 'Antes.', reviewed: true };
  await f.client.run(async (ctx) => {
    const row = await ctx.db
      .query('reviews')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique();
    await ctx.db.patch(row!._id, {
      rulesetVersion: 'consup-292-2027-v18',
      entries: row!.entries.map((entry) =>
        entry.id === 'I' ? { ...entry, status: 'PENDENTE' as const, reviewed: false } : entry,
      ),
      reassessment: {
        reopened: ['I'],
        rulesetVersion: 'consup-292-2027-v17',
        previous: [{ ...previous, rulesetVersion: 'consup-292-2027-v17' }],
      },
    });
  });
  // v19 reopens course withdrawal and cancellation (VII) and v20 reopens diary closure (XI); "I"
  // is still to reassess.
  expect((await support(f, id)).reopenedCriteria).toEqual(['VII', 'XI']);
  await saveReview(f.ana, id, {
    entry: (criterion) =>
      criterion === 'I' || criterion === 'VII'
        ? { status: 'ATENDIDO', reviewed: false }
        : undefined,
  });
  const reopened = await support(f, id);
  expect(reopened.review?.reassessment).toEqual({
    reopened: ['I', 'VII', 'XI'],
    rulesetVersion: 'consup-292-2027-v17',
    previous: [
      { ...previous, rulesetVersion: 'consup-292-2027-v17' },
      {
        id: 'VII',
        status: 'ATENDIDO',
        notes: '',
        reviewed: true,
        rulesetVersion: 'consup-292-2027-v18',
      },
      {
        id: 'XI',
        status: 'ATENDIDO',
        notes: '',
        reviewed: true,
        rulesetVersion: 'consup-292-2027-v18',
      },
    ],
  });
  const { page } = await f.ana.query(api.reviews.reviewQueue, {
    status: 'em_revisao',
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(page.find((item) => item.id === id)?.review?.reopened).toBe(2);
  // On a new submission, the confirmation keeps only what is still to reassess.
  await saveReview(f.ana, id, {
    entry: (criterion) =>
      criterion === 'VII' ? { status: 'ATENDIDO', reviewed: false } : undefined,
  });
  await act(f.ana, id, 'return', { note: 'Ajuste.' });
  await act(f.campus, id, 'submit');
  await confirm(f, id);
  expect((await support(f, id)).review?.reassessment).toEqual({
    reopened: ['VII'],
    rulesetVersion: 'consup-292-2027-v17',
    previous: [
      {
        id: 'VII',
        status: 'ATENDIDO',
        notes: '',
        reviewed: true,
        rulesetVersion: 'consup-292-2027-v18',
      },
    ],
  });
  // Once nothing is left, the next submission's confirmation leaves it behind.
  await saveReview(f.ana, id);
  await act(f.ana, id, 'return', { note: 'Ajuste.' });
  await act(f.campus, id, 'submit');
  await confirm(f, id);
  expect((await support(f, id)).review?.reassessment).toBeUndefined();
});

test('a tab opened before the confirmation existed still confirms by saving', async () => {
  const f = await fixture();
  const id = await f.resubmitted();
  const { revision } = await saveReview(f.ana, id, { acknowledgeStale: true });
  const saved = await support(f, id);
  expect(saved.stale).toBe(false);
  expect(saved.review?.submissionId).toBe(saved.submission?.id);
  await f.ana.query(api.reviews.exportReview, { id, revision });
});
