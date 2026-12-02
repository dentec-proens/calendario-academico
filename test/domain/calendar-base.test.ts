import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { inspect, reviewIsCurrent, reviewStampsCurrent } from '../../src/domain/calendar/base.ts';
import { announcedRuleChanges } from '../../src/domain/policies/registry.ts';

const scope = {
  year: 2027,
  offers: [
    {
      id: 'integrado',
      kind: 'integrado' as const,
      delivery: 'a-conferir' as const,
      organization: 'anual' as const,
    },
  ],
};
const event = {
  id: 'e',
  name: 'Feriado',
  start: civilDate('2027-04-01'),
  end: civilDate('2027-04-01'),
  effect: 'exclude' as const,
  evidence: 'Portaria',
  offers: ['integrado', 'graduacao'],
};
const document = {
  id: 'd',
  year: 2027,
  type: 'norma',
  title: 'Norma',
  source: 'PROENS',
  hash: 'abc',
  filename: 'norma.pdf',
};
const snapshot = { revision: 1, events: [event], documents: [document] };

test('equivalent revisions ignore ordering, operational metadata and offers outside the calendar', () => {
  const current = {
    revision: 3,
    events: [{ ...event, offers: ['integrado'], active: true }],
    documents: [{ ...document, storageId: 'other', publishedAt: 'now' }],
  };
  const result = inspect(snapshot, current, scope);
  expect(result.kind).toBe('equivalent');
  expect(result.identity).toBe(inspect(snapshot, snapshot, scope).identity);
});
test('documents never make a calendar differ nor change its identity', () => {
  const result = inspect(snapshot, { revision: 2, events: [event] }, scope);
  expect(result.kind).toBe('equivalent');
  const other = { ...snapshot, documents: [{ ...document, hash: 'new' }] };
  expect(inspect(other, other, scope).identity).toBe(result.identity);
});
test('event changes are identified even at the same revision and change the identity', () => {
  const result = inspect(
    snapshot,
    { ...snapshot, events: [{ ...event, start: civilDate('2027-04-02') }] },
    scope,
  );
  expect(result.kind).toBe('events');
  expect(result.identity).not.toBe(inspect(snapshot, snapshot, scope).identity);
});
test('campus adjustments do not manufacture institutional changes', () => {
  const previous = {
    ...snapshot,
    events: [
      {
        ...event,
        originalStart: event.start,
        originalEnd: event.end,
        start: civilDate('2027-04-02'),
        end: civilDate('2027-04-02'),
      },
    ],
  };
  expect(inspect(previous, snapshot, scope).kind).toBe('current');
});
test('a parecer follows the base events and the calendar version it was saved against', () => {
  const identity = inspect(snapshot, snapshot, scope).identity;
  const current = { identity, rulesetVersion: undefined };
  expect(reviewIsCurrent({ calendarVersion: 1, baseIdentity: identity }, 1, current)).toBe(true);
  expect(reviewIsCurrent({ calendarVersion: 1, baseIdentity: identity }, 2, current)).toBe(false);
  expect(reviewIsCurrent({ calendarVersion: 1 }, 1, current)).toBe(false);
});

test('identities recorded in earlier formats keep matching the same events', () => {
  // Computed by the code of 546b5d39 for this snapshot, with an empty document list.
  const hash = '4d011da12c8e2eac92776b52e839d73ec352219e8ab27ae384934201095248fe';
  const rulesetVersion = 'consup-292-2027-v18';
  const { identity } = inspect(snapshot, { ...snapshot, rulesetVersion }, scope);
  for (const baseIdentity of [`base-v1:${hash}`, `base-v2:consup-292-2027-v17:${hash}`])
    expect(
      reviewIsCurrent({ calendarVersion: 1, baseIdentity, rulesetVersion }, 1, {
        identity,
        rulesetVersion,
      }),
    ).toBe(true);
});

