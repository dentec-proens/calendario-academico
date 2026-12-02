import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import type { FunctionReturnType } from 'convex/server';
import type { CalendarEvent } from '../../src/domain/calendar/model.ts';
import { test } from 'vitest';
import { definedStage } from '../helpers/activity-links.ts';
import assert from 'node:assert/strict';
import { api } from '../../convex/_generated/api.js';
import { ConvexError } from 'convex/values';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria.ts';
import { initialCatalogue } from '../../src/domain/institution/catalogue.ts';
import { teacherDayId } from '../fixtures/observances.ts';
import { createNativeFixture as fixture } from '../helpers/native-database.ts';
import { preserveSubmission } from '../helpers/lifecycle.ts';

const createBody = (campusId = 'a') => ({
  campusId,
  year: 2027,
  offers: [{ kind: 'integrado' as const, organization: 'anual' as const }],
});
/** The fixture dispatcher seeds the identity a calendar needs to be submitted. */
const identifiedBody = (campusId = 'a') => ({ ...createBody(campusId), courses: 'Técnico' });
const changedState = (state: Record<string, unknown>, name = 'Atividade') => ({
  ...state,
  events: [
    {
      id: 'event',
      name,
      start: civilDate('2027-02-01'),
      end: civilDate('2027-02-01'),
      effect: 'note',
      offers: (state.offers as { id: string }[]).map((offer) => offer.id),
    },
  ],
});
const saveBody = (
  record: {
    version: number;
    currentCatalogueRevision?: number;
    catalogueRevision: number;
    state: Record<string, unknown>;
  },
  name = 'Atividade',
) => ({
  version: record.version,
  catalogueRevision: record.currentCatalogueRevision ?? record.catalogueRevision,
  state: changedState(record.state, name),
});

// These tests execute the real native handlers with isolated Convex transactions.
test('native queries require a live Convex session and return safe campus scoped bootstrap', async () => {
  const { client, as, ids } = await fixture();
  await assert.rejects(client.query(api.workspace.bootstrap, {}), /Entre com sua conta/);
  const status = await client.query(api.access.session.status, {});
  assert.equal(status.user, null);
  assert.equal(status.setupRequired, false);
  const a = await as('campus-a').write('/api/calendars', identifiedBody('a'));
  await as('campus-b').write('/api/calendars', identifiedBody('b'));
  const bootstrap = await as('campus-a').read('/api/bootstrap');
  assert.deepEqual(
    bootstrap.calendars.map((c: { id: string }) => c.id),
    [a.id],
  );
  assert.deepEqual(bootstrap.users, []);
  // Every campus is listed to read its calendars; the own calendars stay the only ones loaded.
  assert.deepEqual(
    new Set(bootstrap.campuses.map((c: { id: string }) => c.id)),
    new Set([ids.campuses.a, ids.campuses.b]),
  );
  const admin = await as('admin').read('/api/bootstrap');
  assert.equal(admin.calendars.length, 2);
  assert.equal(admin.users.length, 3);
  assert(!JSON.stringify(admin).includes('private-'));
  assert.equal((await as('campus-b').read('/api/calendars/' + a.id)).id, a.id);
  await assert.rejects(
    as('campus-b').write('/api/calendars', identifiedBody('a')),
    /Registro não encontrado/,
  );
  await assert.rejects(
    as('campus-a').write('/api/campuses', { name: 'Forged', role: 'ADMIN' }),
    /Acesso exclusivo/,
  );
});

test('native mutations preserve immutable versions, reject stale writers and keep no-op saves stable', async () => {
  const { as, inspect } = await fixture();
  const campus = as('campus-a');
  const created = await campus.write('/api/calendars', identifiedBody());
  const path = '/api/calendars/' + created.id;
  const one = await campus.read(path);
  const saved = await campus.write(path, saveBody(one), 'PUT');
  assert.equal(saved.version, 2);
  await assert.rejects(campus.write(path, saveBody(one, 'Stale'), 'PUT'), /Há versão mais recente/);
  const two = await campus.read(path);
  const stable = await campus.write(
    path,
    { version: two.version, catalogueRevision: two.currentCatalogueRevision, state: two.state },
    'PUT',
  );
  assert.equal(stable.unchanged, true);
  assert.equal(stable.version, 2);
  const writes = await Promise.allSettled([
    campus.write(path, saveBody(two, 'Sessão A'), 'PUT'),
    campus.write(path, saveBody(two, 'Sessão B'), 'PUT'),
  ]);
  assert.equal(writes.filter((r) => r.status === 'fulfilled').length, 1);
  const full = await inspect();
  const record = full.calendars.find((c: { id: string }) => c.id === created.id)!;
  assert.equal(record.version, 3);
  assert.match(record.state.events[0].name, /^Sessão [AB]$/);
  const logs = await campus.read('/api/logs');
  assert.equal(logs.entries.length, 3);
  assert(logs.entries.every((entry: { actor: string }) => entry.actor === 'Campus A'));
});

