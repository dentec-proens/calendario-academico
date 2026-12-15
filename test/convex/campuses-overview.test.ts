import assert from 'node:assert/strict';
import { test } from 'vitest';
import { api, internal } from '../../convex/_generated/api.js';
import { campusNames } from '../../src/domain/institution/catalogue.ts';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, seedCourses } from '../helpers/lifecycle.ts';

async function fixture() {
  const f = await createNativeFixture();
  await f.client.run((ctx) =>
    ctx.db.patch(f.ids.users['campus-b'], { role: 'PARECERISTA', campusId: undefined }),
  );
  return {
    ...f,
    reviewer: f.asClient('campus-b'),
    admin: f.asClient('admin'),
    campus: f.asClient('campus-a'),
  };
}

test('campusOverview lists all active campuses with shared 1:1 SEI process, calendars and assignee', async () => {
  const { client, admin, reviewer, campus, ids } = await fixture();

  const created = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Integrado',
      seiProcess: '23411.000123/2026-45',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  await seedCourses({ client }, created.id);
  await act(campus, created.id, 'submit');
  await reviewer.mutation(api.reviews.assumeReview, {
    id: created.id,
    expectedAssigneeId: null,
  });

  // A second calendar for the same campus/year inherits the same SEI process automatically.
  const second = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Graduação',
      offers: [{ kind: 'graduacao', organization: 'semestral' }],
    },
  });
  const secondLoaded = await campus.query(api.calendars.calendar, { id: second.id });
  assert.equal(secondLoaded.seiProcess, '23411.000123/2026-45');

  // Deleted calendars do not appear in the overview.
  const deleted = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Descartado',
      offers: [{ kind: 'subsequente', organization: 'semestral' }],
    },
  });
  await campus.mutation(api.calendars.deleteCalendar, {
    id: deleted.id,
    version: deleted.version,
  });

  const overviewForReviewer = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(overviewForReviewer.year, 2027);
  assert.deepEqual(overviewForReviewer.availableYears, [2027]);
  assert.equal(overviewForReviewer.campuses.length, 2);

  const campusA = overviewForReviewer.campuses.find((item) => item.id === ids.campuses.a);
  const campusB = overviewForReviewer.campuses.find((item) => item.id === ids.campuses.b);
  assert(campusA && campusB);
  assert.equal(campusA.seiProcess, '23411.000123/2026-45');
  assert.equal(campusA.hasPublished, false);
  assert.equal(campusA.manualFlow, null);
  assert.equal(campusA.calendars.length, 2);
  assert.equal(campusA.calendars[0].id, created.id);
  assert.equal(campusA.calendars[0].status, 'enviado');
  assert.equal(campusA.calendars[0].assignee?.id, ids.users['campus-b']);
  assert.equal(campusB.calendars.length, 0);

  const overviewForAdmin = await admin.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(overviewForAdmin.campuses.length, 2);

  await assert.rejects(
    campus.query(api.campuses.campusOverview, { year: 2027 }),
    /Acesso exclusivo/,
  );
});

test('admin and reviewer update the single campus/year SEI independently of manual flow', async () => {
  const { admin, reviewer, campus, ids } = await fixture();

  // Campus accounts cannot call setCampusSei directly (they edit through the calendar flow).
  await assert.rejects(
    campus.mutation(api.campuses.setCampusSei, {
      campusId: ids.campuses.a,
      year: 2027,
      expected: '',
      seiProcess: '23411.000555/2026-01',
    }),
    /Acesso exclusivo/,
  );

  // Reviewer sets the SEI process for campus B before any calendar exists.
  const setByReviewer = await reviewer.mutation(api.campuses.setCampusSei, {
    campusId: ids.campuses.b,
    year: 2027,
    expected: '',
    seiProcess: '23411.009876/2026-10',
  });
  assert.equal(setByReviewer.seiProcess, '23411.009876/2026-10');

  // Marking and clearing manual flow preserves the campus/year SEI process.
  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.b,
    year: 2027,
    manual: true,
    note: 'Tramitado 100% pelo SEI',
  });
  const withManual = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  const campusBManual = withManual.campuses.find((item) => item.id === ids.campuses.b);
  assert.equal(campusBManual?.seiProcess, '23411.009876/2026-10');
  assert.equal(campusBManual?.manualFlow?.note, 'Tramitado 100% pelo SEI');

  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.b,
    year: 2027,
    manual: false,
  });
  const afterClear = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  const campusBAfter = afterClear.campuses.find((item) => item.id === ids.campuses.b);
  assert.equal(campusBAfter?.manualFlow, null);
  assert.equal(campusBAfter?.seiProcess, '23411.009876/2026-10');

  // Admin sets SEI on campus A and a calendar created afterwards inherits it automatically.
  await admin.mutation(api.campuses.setCampusSei, {
    campusId: ids.campuses.a,
    year: 2027,
    expected: '',
    seiProcess: '23411.000777/2026-99',
  });
  const cal = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Integrado',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  const loaded = await campus.query(api.calendars.calendar, { id: cal.id });
  assert.equal(loaded.seiProcess, '23411.000777/2026-99');

  // Optimistic concurrency rejects stale `expected`.
  await assert.rejects(
    reviewer.mutation(api.campuses.setCampusSei, {
      campusId: ids.campuses.a,
      year: 2027,
      expected: '',
      seiProcess: '23411.000888/2026-88',
    }),
    /alterado em outra sessão/,
  );
});