test('2027 rules invalidate reviews without changing dates or the base identity', () => {
  const rulesetVersion = 'consup-292-2027-v1';
  const result = inspect(snapshot, { ...snapshot, rulesetVersion }, scope);
  expect(result.kind).toBe('rules');
  expect(result.rules).toMatchObject({ before: undefined, after: rulesetVersion, changed: true });
  expect(result.rules.changes.map((change) => change.version)).toEqual([rulesetVersion]);
  expect(result.identity).toBe(inspect(snapshot, snapshot, scope).identity);
  const current = { identity: result.identity, rulesetVersion };
  const old = { calendarVersion: 1, baseIdentity: result.identity };
  expect(reviewIsCurrent(old, 1, current)).toBe(false);
  expect(reviewIsCurrent({ ...old, rulesetVersion }, 1, current)).toBe(true);
  expect(
    inspect({ ...snapshot, rulesetVersion }, { ...snapshot, rulesetVersion }, scope).kind,
  ).toBe('current');
});

test('a relaxing ruleset version keeps reviews made under the previous one', () => {
  const [before, after] = ['consup-292-2027-v1', 'consup-292-2027-v2'];
  const previous = inspect(snapshot, { ...snapshot, rulesetVersion: before }, scope);
  const result = inspect(
    { ...snapshot, rulesetVersion: before },
    { ...snapshot, rulesetVersion: after },
    scope,
  );
  expect(result.kind).toBe('current');
  expect(result.rules.changed).toBe(false);
  expect(result.rules.changes).toMatchObject([{ version: after, effect: 'relaxes' }]);
  const review = { calendarVersion: 1, baseIdentity: previous.identity, rulesetVersion: before };
  const current = { identity: result.identity, rulesetVersion: after };
  expect(reviewIsCurrent(review, 1, current)).toBe(true);
  expect(reviewIsCurrent({ ...review, rulesetVersion: 'consup-292-2027-v0' }, 1, current)).toBe(
    false,
  );
});

test('a version that binds no ruleset, as with every offer outside the norm, asks no rules of a review', () => {
  const rulesetVersion = 'unconfigured:2027';
  const result = inspect(snapshot, { ...snapshot, rulesetVersion }, scope);
  expect(result.kind).toBe('current');
  const review = { calendarVersion: 1, baseIdentity: result.identity };
  expect(reviewIsCurrent(review, 1, { identity: result.identity, rulesetVersion })).toBe(true);
});

test('only what a campus needs to hear about since its last save is announced', () => {
  const announced = (current: string, updatedAt: string) =>
    announcedRuleChanges(current, updatedAt).map((item) => item.version);
  // Adopted after the save, up to the rules in force; wording changes say nothing.
  expect(announced('consup-292-2027-v18', '2026-11-26T12:00:00.000Z')).toEqual([
    'consup-292-2027-v15',
    'consup-292-2027-v16',
    'consup-292-2027-v17',
  ]);
  expect(announced('consup-292-2027-v16', '2026-11-26T12:00:00.000Z')).toEqual([
    'consup-292-2027-v15',
    'consup-292-2027-v16',
  ]);
  // Versions carry only the day, in Brasília: a save on that day may precede the version.
  expect(announced('consup-292-2027-v18', '2026-12-01T09:00:00.000Z')).toEqual([
    'consup-292-2027-v17',
  ]);
  expect(announced('consup-292-2027-v18', '2026-12-02T01:00:00.000Z')).toEqual([
    'consup-292-2027-v17',
  ]);
  expect(announced('consup-292-2027-v18', '2026-12-02T09:00:00.000Z')).toEqual([]);
});

test('a review stamped against the same base events holds whatever rules are in force', () => {
  const review = { calendarVersion: 3, baseIdentity: 'base-v2:v16:abc' };
  expect(reviewStampsCurrent(review, 3, 'base-v3:abc')).toBe(true);
  expect(reviewStampsCurrent(review, 3, 'base-v3:def')).toBe(false);
  expect(reviewStampsCurrent(review, 4, 'base-v3:abc')).toBe(false);
});