test('native publication gates base revisions and reviews retain concurrent review history', async () => {
  const { as, inspect } = await fixture();
  const admin = as('admin'),
    campus = as('campus-a');
  const created = await campus.write('/api/calendars', identifiedBody());
  const path = '/api/calendars/' + created.id;
  const reviewPath = '/api/reviews/' + created.id;
  await campus.write(path + '/transition', { action: 'submit' });
  const support = await admin.read(reviewPath);
  await assert.rejects(
    admin.write(reviewPath + '/export', { revision: 0 }),
    /Salve o parecer antes de exportar/,
  );
  const body = {
    rulesetVersion: support.rulesetVersion,
    baseIdentity: support.baseIdentity,
    revision: 0,
    calendarVersion: 1,
    catalogueRevision: 1,
    conclusion: support.initialConclusion,
    entries: reviewCriteriaFor(2027).map((c) => ({
      id: c.id,
      status: 'PENDENTE',
      notes: '',
      reviewed: false,
    })),
  };
  assert.equal((await admin.write(reviewPath, body, 'PUT')).revision, 1);
  const exported = await admin.write(reviewPath + '/export', { revision: 1 });
  assert.match(exported.html, /minuta/i);
  assert.match(exported.text, /Não constitui aprovação oficial/i);
  await assert.rejects(admin.write(reviewPath, body, 'PUT'), /Outro revisor/);
  await admin.write(path + '/transition', { action: 'return', note: 'Ajuste a atividade.' });
  await campus.write(path, saveBody(await campus.read(path)), 'PUT');
  assert.equal((await admin.read(reviewPath)).stale, true);
  await assert.rejects(
    admin.write(reviewPath + '/export', { revision: 1 }),
    /parecer está desatualizado/,
  );
  await campus.write(path + '/transition', { action: 'submit' });
  const second = { ...body, revision: 1, calendarVersion: 2 };
  // Saved without confirming the reassessment, the work is kept but still answers the first round.
  assert.equal((await admin.write(reviewPath, second, 'PUT')).revision, 2);
  assert.equal((await admin.read(reviewPath)).stale, true);
  await assert.rejects(
    admin.write(reviewPath + '/export', { revision: 2 }),
    /parecer está desatualizado/,
  );
  assert.equal(
    (await admin.write(reviewPath, { ...second, revision: 2, acknowledgeStale: true }, 'PUT'))
      .revision,
    3,
  );
  assert.equal((await admin.read(reviewPath)).stale, false);
  await assert.rejects(campus.read(reviewPath), /Acesso exclusivo/);
  await admin.write(path + '/transition', { action: 'return', note: 'Confira a base.' });
  await admin.write('/api/catalogue', {
    revision: 1,
    name: 'Feriado',
    active: true,
    start: civilDate('2027-04-21'),
    end: civilDate('2027-04-21'),
    effect: 'exclude',
    category: 'feriado',
    evidence: 'Lei',
    modalities: ['integrado'],
  });
  // The new event needs no acceptance: the next save records it.
  await campus.write(path, { ...saveBody(await campus.read(path)), catalogueRevision: 1 }, 'PUT');
  const full = await inspect();
  assert.deepEqual(
    full.reviews[0].history.map((item: { revision: number }) => item.revision),
    [1, 2],
  );
});

test('native calendar trash is scoped and restores without destroying archive metadata', async () => {
  const { as, inspect } = await fixture();
  const campus = as('campus-a');
  const created = await campus.write('/api/calendars', identifiedBody());
  const path = '/api/calendars/' + created.id;
  await campus.write(path, saveBody(await campus.read(path)), 'PUT');
  await assert.rejects(campus.write(path, { version: 1 }, 'DELETE'), /calendário foi alterado/);
  await campus.write(path, { version: 2 }, 'DELETE');
  await assert.rejects(campus.read(path), /Registro não encontrado/);
  assert.equal((await campus.read('/api/bootstrap')).calendars.length, 0);
  assert.equal((await campus.read('/api/calendar-trash')).calendars.length, 1);
  assert.equal((await as('campus-b').read('/api/calendar-trash')).calendars.length, 0);
  await assert.rejects(as('campus-b').write(path + '/restore'), /Registro não encontrado/);
  await campus.write(path + '/restore');
  const restored = await campus.read(path);
  assert.equal(restored.version, 2);
  assert.equal(restored.status, 'rascunho');
  const full = await inspect();
  assert.equal(full.calendars[0].status, 'rascunho');
});

