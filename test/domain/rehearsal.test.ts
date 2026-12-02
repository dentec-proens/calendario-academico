import { expect, test } from 'vitest';
import { rehearseCalendar, type RehearsalBase } from '../../src/domain/calendar/rehearsal.ts';
import { readyContent } from '../helpers/lifecycle.ts';

const base: RehearsalBase = { revision: 1, events: [] };
const calendar = (status: 'rascunho' | 'enviado', rulesetVersion?: string) => {
  const content = readyContent();
  return {
    status,
    year: 2027,
    campus: 'Campus',
    state: { ...content, rulesetVersion } as unknown as Record<string, unknown>,
    catalogueRevision: 1,
    institutionalSnapshot: [],
    documentSnapshot: [],
  };
};

test('a calendar under older rules saves, keeping its stored stamp and its dates', () => {
  const result = rehearseCalendar(calendar('rascunho', 'consup-292-2027-v6'), base);
  if (result.outcome !== 'saves') throw new Error(result.outcome);
  // Until publication the rules in force apply without being stored.
  expect(result.changed.filter(({ path }) => path === 'rulesetVersion')).toEqual([]);
  expect(result.changed.filter(({ path }) => /start|end/i.test(path))).toEqual([]);
});

test('a calendar that the checks of a save refuse is reported, not hidden', () => {
  const broken = calendar('rascunho');
  broken.state = { ...broken.state, periods: 'inválido' };
  expect(rehearseCalendar(broken, base).outcome).toBe('fails');
});

test('a calendar under review keeps its course under newer rules it meets', () => {
  expect(rehearseCalendar(calendar('enviado', 'consup-292-2027-v6'), base)).toEqual({
    outcome: 'unaffected',
  });
});

test('a calendar under review needs a return when newer rules leave it a pendency', () => {
  const sent = calendar('enviado', 'consup-292-2027-v6');
  const events = (sent.state.events as { activity?: { activityId: string } }[]).filter(
    (event) => event.activity?.activityId !== 'school-vacation',
  );
  expect(rehearseCalendar({ ...sent, state: { ...sent.state, events } }, base)).toEqual({
    outcome: 'needs-return',
  });
});

test('a published calendar reads only its frozen base and has nothing to return', () => {
  const published = { ...calendar('enviado', 'consup-292-2027-v6'), status: 'vigente' as const };
  expect(rehearseCalendar(published, base)).toEqual({ outcome: 'unaffected' });
});

test('a calendar under review with changed events and no pendency has its parecer reassessed', () => {
  const holiday = {
    id: 'feriado',
    name: 'Feriado',
    start: '2027-04-21',
    end: '2027-04-21',
    effect: 'exclude',
    category: 'feriado',
    evidence: 'Lei',
    modalities: ['integrado'],
    active: true,
  } as unknown as RehearsalBase['events'][number];
  expect(rehearseCalendar(calendar('enviado'), { revision: 2, events: [holiday] })).toEqual({
    outcome: 'reassess',
  });
});
