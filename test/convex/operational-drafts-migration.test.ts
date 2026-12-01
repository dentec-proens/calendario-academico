import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { purgeDraft, type InventoriedDraft } from '../../convex/migrations';
import { calendarRecordDates } from '../../web/shared/convex/calendar-dates.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { preserveSubmission } from '../helpers/lifecycle.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

type Fixture = Awaited<ReturnType<typeof createNativeFixture>>;

async function draft(fixture: Fixture, label: string) {
  const created = calendarRecordDates(
    await fixture.asClient('campus-a').mutation(api.calendars.createCalendar, {
      body: {
        campusId: fixture.ids.campuses.a!,
        year: 2027,
        label,
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    }),
  );
  return created.id as Id<'calendars'>;
}

const stored = (fixture: Fixture, id: Id<'calendars'>) =>
  fixture.client.run(async (ctx) => ({
    calendar: await ctx.db.get('calendars', id),
    contents: await ctx.db
      .query('calendarContents')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
      .collect(),
    audit: await ctx.db
      .query('audit')
      .withIndex('by_calendarId_and_at', (q) => q.eq('calendarId', id))
      .collect(),
  }));

/** What an inventory taken now would record of the draft. */
const inventory = ({ status, statusRevision, version, updatedAt, deletedAt }: Doc<'calendars'>) =>
  ({
    status,
    statusRevision,
    version,
    updatedAt,
    ...(deletedAt === undefined ? {} : { deletedAt }),
  }) satisfies InventoriedDraft;

const inventoried = async (fixture: Fixture, ids: Id<'calendars'>[]) =>
  new Map<string, InventoriedDraft>(
    await fixture.client.run(async (ctx) => {
      const seen: [string, InventoriedDraft][] = [];
      for (const id of ids) seen.push([id, inventory((await ctx.db.get('calendars', id))!)]);
      return seen;
    }),
  );

const purge = (fixture: Fixture, id: Id<'calendars'>, listed: Map<string, InventoriedDraft>) =>
  fixture.client.run(async (ctx) => purgeDraft(ctx, (await ctx.db.get('calendars', id))!, listed));

const trash = (fixture: Fixture, id: Id<'calendars'>) =>
  fixture.asClient('campus-a').mutation(api.calendars.deleteCalendar, { id, version: 1 });

test('a listed draft leaves for good with its content; the others and the audit stay', async () => {
  const fixture = await createNativeFixture();
  const listed = await draft(fixture, 'Rascunho abandonado');
  const kept = await draft(fixture, 'Rascunho em uso');
  const keptBefore = await stored(fixture, kept);
  const audit = (await stored(fixture, listed)).audit;
  expect(audit.length).toBeGreaterThan(0);

  const seen = await inventoried(fixture, [listed]);
  for (const id of [listed, kept]) await purge(fixture, id, seen);

  expect(await stored(fixture, listed)).toEqual({ calendar: null, contents: [], audit });
  expect(await stored(fixture, kept)).toEqual(keptBefore);
});

test('a listed draft already in the trash at the inventory leaves too', async () => {
  const fixture = await createNativeFixture();
  const id = await draft(fixture, 'Rascunho na lixeira');
  await trash(fixture, id);

  await purge(fixture, id, await inventoried(fixture, [id]));
  expect((await stored(fixture, id)).calendar).toBeNull();
});

test('a listed draft changed since the inventory stops the deletion untouched', async () => {
  const fixture = await createNativeFixture();
  const edited = await draft(fixture, 'Rascunho editado depois');
  const restored = await draft(fixture, 'Rascunho restaurado depois');
  const submitted = await draft(fixture, 'Rascunho enviado depois');
  await trash(fixture, restored);
  const seen = await inventoried(fixture, [edited, restored, submitted]);
  // Work done after the inventory: an edit, a restore from the trash and a submission.
  await fixture.client.run((ctx) => ctx.db.patch('calendars', edited, { version: 2 }));
  await fixture
    .asClient('campus-a')
    .mutation(api.calendars.restoreCalendar, { id: restored, version: 1 });
  await preserveSubmission(fixture, submitted);

  for (const id of [edited, restored, submitted]) {
    const before = await stored(fixture, id);
    await expect(purge(fixture, id, seen), id).rejects.toThrow('mudou desde o inventário');
    expect(await stored(fixture, id)).toEqual(before);
  }
});

test('the migrations drop the revision counters of years without a norm or base events', async () => {
  const fixture = await createNativeFixture();
  const id = await draft(fixture, 'Rascunho fora da lista');
  const revisions = () =>
    fixture.client.run(async (ctx) => await ctx.db.query('catalogueRevisions').collect());
  const before = await revisions();
  const kept = await fixture.client.run(async (ctx) => {
    await ctx.db.insert('catalogueRevisions', { year: 2099, revision: 1 });
    // A year that still has base events keeps its counter, so its revision never restarts.
    await ctx.db.insert('institutionalEvents', {
      code: 'evento-2098',
      year: 2098,
      name: 'Evento sintético',
      start: '2098-03-02',
      end: '2098-03-02',
      effect: 'note',
      category: 'evento',
      evidence: 'Teste',
      modalities: ['integrado'],
      active: true,
    });
    const counter = await ctx.db.insert('catalogueRevisions', { year: 2098, revision: 4 });
    return (await ctx.db.get('catalogueRevisions', counter))!;
  });

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await fixture.client.query(internal.migrations.status, {})).toMatchObject([
    { name: 'migrations:purgeOperationalDrafts', state: 'success', error: null },
    { name: 'migrations:dropRevisionsWithoutNorm', state: 'success', error: null },
  ]);
  expect(await revisions()).toEqual([...before, kept]);
  expect((await stored(fixture, id)).calendar).not.toBeNull();
});
