import { calendarRecordDates, calendarSaveDates } from '../../web/shared/convex/calendar-dates.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { api, internal } from '../../convex/_generated/api.js';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, seedCourses } from '../helpers/lifecycle.ts';
import { reviewCriteriaFor } from '../../src/domain/reviews/criteria.ts';
import { portalPermissions } from '../../web/portal/permissions.ts';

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

test('reviewer reads across campuses and issues reviews but cannot modify calendars or accounts', async () => {
  const { client, reviewer, admin, campus, ids } = await fixture();
  const record = await campus
    .mutation(api.calendars.createCalendar, {
      body: {
        campusId: ids.campuses.a,
        year: 2027,
        label: 'Cursos integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    })
    .then(calendarRecordDates);
  await seedCourses({ client }, record.id);
  await act(campus, record.id, 'submit');
  const bootstrap = await reviewer.query(api.workspace.bootstrap, {});
  assert.equal(bootstrap.campuses.length, 2);
  assert.equal(bootstrap.users.length, 0);
  assert.equal(
    (await reviewer.query(api.calendars.calendar, { id: record.id }).then(calendarRecordDates)).id,
    record.id,
  );
  const support = await reviewer.query(api.reviews.review, { id: record.id });
  const body = {
    schemaVersion: 7 as const,
    rulesetVersion: support.rulesetVersion,
    baseIdentity: support.baseIdentity,
    submissionId: support.submission!.id,
    revision: 0,
    calendarVersion: record.version,
    catalogueRevision: support.catalogueRevision,
    conclusion: support.initialConclusion,
    entries: reviewCriteriaFor(2027).map((c) => ({
      id: c.id,
      status: 'PENDENTE' as const,
      notes: '',
      reviewed: false,
    })),
  };
  await reviewer.mutation(api.reviews.assumeReview, { id: record.id, expectedAssigneeId: null });
  assert.equal(
    (await reviewer.mutation(api.reviews.saveReview, { id: record.id, body })).revision,
    1,
  );
  assert.match(
    (await reviewer.query(api.reviews.exportReview, { id: record.id, revision: 1 })).text,
    /minuta/i,
  );
  await assert.rejects(campus.query(api.reviews.review, { id: record.id }), /Acesso exclusivo/);
  await assert.rejects(
    reviewer
      .mutation(api.calendars.createCalendar, {
        body: {
          campusId: ids.campuses.b,
          year: 2027,
          label: 'Cursos integrados',
          offers: [{ kind: 'integrado', organization: 'anual' }],
        },
      })
      .then(calendarRecordDates),
    /não podem alterar/,
  );
  await assert.rejects(
    reviewer
      .mutation(api.calendars.saveCalendar, {
        id: record.id,
        body: {
          state: record.state,
          version: record.version,
          catalogueRevision: record.currentCatalogueRevision,
        },
      })
      .then(calendarSaveDates),
    /não podem alterar/,
  );
  await assert.rejects(
    reviewer.mutation(api.calendars.deleteCalendar, { id: record.id, version: record.version }),
    /não podem alterar/,
  );
  await assert.rejects(
    reviewer.mutation(api.calendars.restoreCalendar, { id: record.id, version: record.version }),
    /não podem alterar/,
  );
  await assert.rejects(
    reviewer.mutation(api.calendars.createCalendarVersion, { id: record.id }),
    /não podem alterar/,
  );
  await assert.rejects(
    reviewer.mutation(api.campuses.setManualFlow, {
      campusId: ids.campuses.a,
      year: 2027,
      manual: true,
    }),
    /Acesso exclusivo/,
  );
  const overview = await reviewer.query(api.campuses.campusOverview, { year: 2027 });
  assert.ok(overview.campuses.length >= 2);
  await assert.rejects(
    reviewer.mutation(api.access.members.updateMemberRole, {
      expected: { role: 'CAMPUS', campusId: ids.campuses.a },
      id: ids.users['campus-a'],
      role: 'ADMIN',
    }),
    /Acesso exclusivo/,
  );
  await assert.rejects(
    reviewer.query(api.workspace.logs, { paginationOpts: { cursor: null, numItems: 10 } }),
    /não podem alterar/,
  );
  await assert.rejects(
    campus.mutation(api.access.members.updateMemberRole, {
      expected: { role: 'CAMPUS', campusId: ids.campuses.a },
      id: ids.users['campus-a'],
      role: 'ADMIN',
    }),
    /Acesso exclusivo/,
  );
  assert.equal((await admin.query(api.reviews.review, { id: record.id })).review?.revision, 1);
  assert.equal((await client.run((ctx) => ctx.db.get(record.id)))?.version, record.version);
});

test('profile updates preserve credentials, audit changes and revoke prior sessions', async () => {
  const { client, admin, campus, ids } = await fixture();
  await client.run((ctx) =>
    ctx.db.insert('authAccounts', {
      userId: ids.users['campus-a'],
      provider: 'password',
      providerAccountId: 'a@ifpr.edu.br',
      secret: 'synthetic-preserved-hash',
    }),
  );
  await admin.mutation(api.access.members.updateMemberRole, {
    expected: { role: 'CAMPUS', campusId: ids.campuses.a },
    id: ids.users['campus-a'],
    role: 'PARECERISTA',
  });
  const row = await client.run((ctx) => ctx.db.get(ids.users['campus-a']));
  assert.equal(row?.role, 'PARECERISTA');
  assert.equal(row?.campusId, undefined);
  assert.equal(
    (await client.run((ctx) => ctx.db.query('authAccounts').first()))?.secret,
    'synthetic-preserved-hash',
  );
  await assert.rejects(campus.query(api.workspace.bootstrap, {}), /Entre com sua conta/);
  assert.equal(
    (await client.run((ctx) => ctx.db.query('audit').first()))?.action,
    'UPDATE_MEMBER_ROLE',
  );
  await assert.rejects(
    admin.mutation(api.access.members.updateMemberRole, {
      expected: { role: 'PARECERISTA', campusId: null },
      id: ids.users['campus-a'],
      role: 'CAMPUS',
    }),
    /campus ativo/,
  );
  await admin.mutation(api.access.members.updateMemberRole, {
    expected: { role: 'PARECERISTA', campusId: null },
    id: ids.users['campus-a'],
    role: 'CAMPUS',
    campusId: ids.campuses.b,
  });
  assert.equal(
    (await client.run((ctx) => ctx.db.get(ids.users['campus-a'])))?.campusId,
    ids.campuses.b,
  );
});

test('last active administrator cannot lose the ADMIN profile', async () => {
  const { admin, ids } = await fixture();
  await assert.rejects(
    admin.mutation(api.access.members.updateMemberRole, {
      expected: { role: 'ADMIN', campusId: null },
      id: ids.users.admin,
      role: 'PARECERISTA',
    }),
    /manter um administrador ativo/,
  );
  await admin.mutation(api.access.members.updateMemberRole, {
    expected: { role: 'CAMPUS', campusId: ids.campuses.a },
    id: ids.users['campus-a'],
    role: 'ADMIN',
  });
  await admin.mutation(api.access.members.updateMemberRole, {
    expected: { role: 'ADMIN', campusId: null },
    id: ids.users.admin,
    role: 'PARECERISTA',
  });
  await assert.rejects(admin.query(api.workspace.bootstrap, {}), /Entre com sua conta/);
});

test('new reviewers have institutional scope without a campus', async () => {
  const { admin } = await fixture();
  const member = await admin.mutation(internal.access.members.createMemberRecord, {
    data: {
      name: 'Parecerista',
      email: 'parecer@ifpr.edu.br',
      role: 'PARECERISTA',
      loginMethod: 'local',
    },
    secret: 'synthetic',
  });
  assert.equal(member.role, 'PARECERISTA');
  assert.equal(member.campusId, null);
});

test('portal capabilities separate reviewing, calendar editing and account administration', () => {
  assert.equal(portalPermissions('PARECERISTA').reviewCalendars, true);
  assert.equal(portalPermissions('PARECERISTA').editCalendars, false);
  assert.equal(portalPermissions('PARECERISTA').manageAccounts, false);
  assert.equal(portalPermissions('CAMPUS').reviewCalendars, false);
  assert.equal(portalPermissions('CAMPUS').selectCampus, false);
  assert.equal(portalPermissions('CAMPUS').editCalendars, true);
  assert.equal(portalPermissions('ADMIN').manageAccounts, true);
});

test('campus reads the live calendars of another campus but changes none of them', async () => {
  const { admin, campus, ids } = await fixture();
  const body = {
    campusId: ids.campuses.b,
    year: 2027,
    label: 'Cursos integrados',
    offers: [{ kind: 'integrado' as const, organization: 'anual' as const }],
  };
  const other = await admin
    .mutation(api.calendars.createCalendar, { body })
    .then(calendarRecordDates);
  await assert.rejects(
    campus.mutation(api.calendars.createCalendar, { body }).then(calendarRecordDates),
    /Registro não encontrado/,
  );
  assert.equal(
    (await campus.query(api.calendars.calendar, { id: other.id }).then(calendarRecordDates)).id,
    other.id,
  );
  const page = await campus.query(api.calendars.calendarPage, {
    campusId: ids.campuses.b,
    paginationOpts: { numItems: 10, cursor: null },
  });
  assert.deepEqual(
    page.page.map((item) => item.id),
    [other.id],
  );
  // Who did what stays with the calendar's own campus.
  await assert.rejects(
    campus.query(api.calendars.history, {
      id: other.id,
      paginationOpts: { numItems: 10, cursor: null },
    }),
    /Registro não encontrado/,
  );
  await assert.rejects(
    campus
      .mutation(api.calendars.saveCalendar, {
        id: other.id,
        body: {
          version: other.version,
          catalogueRevision: other.currentCatalogueRevision,
          state: other.state,
        },
      })
      .then(calendarSaveDates),
    /Registro não encontrado/,
  );
  await assert.rejects(act(campus, other.id, 'submit'), /Registro não encontrado/);
  await assert.rejects(
    campus.mutation(api.calendars.deleteCalendar, { id: other.id, version: other.version }),
    /Registro não encontrado/,
  );
  await assert.rejects(
    campus.mutation(api.access.members.removeMember, { id: ids.users['campus-b'] }),
    /Acesso exclusivo/,
  );
  await assert.rejects(
    campus.mutation(api.campuses.setManualFlow, {
      campusId: ids.campuses.a,
      year: 2027,
      manual: true,
    }),
    /Acesso exclusivo/,
  );
  await assert.rejects(
    campus.query(api.campuses.campusOverview, { year: 2027 }),
    /Acesso exclusivo/,
  );
  await admin.mutation(api.calendars.deleteCalendar, { id: other.id, version: other.version });
  // The trash of another campus stays closed: neither its calendars nor its list.
  await assert.rejects(
    campus.query(api.calendars.calendar, { id: other.id }),
    /Registro não encontrado/,
  );
  await assert.rejects(
    campus.query(api.calendars.calendarPage, {
      campusId: ids.campuses.b,
      deleted: true,
      paginationOpts: { numItems: 10, cursor: null },
    }),
    /Registro não encontrado/,
  );
  await assert.rejects(
    campus.mutation(api.calendars.restoreCalendar, { id: other.id, version: other.version }),
    /Registro não encontrado/,
  );
  await admin.mutation(api.calendars.restoreCalendar, { id: other.id, version: other.version });
  assert.equal(
    (await admin.query(api.calendars.calendar, { id: other.id }).then(calendarRecordDates)).id,
    other.id,
  );
});

test('concurrent profile edits compare the original role and campus atomically', async () => {
  const { client, admin, ids } = await fixture();
  const expected = { role: 'CAMPUS' as const, campusId: ids.campuses.a };
  await admin.mutation(api.access.members.updateMemberRole, {
    id: ids.users['campus-a'],
    expected,
    role: 'CAMPUS',
    campusId: ids.campuses.b,
  });
  const afterFirst = await client.run((ctx) => ctx.db.get(ids.users['campus-a']));
  await assert.rejects(
    admin.mutation(api.access.members.updateMemberRole, {
      id: ids.users['campus-a'],
      expected,
      role: 'PARECERISTA',
      campusId: null,
    }),
    /perfil mudou em outra sessão/,
  );
  assert.deepEqual(await client.run((ctx) => ctx.db.get(ids.users['campus-a'])), afterFirst);
  await admin.mutation(api.access.members.updateMemberRole, {
    id: ids.users['campus-a'],
    expected: { role: 'CAMPUS', campusId: ids.campuses.b },
    role: 'PARECERISTA',
    campusId: null,
  });
  await assert.rejects(
    admin.mutation(api.access.members.updateMemberRole, {
      id: ids.users['campus-a'],
      expected: { role: 'CAMPUS', campusId: ids.campuses.b },
      role: 'ADMIN',
      campusId: null,
    }),
    /perfil mudou em outra sessão/,
  );
  assert.equal((await client.run((ctx) => ctx.db.get(ids.users['campus-a'])))?.role, 'PARECERISTA');
});

test('the review queue reports each parecer state without exposing it to campus accounts', async () => {
  const { client, reviewer, campus, ids } = await fixture();
  const record = await campus
    .mutation(api.calendars.createCalendar, {
      body: {
        campusId: ids.campuses.a,
        year: 2027,
        label: 'Cursos integrados',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    })
    .then(calendarRecordDates);
  const queue = async (status: 'enviado' | 'em_revisao' = 'enviado') =>
    (
      await reviewer.query(api.reviews.reviewQueue, {
        status,
        paginationOpts: { cursor: null, numItems: 10 },
      })
    ).page.find((item) => item.id === record.id)?.review;
  assert.equal(await queue(), undefined, 'a draft never reaches the queue');
  await seedCourses({ client }, record.id);
  await act(campus, record.id, 'submit');
  assert.equal(await queue(), null);
  const support = await reviewer.query(api.reviews.review, { id: record.id });
  const criteria = reviewCriteriaFor(2027);
  await reviewer.mutation(api.reviews.assumeReview, { id: record.id, expectedAssigneeId: null });
  await reviewer.mutation(api.reviews.saveReview, {
    id: record.id,
    body: {
      schemaVersion: 7 as const,
      rulesetVersion: support.rulesetVersion,
      baseIdentity: support.baseIdentity,
      revision: 0,
      calendarVersion: record.version,
      catalogueRevision: support.catalogueRevision,
      conclusion: support.initialConclusion,
      submissionId: support.submission!.id,
      entries: criteria.map((c, index) => ({
        id: c.id,
        status: index === 0 ? ('ATENDIDO' as const) : ('PENDENTE' as const),
        notes: '',
        reviewed: index === 0,
      })),
    },
  });
  assert.equal(await queue(), undefined, 'the first save starts the review');
  assert.deepEqual(
    { ...(await queue('em_revisao')), updatedAt: undefined },
    {
      revision: 1,
      reviewerName: await client.run(
        async (ctx) => (await ctx.db.get(ids.users['campus-b']))!.name,
      ),
      updatedAt: undefined,
      reviewed: 1,
      total: criteria.length,
      calendarChanged: false,
      otherSubmission: false,
      rulesChanged: false,
      reopened: null,
    },
  );
  await client.run((ctx) => ctx.db.patch(record.id, { version: record.version + 1 }));
  assert.equal((await queue('em_revisao'))?.calendarChanged, true);
  await assert.rejects(
    campus.query(api.reviews.reviewQueue, { paginationOpts: { cursor: null, numItems: 10 } }),
    /Acesso exclusivo/,
  );
});
