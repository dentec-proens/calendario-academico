import { calendarRecordDates, calendarSaveDates } from '../../web/shared/convex/calendar-dates.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { api } from '../../convex/_generated/api.js';
import { rulesetVersion } from '../../src/domain/policies/registry.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, saveReview, seedCourses } from '../helpers/lifecycle.ts';
import { seedSubmittable } from '../helpers/required-vacations.ts';
import type { Id } from '../../convex/_generated/dataModel';

const previousRules = 'consup-292-2027-v6';

async function newDraft() {
  const fixture = await createNativeFixture({
    catalogue: {
      revision: 1,
      events: [
        {
          id: 'holiday',
          name: 'Feriado',
          start: civilDate('2027-03-02'),
          end: civilDate('2027-03-02'),
          effect: 'exclude',
          category: 'feriado',
          evidence: 'Portaria',
          modalities: ['integrado'],
          active: true,
        },
      ],
    },
  });
  const account = fixture.asClient('admin');
  const record = await account
    .mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label: 'Cursos integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    })
    .then(calendarRecordDates);
  await seedCourses(fixture, record.id);
  const current = rulesetVersion(record.state);
  return { ...fixture, account, record, current };
}

async function storedContent(
  { client }: Awaited<ReturnType<typeof createNativeFixture>>,
  id: Id<'calendars'>,
) {
  return client.run(async (ctx) =>
    ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique(),
  );
}

test('a draft follows the rules in force, and only what the campus writes makes a version', async () => {
  const fixture = await newDraft();
  const { account, record, current } = fixture;
  const id = record.id as Id<'calendars'>;
  const fresh = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(fresh.state.rulesetVersion, 'assessed under the rules in force').toBe(current);
  // Only what the campus writes makes a version; the rules in force are never stored before publication.
  const same = await account.mutation(api.calendars.saveCalendar, {
    id,
    body: { version: fresh.version, state: fresh.state },
  });
  expect(same.version).toBe(fresh.version);
  const saved = await account
    .mutation(api.calendars.saveCalendar, {
      id,
      body: {
        version: fresh.version,
        state: { ...fresh.state, weekdays: [1, 2, 3] },
      },
    })
    .then(calendarSaveDates);
  expect(saved.version).toBe(fresh.version + 1);
  expect(saved.state.rulesetVersion).toBe(current);
});

test('submitting records the rules in force in the submission, and the review can go on', async () => {
  const fixture = await newDraft();
  const { account, record, current, client } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  const after = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(after.status).toBe('enviado');
  expect(after.version, 'the content stays as the campus wrote it').toBe(record.version);
  expect(after.state.rulesetVersion).toBe(current);
  const [submission] = await client.run((ctx) => ctx.db.query('calendarSubmissions').collect());
  expect(submission!.contentVersion).toBe(after.version);
  expect(submission!.state.rulesetVersion).toBe(current);
  await saveReview(account, id);
  expect((await account.query(api.reviews.review, { id })).stale).toBe(false);
  // The publication compares what the campus wrote, apart from the rules the submission recorded.
  await act(account, id, 'conclude');
  await act(account, id, 'publish', { sei: '23411.000001/2027-11' });
  const published = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(published.status).toBe('vigente');
  // The publication freezes the rules beside the content, which stays as the campus wrote it.
  const stored = (await storedContent(fixture, id))!;
  expect(stored.publication).toMatchObject({ rulesetVersion: current, catalogueRevision: 1 });
  expect(stored.publication!.events.map(({ name }) => name)).toEqual(['Feriado']);
  expect(published.state.rulesetVersion).toBe(current);
});

test('the publication refuses content that differs from the submission reviewed', async () => {
  const fixture = await newDraft();
  const { account, record, client } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  await saveReview(account, id);
  await act(account, id, 'conclude');
  const content = (await storedContent(fixture, id))!;
  await client.run((ctx) =>
    ctx.db.patch(content._id, {
      state: { ...content.state, weekConfirmed: !content.state.weekConfirmed },
    }),
  );
  await expect(act(account, id, 'publish', { sei: '23411.000001/2027-11' })).rejects.toThrow(
    'O conteúdo do calendário difere do envio revisado.',
  );
});

