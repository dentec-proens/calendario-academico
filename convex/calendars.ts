import { readCalendarOfferInput } from '../src/domain/calendar/normalization/input.ts';
import { prepareOfferCalendarSave } from '../src/domain/calendar/prepare-save';
import {
  offerCalendarContent,
  normalizeOfferCalendar,
} from '../src/domain/calendar/normalization/normalize';
import { kinds, nextOfferId } from '../src/domain/calendar/offers';
import { calendarSchemaVersion, type CalendarOffer } from '../src/domain/calendar/model';
import { equalValues } from '../src/shared/equal';
import { assertWritesOpen } from './lib/maintenance';
import { hasPublishedCalendar, resolveCampusYearSei, writeCampusYearSei } from './lib/campusYears';
import {
  assertCalendarYear,
  equivalentRulesets,
  policyFor,
  rulesetVersion,
} from '../src/domain/policies/registry';
import { withPedagogicalMeetingsMerged } from '../src/domain/calendar/normalization/pedagogical-meetings';
import { withRetiredActivitiesDropped } from '../src/domain/calendar/normalization/retired-activities';
import { withUnreachedOffersDropped } from '../src/domain/calendar/normalization/offer-kinds';
import { query, mutation } from './_generated/server';
import { requireNativeUser } from './access/identity';
import { calendarRow, campusName, contents, summary } from './calendars/model';
import { applyTransition } from './calendars/transitions';
import { calendarName, normalizeLabel } from '../src/domain/calendar/label';
import { normalizeIdentity } from '../src/domain/calendar/identity';
import type { Member } from './access/contracts';
import {
  baseRecord,
  calendarMatchesSearch,
  calendarQuery,
  calendarSummaries,
  fullRecord,
} from './calendars/record';
import {
  assertLabel,
  campusYearCalendars,
  decisionsFor,
  lifecycleRole,
  lineage,
} from './calendars/lifecycle';
import {
  canCreateVersion,
  isDeletable,
  isEditable,
  nextSei,
  seiRefusal,
  statusLabels,
} from '../src/domain/calendar/lifecycle';
import * as contracts from './contracts';
import { logEntry, readCalendarHistory } from './audit';
import { appendAudit } from './lib/audit';
import { calendarEditor, assertCampus, ownsCampus, reviewer } from './lib/authorization';
import { pageBound } from './lib/pagination';
import { domainRule, fail, iso, clean } from './lib/shared';
import type { Doc, Id } from './_generated/dataModel';
import * as validators from './validators';
import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import { v, type Infer } from 'convex/values';

const idArgs = { id: v.id('calendars') };
const maximumSearchLength = 200;
const ok = v.object({ ok: v.boolean() });

/** Autosave, base synchronization and offer corrections never write to a locked calendar. */
function assertEditableStatus(status: Doc<'calendars'>['status']) {
  if (!isEditable(status))
    fail(
      `O calendário está ${statusLabels[status].toLowerCase()} e não pode ser alterado. ${status === 'enviado' ? 'Recolha o envio para editar.' : status === 'vigente' ? 'Crie uma nova versão para alterá-lo.' : status === 'arquivado' ? 'Um calendário arquivado fica apenas para consulta.' : 'Aguarde a devolução para editar.'}`,
      409,
    );
}

/**
 * A page of the calendars the person may read. The situation is an equality the database can
 * filter, so its pages stay full. The search folds accents and also reads the campus name, which
 * no index or filter expression can do, so it filters each page after reading it: a page may come
 * back short or empty while `isDone` is false, and the client keeps reading until the list fills.
 * Every calendar in scope is reachable, each call reads at most `numItems` of them, and only the
 * matches pay for the summary. The reactive page boundaries stay Convex's own.
 */
