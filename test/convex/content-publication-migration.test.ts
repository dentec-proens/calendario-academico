import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { contentWithPublication, withoutDocuments } from '../../convex/migrations';
import { rulesetVersion } from '../../src/domain/policies/registry.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, readyContent, saveReview } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

const sei = '23411.000001/2027-11';
const calendarId = 'calendar' as Id<'calendars'>;
// What the campus wrote, as a migrated content stores it.
const {
  rulesetVersion: _inForce,
  year: _year,
  ...written
} = readyContent() as ReturnType<typeof readyContent> & { year?: number };
const state = written as unknown as Doc<'calendarContents'>['state'];
const events = [
  {
    id: 'inst:feriado',
    name: 'Feriado',
    start: '2027-04-21',
    end: '2027-04-21',
    effect: 'exclude' as const,
    evidence: 'Lei',
    offers: ['integrado'],
    institutional: true,
  },
];
const document = {
  id: 'document' as Id<'documents'>,
  year: 2027,
  type: 'norma' as const,
  title: 'Norma',
  source: 'PROENS',
  hash: '1'.repeat(64),
  filename: 'norma.pdf',
  status: 'vigente' as const,
  version: 1,
  createdAt: 1,
};
/** A content as stored before the base was frozen only on publication. */
const legacy = (stamp?: string) => ({
  calendarId,
  state: { ...state, ...(stamp ? { rulesetVersion: stamp } : {}) },
  catalogueRevision: 3,
  institutionalSnapshot: events,
  documentSnapshot: [document],
});
const cleared = {
  institutionalSnapshot: undefined,
  catalogueRevision: undefined,
  documentSnapshot: undefined,
};

test('a published content gains the publication from its copy and keeps only what the campus wrote', () => {
  for (const status of ['vigente', 'arquivado'] as const)
    expect(contentWithPublication(legacy('consup-292-2027-v9'), { status, year: 2027 })).toEqual({
      publication: { events, catalogueRevision: 3, rulesetVersion: 'consup-292-2027-v9' },
      state,
      ...cleared,
    });
});

test('a published content without a rules stamp is frozen under the rules its year and offers resolve to', () => {
  expect(contentWithPublication(legacy(), { status: 'vigente', year: 2027 })).toEqual({
    publication: {
      events,
      catalogueRevision: 3,
      rulesetVersion: rulesetVersion({ year: 2027, offers: state.offers }),
    },
    ...cleared,
  });
});

test('a content not published, even of a removed calendar, loses the copy and the stamp and gains nothing', () => {
  for (const status of ['rascunho', 'devolvido', 'enviado', 'em_revisao', 'revisado'] as const)
    expect(contentWithPublication(legacy('consup-292-2027-v9'), { status, year: 2027 })).toEqual({
      state,
      ...cleared,
    });
  // A content whose calendar row is gone has nothing to freeze either.
  expect(contentWithPublication(legacy(), null)).toEqual(cleared);
});

test('a publication already written is never rewritten, and a migrated content needs no write', () => {
  const publication = { events: [], catalogueRevision: 5, rulesetVersion: 'consup-292-2027-v13' };
  expect(
    contentWithPublication(
      { ...legacy('consup-292-2027-v9'), publication },
      { status: 'vigente', year: 2027 },
    ),
  ).toEqual({ state, ...cleared });
  expect(
    contentWithPublication({ calendarId, state, publication }, { status: 'vigente', year: 2027 }),
  ).toBeUndefined();
  expect(
    contentWithPublication({ calendarId, state }, { status: 'rascunho', year: 2027 }),
  ).toBeUndefined();
  // Only the fields still present are removed.
  expect(
    contentWithPublication(
      { calendarId, state, documentSnapshot: [] },
      { status: 'rascunho', year: 2027 },
    ),
  ).toEqual({ documentSnapshot: undefined });
});

test('a published content without a copy of the base stops the migration', () => {
  for (const content of [
    { calendarId, state },
    { ...legacy(), institutionalSnapshot: undefined },
    { ...legacy(), catalogueRevision: undefined },
  ])
    expect(() => contentWithPublication(content, { status: 'vigente', year: 2027 })).toThrow(
      'não guarda a cópia da base',
    );
});

test('the documents leave a submission or a parecer that has them', () => {
  expect(withoutDocuments({})).toBeUndefined();
  expect(withoutDocuments({ documentSnapshot: [] })).toEqual({ documentSnapshot: undefined });
  expect(withoutDocuments({ documentSnapshot: [document] })).toEqual({
    documentSnapshot: undefined,
  });
});

