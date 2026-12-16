import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { internal } from '../../convex/_generated/api.js';
import type { Doc } from '../../convex/_generated/dataModel';
import {
  cleanInstitutionalHolidayName,
  initialCatalogue,
  legacyInstitutionalHolidayNames,
} from '../../src/domain/institution/catalogue.ts';
import { createNativeFixture } from '../helpers/native-database.ts';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }));
afterEach(() => vi.useRealTimers());

test('cleanInstitutionalHolidayName matches initialCatalogue targets and ignores edited or unknown names', () => {
  const byId = new Map(initialCatalogue().events.map((event) => [event.id, event.name]));
  for (const [code, { from, to }] of Object.entries(legacyInstitutionalHolidayNames)) {
    expect(byId.get(code)).toBe(to);
    expect(cleanInstitutionalHolidayName(code, from)).toBe(to);
    expect(cleanInstitutionalHolidayName(code, to)).toBeNull();
    expect(cleanInstitutionalHolidayName(code, `${to} (local)`)).toBeNull();
  }
  expect(
    cleanInstitutionalHolidayName('ifpr2027-0', 'Recesso acadêmico e administrativo'),
  ).toBeNull();
});

test('cleanInstitutionalHolidayNames removes legacy suffixes, preserves manual renames, bumps revisions and is idempotent', async () => {
  const fixture = await createNativeFixture();

  // Seed institutionalEvents with the legacy suffixed names as they exist in already-populated
  // deployments, except ifpr2027-16 which simulates a manual admin rename that must be preserved.
  const legacyNames: Record<string, string> = {
    'ifpr2027-1': 'Carnaval — recesso acadêmico e administrativo',
    'ifpr2027-2': 'Quarta-feira de Cinzas — recesso acadêmico e administrativo',
    'ifpr2027-3': 'Paixão de Cristo — impedimento previsto no calendário IFPR',
    'ifpr2027-5': 'Corpus Christi — recesso acadêmico e administrativo',
    'ifpr2027-16': 'Dia do Professor (ajustado pela gestão)',
    'ifpr2027-17': 'Dia do Servidor Público — recesso acadêmico e administrativo',
  };

  await fixture.client.run(async (ctx) => {
    for (const event of initialCatalogue().events) {
      const existing = await ctx.db
        .query('institutionalEvents')
        .withIndex('by_code', (q) => q.eq('code', event.id))
        .unique();
      const fields = {
        code: event.id,
        year: Number(event.start.slice(0, 4)),
        name: legacyNames[event.id] ?? event.name,
        start: event.start,
        end: event.end,
        effect: event.effect,
        category: event.category,
        evidence: event.evidence,
        modalities: event.modalities as Doc<'institutionalEvents'>['modalities'],
        active: event.active,
      };
      if (existing) await ctx.db.replace(existing._id, fields);
      else await ctx.db.insert('institutionalEvents', fields);
    }
  });

  const revisions = () =>
    fixture.client.run(async (ctx) => {
      const year = await ctx.db
        .query('catalogueRevisions')
        .withIndex('by_year', (q) => q.eq('year', 2027))
        .unique();
      const global = await ctx.db
        .query('institutionSettings')
        .withIndex('by_key', (q) => q.eq('key', 'catalogue'))
        .unique();
      return { year: year?.revision ?? 1, global: global?.revision ?? 1 };
    });

  const before = await revisions();

  await fixture.client.mutation(internal.migrations.start, {});
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);

  const states = await fixture.client.query(internal.migrations.status, {});
  expect(states).toContainEqual(
    expect.objectContaining({
      name: 'migrations:cleanInstitutionalHolidayNames',
      state: 'success',
      error: null,
    }),
  );

  const nameOf = (code: string) =>
    fixture.client.run(async (ctx) => {
      const doc = await ctx.db
        .query('institutionalEvents')
        .withIndex('by_code', (q) => q.eq('code', code))
        .unique();
      return doc?.name ?? null;
    });

  expect(await nameOf('ifpr2027-1')).toBe('Carnaval');
  expect(await nameOf('ifpr2027-2')).toBe('Quarta-feira de Cinzas');
  expect(await nameOf('ifpr2027-3')).toBe('Paixão de Cristo');
  expect(await nameOf('ifpr2027-5')).toBe('Corpus Christi');
  expect(await nameOf('ifpr2027-16')).toBe('Dia do Professor (ajustado pela gestão)');
  expect(await nameOf('ifpr2027-17')).toBe('Dia do Servidor Público');
  expect(await nameOf('ifpr2027-0')).toBe('Recesso acadêmico e administrativo');
  expect(await nameOf('national-0')).toBe('Confraternização Universal');

  const after = await revisions();
  expect(after.year).toBeGreaterThan(before.year);
  expect(after.global).toBeGreaterThan(before.global);

  // Re-running is a no-op and does not bump revisions again.
  await fixture.client.mutation(internal.migrations.run, {
    fn: 'migrations:cleanInstitutionalHolidayNames',
    reset: true,
  });
  await fixture.client.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await revisions()).toEqual(after);
});