test('native calendar saves validate per-offer stages and preserve the selected second-semester intake', async () => {
  const { as } = await fixture();
  const campus = as('campus-a');
  const record = await campus.write('/api/calendars', {
    ...identifiedBody(),
    offers: [
      { kind: 'integrado', organization: 'semestral' },
      { kind: 'graduacao', organization: 'semestral' },
    ],
  });
  const path = '/api/calendars/' + record.id;
  const state = {
    ...record.state,
    offers: [
      {
        ...record.state.offers[0],
        stages: { status: 'defined', perTerm: 2 },
        intake: { second: true },
      },
      {
        ...record.state.offers[1],
        stages: { status: 'defined', perTerm: 1 },
        intake: { second: true },
      },
    ],
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [
      {
        id: 'p',
        name: 'Primeiro semestre',
        start: civilDate('2027-03-01'),
        end: civilDate('2027-03-12'),
        association: { status: 'defined', offers: ['integrado', 'graduacao'], term: 'first' },
      },
      {
        id: 'q',
        name: 'Segundo semestre',
        start: civilDate('2027-04-01'),
        end: civilDate('2027-04-14'),
        association: { status: 'defined', offers: ['integrado', 'graduacao'], term: 'second' },
      },
    ],
    events: [
      {
        id: 'stage',
        name: 'Graduação',
        activity: definedStage('stage', 'graduacao', 'first', 1),
        offers: ['graduacao'],
        start: civilDate('2027-03-01'),
        end: civilDate('2027-03-12'),
        effect: 'note',
        category: 'limite',
      },
    ],
  };
  await campus.write(path, { ...saveBody(record), state }, 'PUT');
  const loaded = await campus.read(path);
  assert.deepEqual(loaded.state.offers, state.offers);
  assert.deepEqual(loaded.state.events[0].activity, definedStage('stage', 'graduacao', 'first', 1));
  assert.equal(loaded.state.offers[1].intake.second, true);
  for (const invalid of [
    {
      ...state,
      offers: [{ ...state.offers[0], intake: { second: { status: 'false' } } }, state.offers[1]],
    },
    { ...state, events: [{ ...state.events[0], offers: ['integrado'] }] },
    { ...state, year: 2028 },
    { ...state, offers: [{ ...state.offers[0], kind: 'posgraduacao' }] },
  ]) {
    await assert.rejects(campus.write(path, { ...saveBody(loaded), state: invalid }, 'PUT'));
  }
  assert.equal((await campus.read(path)).version, loaded.version);
});

test('native calendar retains the campus teacher-day choice in immutable PDF inputs and protects institutional events', async () => {
  const { as, inspect, ...native } = await fixture({
    catalogue: {
      ...initialCatalogue(),
      events: initialCatalogue().events.map((event) => ({ ...event })),
    },
  });
  const campus = as('campus-a');
  const record = await campus.write('/api/calendars', identifiedBody());
  const path = '/api/calendars/' + record.id;
  await campus.write(
    path,
    {
      ...saveBody(record),
      state: { ...record.state, observanceDates: { 'teacher-day': civilDate('2027-10-13') } },
    },
    'PUT',
  );
  let loaded = await campus.read(path);
  assert.equal(loaded.state.observanceDates?.['teacher-day'], '2027-10-13');
  assert.equal(
    loaded.institutionalSnapshot.find((e: CalendarEvent) => e.id === teacherDayId)!.start,
    '2027-10-13',
  );
  for (const teacherDayDate of ['2028-10-13', '2027-06-30', '2028-01-01']) {
    await assert.rejects(
      campus.write(
        path,
        {
          ...saveBody(loaded),
          state: { ...loaded.state, observanceDates: { 'teacher-day': teacherDayDate } },
        },
        'PUT',
      ),
    );
  }
  await assert.rejects(
    campus.write(
      path,
      {
        ...saveBody(loaded),
        state: {
          ...loaded.state,
          events: [
            {
              id: 'inst:national-0',
              name: 'Tamper',
              start: civilDate('2027-01-02'),
              end: civilDate('2027-01-02'),
              effect: 'exclude',
            },
          ],
        },
      },
      'PUT',
    ),
  );
  const submitted = await preserveSubmission(native, record.id);
  await campus.write(
    path,
    {
      ...saveBody(loaded),
      state: { ...loaded.state, observanceDates: undefined },
    },
    'PUT',
  );
  loaded = await campus.read(path);
  assert.equal(
    loaded.institutionalEvents.find((e: CalendarEvent) => e.id === teacherDayId)!.start,
    '2027-10-15',
  );
  const full = await inspect();
  assert.equal(
    full.catalogue.events.find((e) => 'inst:' + e.id === teacherDayId)!.start,
    '2027-10-15',
  );
  assert.equal((await submitted()).state.observanceDates?.['teacher-day'], '2027-10-13');
});