test('the parecer of a published calendar answers the rules it was published under', async () => {
  const fixture = await newDraft();
  const { account, record, client } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  await saveReview(account, id);
  await act(account, id, 'conclude');
  await act(account, id, 'publish', { sei: '23411.000001/2027-11' });
  // As if the calendar had been published under rules that later versions tightened.
  const content = (await storedContent(fixture, id))!;
  await client.run(async (ctx) => {
    await ctx.db.patch(content._id, {
      publication: { ...content.publication!, rulesetVersion: previousRules },
    });
    const review = await ctx.db
      .query('reviews')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .unique();
    await ctx.db.patch(review!._id, { rulesetVersion: previousRules });
  });
  const opened = await account.query(api.reviews.review, { id });
  expect(opened.rulesetVersion).toBe(previousRules);
  expect(opened.stale).toBe(false);
  expect(opened.reopenedCriteria).toBeNull();
  await expect(
    account.query(api.reviews.exportReview, { id, revision: opened.review!.revision }),
  ).resolves.toMatchObject({ body: expect.any(String) });
});

test('rules changed during the review are reassessed in the parecer, without a return', async () => {
  const fixture = await newDraft();
  const { account, record, client, current } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  // As if submitted while the previous rules were in force: the submission recorded them.
  await client.run(async (ctx) => {
    await ctx.db.patch(id, { status: 'em_revisao' });
    const submission = await ctx.db
      .query('calendarSubmissions')
      .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
      .unique();
    await ctx.db.patch(submission!._id, {
      state: { ...submission!.state, rulesetVersion: previousRules },
    });
  });
  const locked = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(locked.state.rulesetVersion, 'assessed under the rules in force').toBe(current);
  expect((await account.query(api.reviews.review, { id })).contentIssues).toEqual([]);

  await saveReview(account, id);
  await act(account, id, 'conclude');
  await act(account, id, 'publish', { sei: '23411.000001/2027-11' });
  const published = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(published.status).toBe('vigente');
  expect(published.state.rulesetVersion, 'the rules it was approved under').toBe(current);
  expect(published.readiness.humanReview?.current, 'the parecer answers the frozen copy').toBe(
    true,
  );
});

const newHoliday = {
  revision: 1,
  name: 'Feriado novo',
  start: civilDate('2027-03-09'),
  end: civilDate('2027-03-09'),
  effect: 'exclude' as const,
  category: 'feriado' as const,
  evidence: 'Portaria',
  modalities: ['integrado' as const],
  active: true,
};

