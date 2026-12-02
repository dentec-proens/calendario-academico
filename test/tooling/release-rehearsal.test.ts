import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, expect, test, vi } from 'vitest';
import { assertRehearsal, rehearseBackup } from '../../scripts/release-rehearsal.ts';
import { readyContent } from '../helpers/lifecycle.ts';

const directories: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
});

function backup(tables: Record<string, object[]>) {
  const directory = mkdtempSync(join(tmpdir(), 'rehearsal-test-'));
  directories.push(directory);
  writeFileSync(
    join(directory, 'before.zip'),
    zipSync(
      Object.fromEntries(
        Object.entries({ _tables: [], _storage: [], ...tables }).map(([name, rows]) => [
          `${name}/documents.jsonl`,
          strToU8(rows.map((row) => JSON.stringify(row)).join('\n')),
        ]),
      ),
    ),
  );
  return directory;
}
const row = (fields: object) => ({ _id: 'row', _creationTime: 1, ...fields });
const draft = row({ _id: 'c', status: 'rascunho', year: 2027, campusId: 'x' });
const campus = row({ _id: 'x', name: 'Campus' });
const report = (tables: Record<string, object[]>) =>
  rehearseBackup(join(backup(tables), 'before.zip'));

test('a calendar with no content is a failure, not one fewer to check', () => {
  expect(report({ calendars: [draft], campuses: [campus] }).failures).toEqual([
    { calendarId: 'c', error: 'Calendário sem conteúdo.' },
  ]);
});

test('a calendar of a missing campus is a failure', () => {
  const content = row({ calendarId: 'c', state: {} });
  expect(report({ calendars: [draft], calendarContents: [content] }).failures).toEqual([
    { calendarId: 'c', error: 'Calendário de campus inexistente.' },
  ]);
});

test('a calendar that would stop saving stops the release, and its reason stays with the backup', () => {
  const directory = backup({
    calendars: [draft],
    campuses: [campus],
    calendarContents: [row({ calendarId: 'c', state: { periods: 'DADO_DIGITADO' } })],
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  expect(() => assertRehearsal(directory, false)).toThrow('O ensaio recusaria 1');
  assertRehearsal(directory, true);
  expect(log.mock.calls.flat().join(' ')).not.toContain('DADO_DIGITADO');
  const saved = JSON.parse(readFileSync(join(directory, 'rehearsal.json'), 'utf8')) as {
    skipped: boolean;
    failures: unknown[];
  };
  expect(saved).toMatchObject({ skipped: true });
  expect(saved.failures).toHaveLength(1);
});

test('a stored difference is told in the terminal, and its values stay with the backup', () => {
  const directory = backup({
    calendars: [draft],
    campuses: [campus],
    // As stored before the migration that left the base and the stamp out of contents.
    calendarContents: [
      row({
        calendarId: 'c',
        catalogueRevision: 1,
        institutionalSnapshot: [],
        documentSnapshot: [],
        state: {
          ...readyContent(),
          rulesetVersion: 'consup-292-2027-v1',
          observanceDates: {},
        },
      }),
    ],
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  assertRehearsal(directory, false);
  const printed = log.mock.calls.flat().join('\n');
  expect(printed).toContain('Conteúdo gravado difere');
  expect(printed).toContain('observanceDates: muda em 1.');
  expect(printed).not.toContain('consup-292-2027-v1');
  const saved = JSON.parse(readFileSync(join(directory, 'rehearsal.json'), 'utf8')) as {
    changes: Record<string, number>;
    examples: Record<string, unknown>;
  };
  expect(saved.examples.observanceDates).toEqual({
    calendarId: 'c',
    before: '{}',
    after: 'ausente',
  });
});

test('a calendar under review is reassessed against the base its current submission keeps', () => {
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
  };
  const sent = row({
    _id: 'c',
    status: 'enviado',
    year: 2027,
    campusId: 'x',
    currentSubmissionId: 's',
  });
  const tables = (submitted: object[]) => ({
    calendars: [sent],
    campuses: [campus],
    catalogueRevisions: [row({ year: 2027, revision: 2 })],
    institutionalEvents: [row({ ...holiday, code: holiday.id, year: 2027 })],
    // As the migration leaves it: only what the campus wrote.
    calendarContents: [row({ calendarId: 'c', state: readyContent() })],
    calendarSubmissions: submitted,
  });
  const copied = {
    id: 'inst:feriado',
    name: 'Feriado',
    start: '2027-04-21',
    end: '2027-04-21',
    effect: 'exclude',
    category: 'feriado',
    evidence: 'Lei',
    offers: ['integrado'],
    active: true,
    institutional: true,
  };
  expect(
    report(tables([row({ _id: 's', catalogueRevision: 2, institutionalSnapshot: [copied] })]))
      .needReassessment,
  ).toEqual([]);
  expect(
    report(tables([row({ _id: 's', catalogueRevision: 1, institutionalSnapshot: [] })]))
      .needReassessment,
  ).toEqual(['c']);
});

test('a calendar under review whose current submission is missing is a failure', () => {
  const sent = row({ _id: 'c', status: 'em_revisao', year: 2027, campusId: 'x' });
  expect(
    report({
      calendars: [sent],
      campuses: [campus],
      calendarContents: [row({ calendarId: 'c', state: readyContent() })],
    }).failures,
  ).toEqual([{ calendarId: 'c', error: 'Calendário em análise sem o envio atual.' }]);
});
