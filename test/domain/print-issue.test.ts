import { expect, test } from 'vitest';
import { issueNote, proensLayout } from '../../src/printing/calendar-layout.ts';
import { portalVersion } from '../../scripts/frontend-version.ts';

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

// Brasília keeps UTC−3 all year: the copy reads the campus time, not the printing machine's.
const at = new Date('2026-12-01T17:32:00Z');

test('the issue line names the Brasília time, the calendar version and the portal build', () => {
  expect(issueNote({ at, calendarVersion: 7, portal: '0.12.0 (a1b2c3d)' })).toBe(
    'Emitido em 01/12/2026 às 14:32 · Calendário v7 · Portal 0.12.0 (a1b2c3d)',
  );
  // Past midnight in UTC is still the previous day in Brasília.
  expect(issueNote({ at: new Date('2026-12-02T02:05:00Z') })).toBe(
    'Emitido em 01/12/2026 às 23:05',
  );
});

test('only a printed copy carries the issue line', () => {
  const issue = { at, calendarVersion: 7, portal: '0.12.0 (a1b2c3d)' };
  expect(proensLayout(state, [], null, null, '')).not.toContain('proens-issue');
  expect(proensLayout(state, [], null, null, '', 'official', issue)).toContain(
    `<p class="proens-issue">${issueNote(issue)}</p>`,
  );
});

test('the portal version shows the short commit when the build knows it', () => {
  const commit = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  expect(portalVersion('0.12.0', commit)).toBe(`0.12.0 (${commit.slice(0, 7)})`);
  expect(portalVersion('0.12.0', '')).toBe('0.12.0');
});