export const calendarPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    deleted: v.optional(v.boolean()),
    campusId: v.optional(v.id('campuses')),
    status: v.optional(validators.calendarStatus),
    search: v.optional(v.string()),
  },
  returns: paginationResultValidator(contracts.summary),
  handler: async (ctx, { paginationOpts, deleted, campusId, status, search }) => {
    const { user } = await requireNativeUser(ctx);
    pageBound(paginationOpts.numItems);
    const scope = calendarQuery(ctx, user, deleted === true, campusId).order('desc');
    const result = await (
      status ? scope.filter((q) => q.eq(q.field('status'), status)) : scope
    ).paginate(paginationOpts);
    const query = search?.slice(0, maximumSearchLength) ?? '';
    const campuses = new Map<Id<'campuses'>, Promise<Doc<'campuses'> | null>>();
    const readCampus = (id: Id<'campuses'>) => {
      const campus = campuses.get(id) ?? ctx.db.get(id);
      campuses.set(id, campus);
      return campus;
    };
    const page = await Promise.all(
      result.page.map(async (row) => {
        const campus = await readCampus(row.campusId);
        if (!campus) fail('Campus não encontrado.', 404);
        const seiProcess = query
          ? await resolveCampusYearSei(ctx, row.campusId, row.year, row.seiProcess)
          : undefined;
        return calendarMatchesSearch(row, campus, query, seiProcess)
          ? summary(ctx, row, campus, ownsCampus(user, row.campusId))
          : null;
      }),
    );
    return { ...result, page: page.filter((item) => item !== null) };
  },
});

export const calendar = query({
  args: idArgs,
  returns: contracts.calendarDto,
  handler: async (ctx, { id }) => fullRecord(ctx, (await requireNativeUser(ctx)).user, id),
});

export const history = query({
  args: { id: v.id('calendars'), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(logEntry),
  handler: async (ctx, { id, paginationOpts }) => {
    pageBound(paginationOpts.numItems);
    const { user } = await requireNativeUser(ctx);
    await calendarRow(ctx, user, id);
    return readCalendarHistory(ctx, id, paginationOpts);
  },
});

export const trash = query({
  args: {},
  returns: v.object({ calendars: v.array(contracts.summary) }),
  handler: async (ctx) => ({
    calendars: await calendarSummaries(ctx, (await requireNativeUser(ctx)).user, true),
  }),
});

export const createCalendar = mutation({
  args: { body: contracts.createInput },
  returns: contracts.calendarDto,
  handler: async (ctx, { body }) => {
    const now = Date.now();
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const campus = await ctx.db.get(body.campusId);
    if (!campus || campus.archived) fail('Campus inválido.');
    assertCampus(user, campus._id);
    // Before normalization, which reads the year's norm: the refusal names the years that have one.
    domainRule(() => assertCalendarYear(body.year));
    const offers: CalendarOffer[] = [];
    for (const offer of body.offers)
      offers.push({
        ...offer,
        id: nextOfferId({ offers, periods: [], events: [] }, offer.kind),
        delivery: 'presencial',
      });
    const state = domainRule(() =>
      normalizeOfferCalendar({
        schemaVersion: calendarSchemaVersion,
        year: body.year,
        campus: campus.name,
        offers,
        weekdays: [],
        weekConfirmed: false,
        periods: [],
        events: [],
      }),
    ) as validators.DomainState;
    const label = domainRule(() => normalizeLabel(body.label));
    const seiProcess = domainRule(() => nextSei('rascunho', body.seiProcess ?? ''));
    if (seiProcess) {
      const existingSei = await resolveCampusYearSei(ctx, campus._id, body.year);
      if (existingSei !== seiProcess) {
        const published = await hasPublishedCalendar(ctx, campus._id, body.year);
        if (published && user.role !== 'ADMIN')
          fail('Depois da publicação, só a administração corrige o processo SEI.', 403);
        await writeCampusYearSei(ctx, {
          campusId: campus._id,
          year: body.year,
          seiProcess,
          user,
        });
        await appendAudit(
          ctx,
          user,
          'UPDATE_CAMPUS_SEI',
          { type: 'campus', id: campus._id },
          {
            campusId: campus._id,
            details: existingSei
              ? `${campus.name} · ${body.year} · ${existingSei} → ${seiProcess}`
              : `${campus.name} · ${body.year} · SEI nº ${seiProcess}`,
          },
        );
      }
    }
    const id = await ctx.db.insert('calendars', {
      campusId: campus._id,
      year: body.year,
      offerKinds: kinds(state),
      status: 'rascunho',
      statusRevision: 0,
      label,
      // Identity is filled in the editor; courses are required only to submit.
      courses: '',
      classes: '',
      shifts: '',
      version: 1,
      updatedAt: now,
      statusAt: now,
    });
    // Checked against the inserted row, which the rule leaves out; a refusal rolls back the insert.
    await assertLabel(ctx, (await ctx.db.get(id))!);
    // Only what the campus wrote: the base and the rules are read live until the publication.
    await ctx.db.insert('calendarContents', {
      calendarId: id,
      state: offerCalendarContent(state) as validators.ContentState,
    });
    await appendAudit(
      ctx,
      user,
      'CREATE_CALENDAR',
      { type: 'calendar', id },
      { calendarId: id, campusId: campus._id, version: 1 },
    );
    return fullRecord(ctx, user, id);
  },
});

export const saveCalendar = mutation({
  args: { ...idArgs, body: contracts.saveInput },
  returns: contracts.saveResult,
  handler: async (ctx, { id, body }): Promise<Infer<typeof contracts.saveResult>> => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const { row, status, content, record, base } = await baseRecord(ctx, user, id);
    if (row.version !== body.version) fail('Há versão mais recente. Reabra o calendário.', 409);
    assertEditableStatus(status);
    // The rules are checked as the client applied them; they are not stored until publication.
    if (
      !equivalentRulesets(
        body.state.rulesetVersion,
        rulesetVersion({ year: row.year, offers: body.state.offers }),
      )
    )
      fail(
        'O conjunto de regras mudou. Atualize a aplicação e confira o preenchimento antes de salvar.',
        409,
      );
    const proposedState = domainRule(() => readCalendarOfferInput(body.state));
    const prepared = domainRule(() =>
      prepareOfferCalendarSave(record.state, proposedState, {
        storedContent: clean(content.state),
        catalogue: base,
        // Only a draft drops an offer: a returned calendar keeps the offers its submission covered.
        allowOfferRemoval: status === 'rascunho',
      }),
    );
    // Convex validators constrain the transport; domain normalization preserves those literals.
    const state = prepared.state as validators.DomainState;
    // Only what the campus wrote is saved. The base and the rules stay the ones in force, read live
    // until the publication freezes them, so neither a new catalogue nor new rules make a version.
    if (prepared.unchanged) {
      if (!equalValues(row.offerKinds, prepared.offerKinds))
        await ctx.db.patch(id, { offerKinds: prepared.offerKinds });
      const current = await baseRecord(ctx, user, id);
      return {
        base: current.compatibility.dto,
        version: row.version,
        state: current.record.state,
        updatedAt: iso(row.updatedAt),
        unchanged: true,
        readiness: current.readiness,
      };
    }
    await ctx.db.patch(content._id, { state: prepared.content as validators.ContentState });
    await ctx.db.patch(id, {
      offerKinds: kinds(state),
      version: row.version + 1,
      updatedAt: Date.now(),
    });
    await appendAudit(
      ctx,
      user,
      'SAVE_CALENDAR',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version + 1 },
    );
    const saved = await baseRecord(ctx, user, id);
    return {
      base: saved.compatibility.dto,
      version: saved.row.version,
      state: saved.record.state,
      updatedAt: saved.record.updatedAt,
      readiness: saved.readiness,
    };
  },
});

