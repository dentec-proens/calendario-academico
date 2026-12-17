import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { proensLayout } from '../../src/printing/calendar-layout.ts';
import type { CalendarEvent } from '../../src/domain/calendar/model.ts';
import { teachingDayBreakdown } from '../../src/printing/teaching-day-breakdown.ts';
import { evaluateCalendar } from '../../src/domain/calendar/counting/evaluation.ts';

const state = {
  year: 2027,
  campus: 'Campus sintético',
  periods: [],
  offers: [
    {
      id: 'integrado',
      kind: 'integrado' as const,
      delivery: 'a-conferir' as const,
      organization: 'anual' as const,
    },
  ],
};
const events: CalendarEvent[] = [
  {
    id: 'following',
    name: 'Prazo de entrega do RIT — 2º semestre',
    start: civilDate('2028-03-31'),
    end: civilDate('2028-03-31'),
    effect: 'note',
    offers: ['integrado'],
  },
  {
    id: 'cross-next',
    name: 'Recesso informativo na virada seguinte',
    start: civilDate('2027-12-20'),
    end: civilDate('2028-01-10'),
    effect: 'note',
    offers: ['integrado'],
  },
  {
    id: 'prior',
    name: 'Edital anterior <documento>',
    start: civilDate('2026-12-01'),
    end: civilDate('2026-12-01'),
    effect: 'note',
    offers: ['integrado'],
  },
  {
    id: 'cross',
    name: 'Intervalo que cruza o ano',
    start: civilDate('2026-12-15'),
    end: civilDate('2027-01-12'),
    effect: 'note',
    offers: ['integrado'],
  },
  {
    id: 'current',
    name: 'Prazo do ano',
    start: civilDate('2027-12-01'),
    end: civilDate('2027-12-01'),
    effect: 'note',
    offers: ['integrado'],
  },
];

test('print keeps full dates outside the annual grid in chronological order without manual source labels', () => {
  const html = proensLayout(state, events, null, null, '');
  expect(html).toContain('Atividades e referências de outros anos');
  expect(html).toContain(
    'Datas fora de 2027, registradas para referência: não contam como dias letivos.',
  );
  expect(html).toContain('01/12/2026');
  expect(html).toContain('15/12/2026 a 12/01/2027');
  expect(html).toContain('20/12/2027 a 10/01/2028');
  expect(html).toContain('Intervalo integral: 20/12/2027 a 10/01/2028');
  expect(html).toContain('31/03/2028');
  expect(html).toContain('Edital anterior &lt;documento&gt;');
  expect(html).not.toContain('Fonte &lt;original&gt; &amp; conferida');
  expect(html).not.toContain('Fonte a conferir');
  expect(html).not.toContain('Edital anterior <documento>');
  expect(html).not.toContain('<h3>dezembro 2026</h3>');
  expect(html).not.toContain('<h3>março 2028</h3>');
  const external = html.slice(html.indexOf('proens-external-references'));
  expect(external.indexOf('01/12/2026')).toBeLessThan(external.indexOf('15/12/2026 a 12/01/2027'));
  expect(external.indexOf('15/12/2026 a 12/01/2027')).toBeLessThan(
    external.indexOf('20/12/2027 a 10/01/2028'),
  );
  expect(external.indexOf('20/12/2027 a 10/01/2028')).toBeLessThan(external.indexOf('31/03/2028'));
});

test('external references consolidate identical dates across offers into one row', () => {
  const multiOfferState = {
    ...state,
    offers: [
      ...state.offers,
      {
        id: 'graduacao',
        kind: 'graduacao' as const,
        delivery: 'a-conferir' as const,
        organization: 'semestral' as const,
      },
      {
        id: 'subsequente',
        kind: 'subsequente' as const,
        delivery: 'a-conferir' as const,
        organization: 'semestral' as const,
      },
    ],
  };
  const duplicated: CalendarEvent[] = [
    {
      id: 'rit-1',
      name: 'Prazo de entrega do RIT — 2º semestre',
      start: civilDate('2028-03-31'),
      end: civilDate('2028-03-31'),
      effect: 'note',
      offers: ['integrado'],
    },
    {
      id: 'rit-2',
      name: 'Prazo de entrega do RIT — 2º semestre',
      start: civilDate('2028-03-31'),
      end: civilDate('2028-03-31'),
      effect: 'note',
      offers: ['graduacao'],
    },
  ];
  const html = proensLayout(multiOfferState, duplicated, null, null, '');
  const external = html.slice(html.indexOf('proens-external-references'));
  expect(external.match(/31\/03\/2028/g)).toHaveLength(1);
  expect(external).toContain('Técnico integrado, Graduação');
});

test('an empty calendar has no fabricated historical section', () => {
  const html = proensLayout(state, [], null, null, '');
  expect(html).not.toContain('Atividades e referências de outros anos');
  expect(html).toContain('Rascunho — sem validade');
  expect(proensLayout(state, [], null, { status: 'rascunho' }, '')).not.toContain('undefined');
});

test('print distributions use the semantic semester of each offer despite coincident annual periods', () => {
  const input = {
    ...state,
    schemaVersion: 7 as const,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [
      {
        id: 'annual',
        name: 'Ano integrado',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined' as const, offers: ['integrado'], term: 'annual' as const },
      },
      {
        id: 'second',
        name: 'Segundo semestre graduação',
        start: civilDate('2027-08-02'),
        end: civilDate('2027-12-17'),
        association: { status: 'defined' as const, offers: ['graduacao'], term: 'second' as const },
      },
      {
        id: 'first',
        name: 'Primeiro semestre graduação',
        start: civilDate('2027-02-01'),
        end: civilDate('2027-06-30'),
        association: { status: 'defined' as const, offers: ['graduacao'], term: 'first' as const },
      },
    ],
    offers: [
      {
        id: 'integrado',
        kind: 'integrado' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
      },
      {
        id: 'graduacao',
        kind: 'graduacao' as const,
        delivery: 'a-conferir' as const,
        organization: 'semestral' as const,
      },
    ],
  };
  const result = evaluateCalendar(input, []);
  const degree = teachingDayBreakdown(input, [], result, 'graduacao');
  expect(degree.semesters.map((row) => [row.start, row.end])).toEqual([
    ['2027-02-01', '2027-06-30'],
    ['2027-08-02', '2027-12-17'],
  ]);
  const html = proensLayout(input, [], result, null, '');
  expect(html).not.toContain('undefined');
  expect(html).toContain('Ano integrado');
});