test('only admin can mark, update and clear manual SEI flow and invalid inputs are rejected', async () => {
  const { client, admin, reviewer, campus, ids } = await fixture();

  await assert.rejects(
    reviewer.mutation(api.campuses.setManualFlow, {
      campusId: ids.campuses.b,
      year: 2027,
      manual: true,
    }),
    /Acesso exclusivo/,
  );
  await assert.rejects(
    campus.mutation(api.campuses.setManualFlow, {
      campusId: ids.campuses.b,
      year: 2027,
      manual: true,
    }),
    /Acesso exclusivo/,
  );
  await assert.rejects(
    reviewer.query(api.campuses.campusOverview, { year: 2099 }),
    /Não há norma configurada/,
  );
  await assert.rejects(
    admin.mutation(api.campuses.setCampusSei, {
      campusId: ids.campuses.b,
      year: 2027,
      expected: '',
      seiProcess: 'invalido',
    }),
    /00000\.000000\/0000-00/,
  );
  await assert.rejects(
    admin.mutation(api.campuses.setManualFlow, {
      campusId: ids.campuses.b,
      year: 2027,
      manual: true,
      note: 'x'.repeat(241),
    }),
    /240 caracteres/,
  );

  // Archived campuses stay out of the overview.
  const archivedCampusId = await client.run((ctx) =>
    ctx.db.insert('campuses', { name: 'Campus Arquivado', archived: true }),
  );
  const overview = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(
    overview.campuses.some((item) => item.id === archivedCampusId),
    false,
  );

  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.b,
    year: 2027,
    manual: true,
    note: 'Tramitado no SEI',
  });
  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.b,
    year: 2027,
    manual: false,
  });

  const logs = await admin.query(api.workspace.logs, {
    paginationOpts: { cursor: null, numItems: 20 },
  });
  assert(logs.entries.some((entry) => entry.action.includes('Fluxo manual (SEI) ativado')));
  assert(logs.entries.some((entry) => entry.action.includes('Fluxo manual (SEI) desativado')));
});

test('legacy calendars.seiProcess works with setCampusSei without 409 and clearing never resurrects it', async () => {
  const { client, admin, reviewer, campus, ids } = await fixture();

  // Simulate pre-migration legacy calendars with seiProcess directly on `calendars` and no `campusYears` row.
  const cal1 = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Legado 1',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  const cal2 = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Legado 2',
      offers: [{ kind: 'graduacao', organization: 'semestral' }],
    },
  });
  await client.run(async (ctx) => {
    await ctx.db.patch(cal1.id, { seiProcess: '23411.000111/2026-11' });
    await ctx.db.patch(cal2.id, { seiProcess: '23411.000111/2026-11' });
  });

  // Overview exposes the legacy SEI, and setCampusSei accepts it as `expected` without 409 (B2).
  const before = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(
    before.campuses.find((item) => item.id === ids.campuses.a)?.seiProcess,
    '23411.000111/2026-11',
  );

  await reviewer.mutation(api.campuses.setCampusSei, {
    campusId: ids.campuses.a,
    year: 2027,
    expected: '23411.000111/2026-11',
    seiProcess: '',
  });

  // Clearing keeps the campusYears row authoritative so legacy SEI never comes back (B1).
  const afterClear = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(
    afterClear.campuses.find((item) => item.id === ids.campuses.a)?.seiProcess,
    undefined,
  );
  assert.equal((await campus.query(api.calendars.calendar, { id: cal1.id })).seiProcess, undefined);

  // Toggling manual flow on and off also keeps the cleared SEI absent (never deletes the row).
  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.a,
    year: 2027,
    manual: true,
  });
  await admin.mutation(api.campuses.setManualFlow, {
    campusId: ids.campuses.a,
    year: 2027,
    manual: false,
  });
  const afterToggle = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.equal(
    afterToggle.campuses.find((item) => item.id === ids.campuses.a)?.seiProcess,
    undefined,
  );
});

test('backfillCampusYearSei migrates legacy SEI prioritizing published calendars and clears legacy field', async () => {
  const { client, reviewer, campus, ids } = await fixture();

  const draft = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Rascunho antigo',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  const published = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: ids.campuses.a,
      year: 2027,
      label: 'Publicado',
      offers: [{ kind: 'graduacao', organization: 'semestral' }],
    },
  });
  await client.run(async (ctx) => {
    await ctx.db.patch(draft.id, { seiProcess: '23411.000001/2026-01' });
    await ctx.db.patch(published.id, {
      status: 'vigente',
      seiProcess: '23411.000002/2026-02',
    });
  });

  await client.mutation(internal.migrations.run, {
    fn: 'migrations:backfillCampusYearSei',
  });
  await client.finishInProgressScheduledFunctions();

  const overview = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  const campusA = overview.campuses.find((item) => item.id === ids.campuses.a);
  assert.equal(campusA?.seiProcess, '23411.000002/2026-02');

  const legacyLeft = await client.run(async (ctx) => {
    const d = await ctx.db.get(draft.id);
    const p = await ctx.db.get(published.id);
    return { draft: d?.seiProcess, published: p?.seiProcess };
  });
  assert.equal(legacyLeft.draft, undefined);
  assert.equal(legacyLeft.published, undefined);
});

test('syncCampuses inserts missing canonical campuses without duplicating existing rows', async () => {
  const { client } = await fixture();
  const first = await client.mutation(internal.campuses.syncCampuses, {});
  assert.equal(first.inserted.length, campusNames.length);
  const second = await client.mutation(internal.campuses.syncCampuses, {});
  assert.equal(second.inserted.length, 0);
  assert.equal(second.total, first.total);
});