/**
 * Courses, classes and shifts describe the calendar without being part of its content:
 * they keep the content version, so an open editor never sees this change as a conflict.
 * `expected` is the identity the form started from, so a change from another session is
 * reported instead of overwritten.
 */
export const updateCalendarIdentity = mutation({
  args: { ...idArgs, expected: contracts.identityInput, body: contracts.identityInput },
  returns: ok,
  handler: async (ctx, { id, expected, body }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const row = await calendarRow(ctx, user, id);
    assertEditableStatus(row.status);
    const next = domainRule(() => normalizeIdentity(body));
    const stored = domainRule(() =>
      normalizeIdentity({
        courses: row.courses,
        classes: row.classes,
        shifts: row.shifts,
      }),
    );
    if (equalValues(next, stored)) return { ok: true };
    if (
      !equalValues(
        domainRule(() => normalizeIdentity(expected)),
        stored,
      )
    )
      fail(
        'A identificação foi alterada em outra sessão. Descarte as alterações para ver os valores atuais e edite novamente.',
        409,
      );
    await ctx.db.patch(id, { ...next, updatedAt: Date.now() });
    await appendAudit(
      ctx,
      user,
      'UPDATE_CALENDAR_IDENTITY',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version },
    );
    return { ok: true };
  },
});

/**
 * Year and campus stay fixed in the name; only its label changes, with the concurrency check of
 * the identity and without a new content version. The name is not part of what a submission
 * fixes or the review judges, so the administration may correct it in any state; the campus
 * renames only while it edits. It is required and tells the calendar apart from the others of
 * its campus and year.
 */
