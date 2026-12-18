import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Id } from '../../convex/_generated/dataModel.js';
import {
  calendarBreakdownLabel,
  campusCoverageOf,
  countByCoverage,
  filterCampusOverview,
  type CampusOverviewItem,
} from '../../web/features/campuses/campus-coverage.ts';

function campus(
  overrides: Omit<Partial<CampusOverviewItem>, 'id'> & { id: string; name: string },
): CampusOverviewItem {
  return {
    hasPublished: false,
    manualFlow: null,
    calendars: [],
    ...overrides,
    id: overrides.id as Id<'campuses'>,
  };
}

const sample: CampusOverviewItem[] = [
  campus({
    id: 'c1',
    name: 'Curitiba',
    seiProcess: '23411.000101/2026-01',
    calendars: [
      {
        id: 'cal1' as Id<'calendars'>,
        name: 'Calendário 2027 - Curitiba — Integrado',
        status: 'em_revisao',
        offerKinds: ['integrado'],
        assignee: { id: 'u1' as Id<'users'>, name: 'Ana Parecerista' },
        updatedAt: '2026-10-23T12:00:00Z',
        statusAt: '2026-10-23T11:00:00Z',
      },
      {
        id: 'cal2' as Id<'calendars'>,
        name: 'Calendário 2027 - Curitiba — Graduação',
        status: 'vigente',
        offerKinds: ['graduacao'],
        updatedAt: '2026-10-22T12:00:00Z',
        statusAt: '2026-10-22T12:00:00Z',
      },
    ],
  }),
  campus({
    id: 'c2',
    name: 'Londrina',
    seiProcess: '23411.000202/2026-02',
    hasPublished: true,
    calendars: [
      {
        id: 'cal3' as Id<'calendars'>,
        name: 'Calendário 2027 - Londrina — Geral',
        status: 'vigente',
        offerKinds: ['integrado'],
        updatedAt: '2026-10-21T12:00:00Z',
        statusAt: '2026-10-21T12:00:00Z',
      },
    ],
  }),
  campus({
    id: 'c3',
    name: 'Palmas',
    calendars: [
      {
        id: 'cal4' as Id<'calendars'>,
        name: 'Calendário 2027 - Palmas — Rascunho',
        status: 'rascunho',
        offerKinds: ['subsequente'],
        updatedAt: '2026-10-20T12:00:00Z',
        statusAt: '2026-10-20T12:00:00Z',
      },
    ],
  }),
  campus({
    id: 'c4',
    name: 'Pinhais',
    seiProcess: '23411.009999/2026-99',
    manualFlow: {
      note: 'Tramitado 100% no SEI',
      updatedAt: '2026-10-19T12:00:00Z',
      updatedByName: 'Admin',
    },
  }),
];

test('campusCoverageOf classifies manual, in-progress, published and unsubmitted campuses', () => {
  assert.equal(campusCoverageOf(sample[0]), 'em-tramitacao');
  assert.equal(campusCoverageOf(sample[1]), 'vigente');
  assert.equal(campusCoverageOf(sample[2]), 'sem-envio');
  assert.equal(campusCoverageOf(sample[3]), 'manual');

  assert.deepEqual(countByCoverage(sample), {
    total: 4,
    'sem-envio': 1,
    'em-tramitacao': 1,
    vigente: 1,
    manual: 1,
  });
});

test('filterCampusOverview filters by coverage and searches campus, SEI process and assignee', () => {
  assert.deepEqual(
    filterCampusOverview(sample, { coverage: 'manual' }).map((item) => item.name),
    ['Pinhais'],
  );
  assert.deepEqual(
    filterCampusOverview(sample, { search: '009999/2026' }).map((item) => item.name),
    ['Pinhais'],
  );
  assert.deepEqual(
    filterCampusOverview(sample, { search: 'Ana Parecerista' }).map((item) => item.name),
    ['Curitiba'],
  );
  assert.deepEqual(
    filterCampusOverview(sample, { search: '000202/2026' }).map((item) => item.name),
    ['Londrina'],
  );
});

test('calendarBreakdownLabel counts each status with its plural', () => {
  const calendar = (id: string, status: CampusOverviewItem['calendars'][number]['status']) => ({
    id: id as Id<'calendars'>,
    name: `Calendário ${id}`,
    status,
    offerKinds: ['integrado' as const],
    updatedAt: '2026-10-23T12:00:00Z',
    statusAt: '2026-10-23T12:00:00Z',
  });
  assert.equal(
    calendarBreakdownLabel([
      calendar('a', 'enviado'),
      calendar('b', 'enviado'),
      calendar('c', 'devolvido'),
    ]),
    '2 enviados para análise · 1 devolvido ao campus',
  );
});