test('creating a calendar stores only what the campus wrote', async () => {
  const fixture = await createNativeFixture();
  const created = await fixture.asClient('admin').mutation(api.calendars.createCalendar, {
    body: {
      campusId: fixture.ids.campuses.a!,
      year: 2027,
      label: 'Cursos integrados',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  const stored = (await storedContent(fixture, created.id as Id<'calendars'>))!;
  expect(Object.keys(stored).sort()).toEqual(['_creationTime', '_id', 'calendarId', 'state']);
});

test('a new version follows the base and the rules in force, not the copy its origin froze', async () => {
  const fixture = await newDraft();
  const { account, record, current } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  await saveReview(account, id);
  await act(account, id, 'conclude');
  await act(account, id, 'publish', { sei: '23411.000001/2027-11' });
  await account.mutation(api.catalogue.saveCatalogue, { body: newHoliday });
  const published = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(published.institutionalEvents.map(({ name }) => name)).toEqual(['Feriado']);
  const copy = await account
    .mutation(api.calendars.createCalendarVersion, { id })
    .then(calendarRecordDates);
  expect(copy.state.rulesetVersion).toBe(current);
  expect(copy.currentCatalogueRevision).toBe(2);
  expect(copy.institutionalEvents.map(({ name }) => name)).toEqual(['Feriado', 'Feriado novo']);
  // A draft stores what the campus wrote and nothing of the base its origin froze.
  const stored = (await storedContent(fixture, copy.id as Id<'calendars'>))!;
  expect(Object.keys(stored).sort()).toEqual(['_creationTime', '_id', 'calendarId', 'state']);
});

test('a new version leaves out course withdrawal dates its origin published for integrated offers', async () => {
  const fixture = await newDraft();
  const { account, record } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  await saveReview(account, id);
  await act(account, id, 'conclude');
  await act(account, id, 'publish', { sei: '23411.000001/2027-11' });
  // Published before v19, when an integrated offer could register the deadline.
  const content = (await storedContent(fixture, id))!;
  const kept = content.state.events.map((event) => event.id);
  await fixture.client.run((ctx) =>
    ctx.db.patch(content._id, {
      state: {
        ...content.state,
        events: [
          ...content.state.events,
          {
            id: 'withdrawal',
            name: 'Prazo de trancamento de curso',
            start: civilDate('2027-03-15'),
            end: civilDate('2027-03-19'),
            effect: 'note',
            category: 'prazo',
            offers: [record.state.offers[0]!.id],
            activity: { activityId: 'withdrawal', term: 'annual' },
          },
        ],
      } as never,
    }),
  );
  const copy = await account
    .mutation(api.calendars.createCalendarVersion, { id })
    .then(calendarRecordDates);
  expect(copy.state.events.map((event) => event.id)).toEqual(kept);
});

async function withNewEvent() {
  const context = await newDraft();
  await context.account.mutation(api.catalogue.saveCatalogue, { body: newHoliday });
  return context;
}

test('a catalogue change makes no version and no copy, even when a person saves', async () => {
  const fixture = await withNewEvent();
  const { account, record } = fixture;
  const id = record.id as Id<'calendars'>;
  const fresh = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  expect(fresh.version).toBe(record.version);
  expect(fresh.institutionalEvents.map(({ name }) => name)).toContain('Feriado novo');
  const saved = await account.mutation(api.calendars.saveCalendar, {
    id,
    body: { version: fresh.version, state: fresh.state },
  });
  expect(saved.version).toBe(fresh.version);
  // No copy of the base is written.
  const stored = (await storedContent(fixture, id))!;
  expect(Object.keys(stored).sort()).toEqual(['_creationTime', '_id', 'calendarId', 'state']);
});

test('a changed base that leaves no pendency is submitted, and only the submission keeps it', async () => {
  const fixture = await withNewEvent();
  const { account, record, client } = fixture;
  const id = record.id as Id<'calendars'>;
  // A tab opened before still states the base it saw; nothing compares it anymore.
  await act(account, id, 'submit', { baseIdentity: 'base-v2:visto:antes' });
  const fresh = await account.query(api.calendars.calendar, { id });
  expect(fresh).toMatchObject({ status: 'enviado', version: record.version });
  const [submission] = await client.run((ctx) => ctx.db.query('calendarSubmissions').collect());
  expect(submission!.catalogueRevision).toBe(2);
  expect(submission!.institutionalSnapshot.map(({ name }) => name)).toContain('Feriado novo');
  // The parecer compares the base in force with the submission's copy, not with the content's.
  expect((await account.query(api.reviews.review, { id })).baseChanges).toEqual([]);
});

test('a submission with a pendency under the base in force is refused without writing', async () => {
  const fixture = await newDraft();
  const { account, record, client } = fixture;
  const id = record.id as Id<'calendars'>;
  await account.run((ctx) => seedSubmittable(ctx, id));
  // A recess over the whole school year leaves no teaching day.
  await account.mutation(api.catalogue.saveCatalogue, {
    body: {
      revision: 1,
      name: 'Recesso',
      start: civilDate('2027-01-01'),
      end: civilDate('2027-12-31'),
      effect: 'exclude',
      category: 'recesso',
      evidence: 'Portaria',
      modalities: ['integrado'],
      active: true,
    },
  });
  await expect(
    account.mutation(api.calendars.transitionCalendar, {
      id,
      from: record.status,
      statusRevision: record.statusRevision,
      action: 'submit',
    }),
  ).rejects.toThrow('mínimo de dias não atendido');
  const fresh = await account.query(api.calendars.calendar, { id });
  expect(fresh).toMatchObject({ status: 'rascunho', version: record.version });
  expect(await client.run((ctx) => ctx.db.query('calendarSubmissions').collect())).toEqual([]);
});

test('the administration sees the reach of a catalogue change, in editing and under review, before saving', async () => {
  const { account, record } = await newDraft();
  const body = {
    revision: 1,
    name: 'Feriado novo',
    start: civilDate('2027-03-09'),
    end: civilDate('2027-03-09'),
    effect: 'exclude' as const,
    category: 'feriado' as const,
    evidence: 'Portaria',
    modalities: ['integrado' as const],
    active: true,
  };
  await expect(account.query(api.catalogue.catalogueImpact, { body })).resolves.toMatchObject({
    reached: 1,
  });
  const other = { ...body, modalities: ['graduacao' as const] };
  await expect(
    account.query(api.catalogue.catalogueImpact, { body: other }),
  ).resolves.toMatchObject({
    reached: 0,
  });
  await act(account, record.id, 'submit');
  await expect(account.query(api.catalogue.catalogueImpact, { body })).resolves.toMatchObject({
    reached: 0,
    underReview: { reached: 1 },
  });
});

test('moving an event to a year without a norm is refused before the impact is counted', async () => {
  const { account, client } = await withNewEvent();
  const stored = await client.run((ctx) =>
    ctx.db
      .query('institutionalEvents')
      .withIndex('by_year', (q) => q.eq('year', 2027))
      .first(),
  );
  const body = {
    id: stored!.code,
    revision: 2,
    name: stored!.name,
    start: civilDate('2028-03-09'),
    end: civilDate('2028-03-09'),
    effect: stored!.effect,
    category: stored!.category,
    evidence: stored!.evidence,
    modalities: stored!.modalities,
    active: true,
  };
  await expect(account.query(api.catalogue.catalogueImpact, { body })).rejects.toThrow(
    'Não há norma configurada para 2028.',
  );
});

test('the audit says what changed in the catalogue', async () => {
  const { account } = await withNewEvent();
  const { entries } = await account.query(api.workspace.logs, {
    paginationOpts: { cursor: null, numItems: 10 },
  });
  expect(entries[0]!.action).toBe(
    'Base institucional alterada: Feriado novo, 9 de março de 2027: incluído',
  );
});

test('a returned calendar can be submitted again from the review page', async () => {
  const { account, record } = await newDraft();
  await act(account, record.id, 'submit');
  await act(account, record.id, 'return', { note: 'Ajustar.' });
  await act(account, record.id, 'submit');
  const fresh = await account.query(api.calendars.calendar, { id: record.id });
  expect(fresh.status).toBe('enviado');
});

test('a returned calendar edited in a tab with an older ruleset saves under the rules in force', async () => {
  const fixture = await newDraft();
  const { account, record, current, client } = fixture;
  const id = record.id as Id<'calendars'>;
  await act(account, id, 'submit');
  await act(account, id, 'return', { note: 'Ajustar dias.' });
  const submissionsBefore = await client.run((ctx) =>
    ctx.db.query('calendarSubmissions').collect(),
  );
  const returned = await account.query(api.calendars.calendar, { id }).then(calendarRecordDates);
  const saved = await account
    .mutation(api.calendars.saveCalendar, {
      id,
      body: {
        version: returned.version,
        state: {
          ...returned.state,
          rulesetVersion: 'consup-292-2027-v19',
          weekdays: [1, 2, 3, 4],
        },
      },
    })
    .then(calendarSaveDates);
  expect(saved.version).toBe(returned.version + 1);
  expect(saved.state.rulesetVersion).toBe(current);
  const stored = (await storedContent(fixture, id))!;
  expect(stored.state).not.toHaveProperty('rulesetVersion');
  const submissionsAfter = await client.run((ctx) => ctx.db.query('calendarSubmissions').collect());
  expect(submissionsAfter).toEqual(submissionsBefore);
});

test('saveCalendar reports structured codes on remaining 409 conflicts', async () => {
  const { account, record } = await newDraft();
  const id = record.id as Id<'calendars'>;
  await expect(
    account.mutation(api.calendars.saveCalendar, {
      id,
      body: { version: record.version + 1, state: record.state },
    }),
  ).rejects.toMatchObject({ data: { status: 409, code: 'VERSION_CONFLICT' } });
  await act(account, id, 'submit');
  await expect(
    account.mutation(api.calendars.saveCalendar, {
      id,
      body: { version: record.version, state: record.state },
    }),
  ).rejects.toMatchObject({ data: { status: 409, code: 'STATUS_LOCKED' } });
});