export const renameCalendar = mutation({
  args: { ...idArgs, expected: v.string(), label: v.string() },
  returns: ok,
  handler: async (ctx, { id, expected, label }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const row = await calendarRow(ctx, user, id);
    if (user.role !== 'ADMIN') assertEditableStatus(row.status);
    const next = domainRule(() => normalizeLabel(label));
    const stored = row.label ?? '';
    if (next === stored) return { ok: true };
    if (domainRule(() => normalizeLabel(expected)) !== stored)
      fail(
        'O nome foi alterado em outra sessão. Descarte as alterações para ver o nome atual e edite novamente.',
        409,
      );
    await assertLabel(ctx, row, next);
    await ctx.db.patch(id, { label: next, updatedAt: Date.now() });
    await appendAudit(
      ctx,
      user,
      'RENAME_CALENDAR',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version },
    );
    return { ok: true };
  },
});

/**
 * The SEI process, outside what a submission fixes or the review judges: it changes without a new
 * content version, without touching "Última alteração", and without asking for a resubmission or
 * a reassessment. The campus, the reviewers and the administration change it as `seiRefusal`
 * allows, with the concurrency check of the name.
 */
export const updateCalendarSei = mutation({
  args: { ...idArgs, expected: v.string(), seiProcess: v.string() },
  returns: ok,
  handler: async (ctx, { id, expected, seiProcess }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    const row = await calendarRow(ctx, user, id);
    const effectiveStatus =
      row.status !== 'vigente' && (await hasPublishedCalendar(ctx, row.campusId, row.year))
        ? 'vigente'
        : row.status;
    const refusal = seiRefusal(effectiveStatus, lifecycleRole(user));
    if (refusal) fail(refusal, 403);
    const next = domainRule(() => nextSei(effectiveStatus, seiProcess));
    const stored = (await resolveCampusYearSei(ctx, row.campusId, row.year, row.seiProcess)) ?? '';
    if ((next ?? '') === stored) return { ok: true };
    if (expected.trim() !== stored)
      fail(
        'O processo SEI foi alterado em outra sessão. Descarte as alterações para ver o número atual e edite novamente.',
        409,
      );
    await writeCampusYearSei(ctx, {
      campusId: row.campusId,
      year: row.year,
      seiProcess: next,
      user,
    });
    if (row.seiProcess !== undefined) {
      await ctx.db.patch(id, { seiProcess: undefined });
    }
    await appendAudit(
      ctx,
      user,
      'UPDATE_CALENDAR_SEI',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version, details: next ?? '' },
    );
    return { ok: true };
  },
});

export const deleteCalendar = mutation({
  args: { ...idArgs, version: v.number() },
  returns: ok,
  handler: async (ctx, { id, version }) => {
    const now = Date.now();
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const row = await calendarRow(ctx, user, id);
    if (row.version !== version)
      fail('O calendário foi alterado. Atualize a lista antes de excluir.', 409);
    const status = row.status;
    if (!isDeletable(status))
      fail(
        `Um calendário ${statusLabels[status].toLowerCase()} não pode ir para a lixeira. Somente rascunhos e calendários devolvidos podem ser excluídos.`,
        409,
      );
    // A deleted returned calendar becomes a draft; its submissions stay.
    await ctx.db.patch(id, {
      deletedAt: now,
      deletedBy: user.id,
      offerKinds: row.offerKinds,
      ...(status === 'devolvido'
        ? {
            status: 'rascunho' as const,
            statusRevision: row.statusRevision + 1,
            statusAt: now,
            currentSubmissionId: undefined,
          }
        : {}),
    });
    await appendAudit(
      ctx,
      user,
      'DELETE_CALENDAR',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version },
    );
    return { ok: true };
  },
});

export const restoreCalendar = mutation({
  args: { ...idArgs, version: v.number() },
  returns: ok,
  handler: async (ctx, { id, version }) => {
    const now = Date.now();
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const row = await calendarRow(ctx, user, id, true);
    if (!row.deletedAt) fail('Calendário já está ativo.', 409);
    if (row.version !== version)
      fail('O calendário foi alterado. Atualize a lixeira antes de restaurar.', 409);
    // Always a draft, even for a row not deleted by this app.
    await ctx.db.patch(id, {
      deletedAt: undefined,
      deletedBy: undefined,
      offerKinds: row.offerKinds,
      ...(row.status === 'rascunho'
        ? {}
        : {
            status: 'rascunho' as const,
            statusRevision: row.statusRevision + 1,
            statusAt: now,
            currentSubmissionId: undefined,
          }),
    });
    await appendAudit(
      ctx,
      user,
      'RESTORE_CALENDAR',
      { type: 'calendar', id },
      { calendarId: id, campusId: row.campusId, version: row.version },
    );
    return { ok: true };
  },
});

