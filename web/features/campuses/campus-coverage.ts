import type { FunctionReturnType } from 'convex/server';
import { statusLabels, type CalendarStatus } from '#src/domain/calendar/lifecycle.ts';
import { matchesSearch } from '#src/shared/search-text.ts';
import type { functions } from '../../shared/convex/client.ts';

export type CampusOverviewData = FunctionReturnType<typeof functions.campuses.campusOverview>;
export type CampusOverviewItem = CampusOverviewData['campuses'][number];
export type CampusOverviewCalendar = CampusOverviewItem['calendars'][number];

export type CampusCoverage = 'sem-envio' | 'em-tramitacao' | 'vigente' | 'manual';

const inProgressStatuses = new Set<CalendarStatus>([
  'enviado',
  'em_revisao',
  'devolvido',
  'revisado',
]);

export function campusCoverageOf(campus: CampusOverviewItem): CampusCoverage {
  if (campus.manualFlow) return 'manual';
  if (campus.calendars.some((calendar) => inProgressStatuses.has(calendar.status)))
    return 'em-tramitacao';
  if (campus.calendars.some((calendar) => calendar.status === 'vigente')) return 'vigente';
  return 'sem-envio';
}

export function coverageBadge(campus: CampusOverviewItem): {
  tone: 'neutral' | 'info' | 'success' | 'warning';
  label: string;
} {
  const coverage = campusCoverageOf(campus);
  switch (coverage) {
    case 'manual':
      return { tone: 'warning', label: 'Fluxo manual · SEI' };
    case 'vigente':
      return { tone: 'success', label: 'Vigente' };
    case 'em-tramitacao':
      return { tone: 'info', label: 'Em tramitação' };
    case 'sem-envio':
      return campus.calendars.length > 0
        ? { tone: 'neutral', label: 'Só rascunho' }
        : { tone: 'neutral', label: 'Sem envio' };
  }
}

export function calendarStatusTone(
  status: CalendarStatus,
): 'neutral' | 'info' | 'success' | 'warning' {
  switch (status) {
    case 'vigente':
    case 'revisado':
      return 'success';
    case 'enviado':
    case 'em_revisao':
      return 'info';
    case 'devolvido':
      return 'warning';
    default:
      return 'neutral';
  }
}

const pluralStatusLabels: Record<CalendarStatus, readonly [string, string]> = {
  rascunho: ['rascunho', 'rascunhos'],
  enviado: ['enviado', 'enviados'],
  em_revisao: ['em revisão', 'em revisão'],
  devolvido: ['devolvido', 'devolvidos'],
  revisado: ['revisado', 'revisados'],
  vigente: ['vigente', 'vigentes'],
  arquivado: ['arquivado', 'arquivados'],
};

export function calendarBreakdownLabel(
  calendars: readonly CampusOverviewCalendar[],
  { manual = false }: { manual?: boolean } = {},
): string {
  if (!calendars.length) return '';
  if (!manual && calendars.length === 1) {
    const only = calendars[0].status;
    if (only === 'rascunho' || only === 'vigente') return '';
  }
  const counts = new Map<CalendarStatus, number>();
  for (const calendar of calendars) {
    counts.set(calendar.status, (counts.get(calendar.status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([status, count]) => {
      const [singular, plural] = pluralStatusLabels[status] ?? [
        statusLabels[status].toLowerCase(),
        statusLabels[status].toLowerCase(),
      ];
      return `${count} ${count === 1 ? singular : plural}`;
    })
    .join(' · ');
}

export function countByCoverage(campuses: readonly CampusOverviewItem[]) {
  const counts = {
    total: campuses.length,
    'sem-envio': 0,
    'em-tramitacao': 0,
    vigente: 0,
    manual: 0,
  };
  for (const campus of campuses) {
    counts[campusCoverageOf(campus)] += 1;
  }
  return counts;
}

export function matchesCampusSearch(campus: CampusOverviewItem, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const fields: string[] = [campus.name];
  if (campus.seiProcess) fields.push(campus.seiProcess);
  if (campus.manualFlow?.note) fields.push(campus.manualFlow.note);
  for (const calendar of campus.calendars) {
    fields.push(calendar.name);
    if (calendar.assignee?.name) fields.push(calendar.assignee.name);
  }
  return matchesSearch(trimmed, ...fields);
}

export function filterCampusOverview(
  campuses: readonly CampusOverviewItem[],
  {
    coverage,
    search,
  }: {
    coverage?: CampusCoverage;
    search?: string;
  },
): CampusOverviewItem[] {
  return campuses.filter((campus) => {
    if (coverage && campusCoverageOf(campus) !== coverage) return false;
    if (search && !matchesCampusSearch(campus, search)) return false;
    return true;
  });
}
