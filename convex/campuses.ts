import { v } from 'convex/values';
import { calendarName } from '../src/domain/calendar/label';
import { nextSei, type CalendarStatus } from '../src/domain/calendar/lifecycle';
import { campusNames } from '../src/domain/institution/catalogue';
import { assertCalendarYear, calendarYears } from '../src/domain/policies/registry';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, mutation, query } from './_generated/server';
import { requireNativeUser } from './access/identity';
import { appendAudit } from './lib/audit';
import { admin, reviewer } from './lib/authorization';
import {
  campusYearsByYear,
  getCampusYear,
  hasPublishedCalendar,
  resolveCampusYearSei,
  writeCampusYearSei,
} from './lib/campusYears';
import { assertWritesOpen } from './lib/maintenance';
import { domainRule, fail, iso } from './lib/shared';
import { calendarStatus, modality } from './validators';

const manualFlowDto = v.object({
  note: v.optional(v.string()),
  updatedAt: v.string(),
  updatedByName: v.string(),
});

const campusCalendarDto = v.object({
  id: v.id('calendars'),
  name: v.string(),
  status: calendarStatus,
  offerKinds: v.array(modality),
  assignee: v.optional(v.object({ id: v.id('users'), name: v.string() })),
  updatedAt: v.string(),
  statusAt: v.string(),
});

const campusOverviewItemDto = v.object({
  id: v.id('campuses'),
  name: v.string(),
  seiProcess: v.optional(v.string()),
  hasPublished: v.boolean(),
  manualFlow: v.union(manualFlowDto, v.null()),
  calendars: v.array(campusCalendarDto),
});

const statusOrder: Record<CalendarStatus, number> = {
  enviado: 0,
  em_revisao: 1,
  devolvido: 2,
  revisado: 3,
  vigente: 4,
  rascunho: 5,
  arquivado: 6,
};

function formatManualFlow(row: Doc<'campusYears'>) {
  if (!row.manualFlow) return null;
  return {
    ...(row.manualNote ? { note: row.manualNote } : {}),
    updatedAt: iso(row.manualUpdatedAt ?? row._creationTime),
    updatedByName: row.manualUpdatedBy?.name ?? 'Administração',
  };
}

export const campusOverview = query({
  args: { year: v.number() },
  returns: v.object({
    year: v.number(),
    availableYears: v.array(v.number()),
    campuses: v.array(campusOverviewItemDto),
  }),
  handler: async (ctx, { year }) => {
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    domainRule(() => assertCalendarYear(year));

    const campusRows = await ctx.db.query('campuses').withIndex('by_name').take(501);
    if (campusRows.length > 500) fail('Limite de unidades excedido.');
    const activeCampuses = campusRows
      .filter((row) => !row.archived)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const campusYears = await campusYearsByYear(ctx, year);

    const calendarRows = await ctx.db
      .query('calendars')
      .withIndex('by_year', (q) => q.eq('year', year))
      .take(2001);
    if (calendarRows.length > 2000) fail('Limite de calendários excedido no ano selecionado.');

    const campusNameById = new Map(activeCampuses.map((campus) => [campus._id, campus.name]));
    const calendarsByCampus = new Map<Id<'campuses'>, Doc<'calendars'>[]>();
    for (const row of calendarRows) {
      if (row.deletedAt !== undefined || row.status === 'arquivado') continue;
      if (!campusNameById.has(row.campusId)) continue;
      const list = calendarsByCampus.get(row.campusId) ?? [];
      list.push(row);
      calendarsByCampus.set(row.campusId, list);
    }

    const campuses = activeCampuses.map((campus) => {
      const campusYear = campusYears.get(campus._id);
      const rows = (calendarsByCampus.get(campus._id) ?? []).sort(
        (a, b) => statusOrder[a.status] - statusOrder[b.status] || b.updatedAt - a.updatedAt,
      );
      const legacySei =
        rows.find((row) => row.status === 'vigente' && row.seiProcess)?.seiProcess ??
        [...rows].sort((a, b) => b.updatedAt - a.updatedAt).find((row) => row.seiProcess)
          ?.seiProcess;
      const seiProcess = campusYear ? campusYear.seiProcess : legacySei;
      return {
        id: campus._id,
        name: campus.name,
        ...(seiProcess ? { seiProcess } : {}),
        hasPublished: rows.some((row) => row.status === 'vigente'),
        manualFlow: campusYear ? formatManualFlow(campusYear) : null,
        calendars: rows.map((row) => ({
          id: row._id,
          name: calendarName(row.year, campus.name, row.label),
          status: row.status,
          offerKinds: row.offerKinds,
          ...(row.assignee ? { assignee: { id: row.assignee.id, name: row.assignee.name } } : {}),
          updatedAt: iso(row.updatedAt),
          statusAt: iso(row.statusAt),
        })),
      };
    });

    return {
      year,
      availableYears: [...calendarYears],
      campuses,
    };
  },
});