export const transitionCalendar = mutation({
  args: {
    ...idArgs,
    from: validators.calendarStatus,
    statusRevision: v.number(),
    action: validators.lifecycleAction,
    version: v.optional(v.number()),
    /**
     * Ignored: sent by tabs opened before a submission stopped being refused for a changed base.
     * It stays accepted for this release so that their validation does not fail.
     */
    baseIdentity: v.optional(v.string()),
    note: v.optional(v.string()),
    sei: v.optional(v.string()),
    /** Other calendars in force of the campus and year that a publication replaces. */
    replaces: v.optional(v.array(v.id('calendars'))),
    /** Concluding or returning: the reassessment after a change of calendar, base or submission. */
    reassessed: v.optional(v.boolean()),
    /** With `reassessed`: the parecer revision the reviewer saw when confirming. */
    reviewRevision: v.optional(v.number()),
  },
  returns: v.object({ status: validators.calendarStatus, statusRevision: v.number() }),
  handler: async (ctx, args) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    // The review starts only with the first saved review of the submission.
    if (args.action === 'startReview')
      fail('A revisão começa ao salvar o parecer deste envio.', 409);
    return applyTransition(ctx, user, args);
  },
});

/** A published calendar is never edited in place: its next version starts as a new draft. */
export const createCalendarVersion = mutation({
  args: idArgs,
  returns: contracts.calendarDto,
  handler: async (ctx, { id }) => {
    const now = Date.now();
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    calendarEditor(user);
    const row = await calendarRow(ctx, user, id);
    if (!canCreateVersion(row.status, lifecycleRole(user)))
      fail('Somente um calendário vigente pode originar uma nova versão.', 409);
    const content = await contents(ctx, id);
    const copy = await ctx.db.insert('calendars', {
      campusId: row.campusId,
      year: row.year,
      offerKinds: row.offerKinds,
      status: 'rascunho',
      statusRevision: 0,
      ...(row.label ? { label: row.label } : {}),
      derivedFrom: row._id,
      courses: row.courses,
      classes: row.classes,
      shifts: row.shifts,
      version: 1,
      updatedAt: now,
      statusAt: now,
    });
    // The review and the base frozen by the publication belong to the published calendar and are
    // not copied: the new draft follows the base and the rules in force, like any other.
    // A published content may predate a merge or a retirement of activities, or reach offers an
    // activity no longer addresses; the new draft starts merged and without those dates or offers.
    const policy = policyFor(row.year);
    const written = withUnreachedOffersDropped(
      withRetiredActivitiesDropped(withPedagogicalMeetingsMerged(content.state, policy), policy),
      policy,
    );
    await ctx.db.insert('calendarContents', { calendarId: copy, state: written });
    await appendAudit(
      ctx,
      user,
      'CREATE_CALENDAR_VERSION',
      { type: 'calendar', id: copy },
      { calendarId: copy, campusId: row.campusId, version: 1, details: `Derivado de ${row._id}` },
    );
    return fullRecord(ctx, user, copy);
  },
});

function submissionItem(user: Member, row: Doc<'calendarSubmissions'>) {
  return {
    id: row._id,
    calendarId: row.calendarId,
    sequence: row.sequence,
    submittedAt: iso(row.submittedAt),
    submittedBy: row.submittedBy.name,
    submittedFrom: row.submittedFrom,
    ...(row.previousSubmissionId ? { previousSubmissionId: row.previousSubmissionId } : {}),
    contentVersion: row.contentVersion,
    decisions: decisionsFor(user, row.decisions).map((decision) => ({
      ...decision,
      at: iso(decision.at),
    })),
  };
}

/**
 * The submissions of a calendar, metadata only, and the default comparison bases: the last
 * returned submission on a resubmission, or the published submission of its origin on the first
 * submission of a new version, whether or not the origin is still in force.
 */