test('the base refuses an event of a year without a norm, leaving calendars and reviews as they were', async () => {
  const { as } = await fixture();
  const admin = as('admin');
  const campus = as('campus-a');
  const record = await campus.write('/api/calendars', identifiedBody());
  const path = '/api/calendars/' + record.id;
  const reviewPath = '/api/reviews/' + record.id;
  await campus.write(path + '/transition', { action: 'submit' });
  const support = await admin.read(reviewPath);
  await admin.write(
    reviewPath,
    {
      rulesetVersion: support.rulesetVersion,
      baseIdentity: support.baseIdentity,
      revision: 0,
      calendarVersion: record.version,
      catalogueRevision: support.catalogueRevision,
      conclusion: support.initialConclusion,
      entries: reviewCriteriaFor(2027).map((criterion) => ({
        id: criterion.id,
        status: 'PENDENTE',
        notes: '',
        reviewed: false,
      })),
    },
    'PUT',
  );
  await assert.rejects(
    admin.write('/api/catalogue', {
      revision: 1,
      name: 'Evento do outro ano',
      start: civilDate('2028-04-21'),
      end: civilDate('2028-04-21'),
      effect: 'exclude',
      category: 'feriado',
      evidence: 'Norma sintética',
      modalities: ['integrado'],
      active: true,
    }),
    /Não há norma configurada para 2028/,
  );
  const unaffected = await campus.read(path);
  assert.equal(unaffected.currentCatalogueRevision, record.currentCatalogueRevision);
  assert.equal((await admin.read(reviewPath)).stale, false);
});

test('calendar pagination applies campus and trash scope before advancing its cursor', async () => {
  const { asClient, ids } = await fixture();
  const admin = asClient('admin');
  const campus = asClient('campus-a');
  const created = [];
  for (let index = 0; index < 5; index++)
    created.push(
      await admin
        .mutation(api.calendars.createCalendar, {
          body: { ...createBody(), campusId: ids.campuses.a, label: `Proposta ${index + 1}` },
        })
        .then(calendarRecordDates),
    );
  for (let index = 0; index < 3; index++)
    await admin
      .mutation(api.calendars.createCalendar, {
        body: { ...createBody(), campusId: ids.campuses.b, label: `Proposta ${index + 1}` },
      })
      .then(calendarRecordDates);
  await admin.mutation(api.calendars.deleteCalendar, { id: created[0].id, version: 1 });
  await admin.mutation(api.calendars.deleteCalendar, { id: created[1].id, version: 1 });
  const loaded = [];
  let cursor: string | null = null;
  for (;;) {
    const result: FunctionReturnType<typeof api.calendars.calendarPage> = await admin.query(
      api.calendars.calendarPage,
      {
        campusId: ids.campuses.a,
        deleted: false,
        paginationOpts: { numItems: 2, cursor },
      },
    );
    loaded.push(...result.page);
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  assert.deepEqual(
    new Set(loaded.map((record) => record.id)),
    new Set(created.slice(2).map((record) => record.id)),
  );
  const trash = await campus.query(api.calendars.calendarPage, {
    deleted: true,
    paginationOpts: { numItems: 10, cursor: null },
  });
  assert.deepEqual(
    new Set(trash.page.map((record) => record.id)),
    new Set(created.slice(0, 2).map((record) => record.id)),
  );
  // Another campus's live calendars can be listed; its trash cannot.
  await assert.rejects(
    campus.query(api.calendars.calendarPage, {
      campusId: ids.campuses.b,
      deleted: true,
      paginationOpts: { numItems: 2, cursor: null },
    }),
    /Registro não encontrado/,
  );
});

test('domain rule violations reach the client as ConvexError with their status and message', async () => {
  const { asClient, ids } = await fixture();
  const admin = asClient('admin');
  await assert.rejects(
    admin
      .mutation(api.calendars.createCalendar, {
        body: { ...createBody(), campusId: ids.campuses.a, year: 2027.5, label: 'Proposta A' },
      })
      .then(calendarRecordDates),
    (error: unknown) =>
      error instanceof ConvexError &&
      error.data?.status === 400 &&
      error.data.error === 'Ano inválido.',
  );
  // Only a year with a norm has calendars.
  await assert.rejects(
    admin.mutation(api.calendars.createCalendar, {
      body: { ...createBody(), campusId: ids.campuses.a, year: 2028, label: 'Proposta B' },
    }),
    (error: unknown) =>
      error instanceof ConvexError &&
      error.data?.status === 400 &&
      error.data.error === 'Não há norma configurada para 2028. Os calendários são de 2027.',
  );
  const page = await admin.query(api.calendars.calendarPage, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  assert.equal(page.page.length, 0, 'the rejected calendars are not created');
});