/**
 * Sets or clears the single SEI process of `(campusId, year)`. Admins and reviewers may update it
 * while no calendar for that campus/year is published; once published, only the administration may
 * correct it, and it cannot be cleared.
 */
export const setCampusSei = mutation({
  args: {
    campusId: v.id('campuses'),
    year: v.number(),
    expected: v.string(),
    seiProcess: v.string(),
  },
  returns: v.object({ seiProcess: v.optional(v.string()) }),
  handler: async (ctx, { campusId, year, expected, seiProcess }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    reviewer(user);
    domainRule(() => assertCalendarYear(year));

    const campus = await ctx.db.get(campusId);
    if (!campus || campus.archived) fail('Unidade não encontrada.', 404);

    const published = await hasPublishedCalendar(ctx, campusId, year);
    if (published && user.role !== 'ADMIN')
      fail('Depois da publicação, só a administração corrige o processo SEI.', 403);

    const next = domainRule(() => nextSei(published ? 'vigente' : 'rascunho', seiProcess));
    const stored = (await resolveCampusYearSei(ctx, campusId, year)) ?? '';
    if ((next ?? '') === stored) return { ...(next ? { seiProcess: next } : {}) };
    if (expected.trim() !== stored)
      fail(
        'O processo SEI foi alterado em outra sessão. Feche e abra novamente para ver o número atual.',
        409,
      );

    await writeCampusYearSei(ctx, { campusId, year, seiProcess: next, user });
    await appendAudit(
      ctx,
      user,
      'UPDATE_CAMPUS_SEI',
      { type: 'campus', id: campusId },
      {
        campusId,
        details: next
          ? `${campus.name} · ${year} · SEI nº ${next}`
          : `${campus.name} · ${year} · retirado`,
      },
    );
    return { ...(next ? { seiProcess: next } : {}) };
  },
});

export const setManualFlow = mutation({
  args: {
    campusId: v.id('campuses'),
    year: v.number(),
    manual: v.boolean(),
    note: v.optional(v.string()),
  },
  returns: v.union(manualFlowDto, v.null()),
  handler: async (ctx, { campusId, year, manual, note }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireNativeUser(ctx);
    admin(user);
    domainRule(() => assertCalendarYear(year));

    const campus = await ctx.db.get(campusId);
    if (!campus || (manual && campus.archived)) fail('Unidade não encontrada.', 404);

    const existing = await getCampusYear(ctx, campusId, year);

    if (!manual) {
      if (existing?.manualFlow) {
        const {
          _id,
          _creationTime,
          manualNote: _note,
          manualUpdatedAt: _at,
          manualUpdatedBy: _by,
          ...rest
        } = existing;
        await ctx.db.replace(existing._id, {
          ...rest,
          manualFlow: false,
        });
        await appendAudit(
          ctx,
          user,
          'CLEAR_CAMPUS_MANUAL_FLOW',
          { type: 'campus', id: campusId },
          { campusId, details: `${campus.name} · ${year}` },
        );
      }
      return null;
    }

    const normalizedNote = note?.trim() ?? '';
    if (normalizedNote.length > 240)
      fail('A observação do fluxo manual pode ter no máximo 240 caracteres.');

    const now = Date.now();
    const actor = { id: user.id, name: user.name };
    if (existing) {
      const { _id, _creationTime, manualNote: _prevNote, ...rest } = existing;
      await ctx.db.replace(existing._id, {
        ...rest,
        manualFlow: true,
        ...(normalizedNote ? { manualNote: normalizedNote } : {}),
        manualUpdatedAt: now,
        manualUpdatedBy: actor,
      });
    } else {
      await ctx.db.insert('campusYears', {
        campusId,
        year,
        manualFlow: true,
        ...(normalizedNote ? { manualNote: normalizedNote } : {}),
        manualUpdatedAt: now,
        manualUpdatedBy: actor,
      });
    }

    await appendAudit(
      ctx,
      user,
      'SET_CAMPUS_MANUAL_FLOW',
      { type: 'campus', id: campusId },
      { campusId, details: `${campus.name} · ${year}` },
    );

    return {
      ...(normalizedNote ? { note: normalizedNote } : {}),
      updatedAt: iso(now),
      updatedByName: user.name,
    };
  },
});

/** Synchronizes the canonical `campusNames` list into `campuses` without duplicating existing rows. */
export const syncCampuses = internalMutation({
  args: {},
  returns: v.object({ inserted: v.array(v.string()), total: v.number() }),
  handler: async (ctx) => {
    const rows = await ctx.db.query('campuses').withIndex('by_name').take(501);
    if (rows.length > 500) fail('Limite de unidades excedido.');
    const existing = new Set(rows.map((row) => row.name.toLocaleLowerCase('pt-BR')));
    const inserted: string[] = [];
    for (const name of campusNames) {
      const key = name.toLocaleLowerCase('pt-BR');
      if (existing.has(key)) continue;
      await ctx.db.insert('campuses', { name, archived: false });
      existing.add(key);
      inserted.push(name);
    }
    return { inserted, total: rows.length + inserted.length };
  },
});