test('the migrations freeze what was published, clear every copy and keep the calendars as they were', async () => {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const admin = fixture.asClient('admin');
  const create = async (label: string) => {
    const created = await campus.mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label,
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    });
    const id = created.id as Id<'calendars'>;
    await fixture.client.run((ctx) => ctx.db.patch(id, { courses: 'Curso sintético' }));
    return id;
  };
  const published = await create('Publicado');
  await act(campus, published, 'submit');
  await saveReview(admin, published);
  await saveReview(admin, published);
  await act(admin, published, 'conclude');
  await act(admin, published, 'publish', { sei });
  const draft = await create('Rascunho');
  const removed = await create('Removido');
  await campus.mutation(api.calendars.deleteCalendar, { id: removed, version: 1 });

  // As stored before this release: every content kept a copy, a stamp and the documents.
  await fixture.client.run(async (ctx) => {
    const { id: _id, ...fields } = document;
    const documentId = await ctx.db.insert('documents', fields);
    const documents = [{ ...document, id: documentId }];
    for (const row of await ctx.db.query('calendarContents').collect()) {
      const { publication, ...rest } = row;
      await ctx.db.replace(row._id, {
        ...rest,
        state: {
          ...row.state,
          rulesetVersion: publication?.rulesetVersion ?? 'consup-292-2027-v9',
        },
        catalogueRevision: publication?.catalogueRevision ?? 1,
        institutionalSnapshot: publication?.events ?? [],
        documentSnapshot: documents,
      });
    }
    for (const table of ['calendarSubmissions', 'reviews', 'reviewVersions'] as const)
      for (const row of await ctx.db.query(table).collect())
        await ctx.db.patch(row._id, { documentSnapshot: documents });
  });
  const read = async () => {
    const data = await fixture.client.run(async (ctx) => ({
      calendars: await ctx.db.query('calendars').collect(),
      contents: await ctx.db.query('calendarContents').collect(),
      submissions: await ctx.db.query('calendarSubmissions').collect(),
      reviews: await ctx.db.query('reviews').collect(),
      versions: await ctx.db.query('reviewVersions').collect(),
    }));
    return { ...data, contents: new Map(data.contents.map((row) => [row.calendarId, row])) };
  };
  const before = await read();
  expect(before.versions.length).toBeGreaterThan(0);
  // Until the migration ends, a published calendar still reads the copy kept in its own fields.
  const shown = await campus.query(api.calendars.calendar, { id: published });
  // Nor does any reading of a parecer or a submission fail on the stored documents meanwhile.
  const [review] = before.reviews;
  const [submission] = before.submissions;
  const readings = async () => ({
    review: await admin.query(api.reviews.review, { id: published }),
    history: await admin.query(api.reviews.reviewHistory, {
      id: published,
      paginationOpts: { numItems: 20, cursor: null },
    }),
    decided: await Promise.all(
      [review!, ...before.versions].map(({ revision }) =>
        admin.query(api.reviews.submissionReview, {
          id: published,
          submissionId: submission!._id,
          revision,
        }),
      ),
    ),
    exported: await admin.query(api.reviews.exportReview, {
      id: published,
      revision: review!.revision,
    }),
    submitted: await campus.query(api.calendars.submissionContent, {
      id: published,
      submissionId: submission!._id,
    }),
  });
  const during = await readings();

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  const statuses = await fixture.client.query(internal.migrations.status, {});
  expect(statuses.map(({ name }) => name).slice(-4)).toEqual([
    'migrations:migrateContentPublication',
    'migrations:clearSubmissionDocuments',
    'migrations:clearReviewDocuments',
    'migrations:clearReviewVersionDocuments',
  ]);
  for (const status of statuses) expect(status).toMatchObject({ state: 'success', error: null });

  const after = await read();
  expect(after.calendars).toEqual(before.calendars);
  const { rulesetVersion: stamp, ...written } = before.contents.get(published)!.state;
  expect(after.contents.get(published)).toEqual({
    _id: before.contents.get(published)!._id,
    _creationTime: before.contents.get(published)!._creationTime,
    calendarId: published,
    state: written,
    publication: {
      events: before.contents.get(published)!.institutionalSnapshot,
      catalogueRevision: before.contents.get(published)!.catalogueRevision,
      rulesetVersion: stamp,
    },
  });
  for (const id of [draft, removed])
    expect(Object.keys(after.contents.get(id)!).sort()).toEqual([
      '_creationTime',
      '_id',
      'calendarId',
      'state',
    ]);
  const without = <T extends { documentSnapshot?: unknown }>({
    documentSnapshot: _documents,
    ...rest
  }: T) => rest;
  expect(after.submissions).toEqual(before.submissions.map(without));
  expect(after.reviews).toEqual(before.reviews.map(without));
  expect(after.versions).toEqual(before.versions.map(without));
  // The calendar in force reads the same base and rules from its publication.
  expect(await campus.query(api.calendars.calendar, { id: published })).toEqual(shown);
  expect(await readings()).toEqual(during);
});
