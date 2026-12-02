import { expect, test } from 'vitest';
import {
  rehearseCalendar,
  type RehearsalBase,
  type RehearsalCalendar,
} from '../../src/domain/calendar/rehearsal.ts';
import { readyContent } from '../helpers/lifecycle.ts';

const base: RehearsalBase = { revision: 1, events: [] };
/** A content as stored: what the campus wrote, without the rules in force. */
const calendar = (status: 'rascunho' | 'enviado'): RehearsalCalendar => {
  const content = readyContent();
  return {
    status,
    year: 2027,
    campus: 'Campus',
    state: JSON.parse(JSON.stringify(content)) as Record<string, unknown>,
    // The copy of the base the submission keeps.
    ...(status === 'enviado'
      ? { submitted: { catalogueRevision: 1, institutionalSnapshot: [] } }
      : {}),
  };
};

test('a draft saves without moving its dates', () => {
  const result = rehearseCalendar(calendar('rascunho'), base);
  if (result.outcome !== 'saves') throw new Error(result.outcome);
  expect(result.changed.filter(({ path }) => /start|end/i.test(path))).toEqual([]);
});

test('a calendar under review without its current submission is a failure', () => {
  const { submitted: _submitted, ...orphan } = calendar('enviado');
  expect(rehearseCalendar(orphan, base)).toEqual({
    outcome: 'fails',
    error: 'Calendário em análise sem o envio atual.',
  });
});

test('a calendar that the checks of a save refuse is reported, not hidden', () => {
  const broken = calendar('rascunho');
  broken.state = { ...broken.state, periods: 'inválido' };
  expect(rehearseCalendar(broken, base).outcome).toBe('fails');
});

test('a calendar under review that meets the rules in force keeps its course', () => {
  expect(rehearseCalendar(calendar('enviado'), base)).toEqual({
    outcome: 'unaffected',
  });
});

test('a calendar under review needs a return when the rules in force leave it a pendency', () => {
  const sent = calendar('enviado');
  const events = (sent.state.events as { activity?: { activityId: string } }[]).filter(
    (event) => event.activity?.activityId !== 'school-vacation',
  );
  expect(rehearseCalendar({ ...sent, state: { ...sent.state, events } }, base)).toEqual({
    outcome: 'needs-return',
  });
});

test('a published calendar reads only its frozen base and has nothing to return', () => {
  const published = {
    ...calendar('enviado'),
    status: 'vigente' as const,
    frozen: true,
  };
  expect(rehearseCalendar(published, base)).toEqual({ outcome: 'unaffected' });
  // Without the copy nothing says what the calendar was published under: the release stops here.
  expect(rehearseCalendar({ ...published, frozen: false }, base)).toEqual({
    outcome: 'fails',
    error: 'Calendário publicado sem a cópia da base.',
  });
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