export const calendarSubmissions = query({
  args: { ...idArgs, paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(contracts.submissionListItem),
    isDone: v.boolean(),
    continueCursor: v.string(),
    defaultBases: v.array(v.id('calendarSubmissions')),
    related: v.array(
      v.object({
        submissionId: v.id('calendarSubmissions'),
        calendarId: v.id('calendars'),
        name: v.string(),
      }),
    ),
  }),
  handler: async (ctx, { id, paginationOpts }) => {
    const { user } = await requireNativeUser(ctx);
    pageBound(paginationOpts.numItems);
    const row = await calendarRow(ctx, user, id);
    const result = await ctx.db
      .query('calendarSubmissions')
      .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', id))
      .order('desc')
      .paginate(paginationOpts);
    const chain = await lineage(ctx, row);
    const campus = await campusName(ctx, row);
    const related = chain
      .slice(1)
      .filter((ancestor) => ancestor.publishedSubmissionId)
      .map((ancestor) => ({
        submissionId: ancestor.publishedSubmissionId!,
        calendarId: ancestor._id,
        name: calendarName(ancestor.year, campus, ancestor.label),
      }));
    const current = row.currentSubmissionId ? await ctx.db.get(row.currentSubmissionId) : null;
    let defaultBases: Doc<'calendarSubmissions'>['_id'][] = [];
    if (row.status === 'devolvido' && current) defaultBases = [current._id];
    else if (current?.previousSubmissionId) defaultBases = [current.previousSubmissionId];
    else if (current && chain[1]?.publishedSubmissionId)
      defaultBases = [chain[1].publishedSubmissionId];
    return {
      page: result.page.map((submission) => submissionItem(user, submission)),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      defaultBases,
      related,
    };
  },
});

/** The copy of one submission, for the comparison computed in the browser. */
export const submissionContent = query({
  args: { ...idArgs, submissionId: v.id('calendarSubmissions') },
  returns: contracts.submissionContentDto,
  handler: async (ctx, { id, submissionId }) => {
    const { user } = await requireNativeUser(ctx);
    const row = await calendarRow(ctx, user, id);
    const submission = await ctx.db.get(submissionId);
    // Identifiers alone never reach another calendar's or campus's submissions.
    const chain = new Set((await lineage(ctx, row)).map((item) => item._id));
    if (!submission || !chain.has(submission.calendarId)) fail('Envio não encontrado.', 404);
    const owner = await ctx.db.get(submission.calendarId);
    if (!owner) fail('Envio não encontrado.', 404);
    return clean({
      ...submissionItem(user, submission),
      state: { ...submission.state, year: owner.year, campus: submission.campusName },
      catalogueRevision: submission.catalogueRevision,
      institutionalSnapshot: submission.institutionalSnapshot,
      offerKinds: submission.offerKinds,
    });
  },
});

/**
 * What a publication replaces, for the administration to decide before publishing: the origin of
 * a new version, replaced while still in force, and every other calendar in force of the campus
 * and year, each of which the administration replaces or keeps.
 */
export const replacementPreview = query({
  args: idArgs,
  returns: v.object({
    origin: v.union(
      v.null(),
      v.object({
        id: v.id('calendars'),
        name: v.string(),
        status: validators.calendarStatus,
        successorName: v.optional(v.string()),
      }),
    ),
    others: v.array(
      v.object({
        id: v.id('calendars'),
        name: v.string(),
        offerKinds: v.array(validators.modality),
        courses: v.string(),
      }),
    ),
    /** What the campus or the reviewers informed; the publication confirms or corrects it. */
    seiProcess: v.string(),
  }),
  handler: async (ctx, { id }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    const row = await calendarRow(ctx, user, id);
    const campus = await campusName(ctx, row);
    const all = await campusYearCalendars(ctx, row);
    const name = (other: Doc<'calendars'>) => calendarName(other.year, campus, other.label);
    const origin = row.derivedFrom ? await ctx.db.get(row.derivedFrom) : null;
    const successor = origin?.supersededBy ? await ctx.db.get(origin.supersededBy) : null;
    return {
      origin:
        origin && !origin.deletedAt
          ? {
              id: origin._id,
              name: name(origin),
              status: origin.status,
              ...(origin.status !== 'vigente' && successor
                ? { successorName: name(successor) }
                : {}),
            }
          : null,
      others: all
        .filter(
          (other) =>
            other.status === 'vigente' && other._id !== row._id && other._id !== row.derivedFrom,
        )
        .map((other) => ({
          id: other._id,
          name: name(other),
          offerKinds: other.offerKinds,
          courses: other.courses,
        })),
      seiProcess: (await resolveCampusYearSei(ctx, row.campusId, row.year, row.seiProcess)) ?? '',
    };
  },
});
