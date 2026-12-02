import { equalValues } from '../../shared/equal.ts';
import { readCalendarOfferInput } from './normalization/input.ts';
import { applicableEvents, inspectCalendar } from './base.ts';
import type { CatalogueEvent } from '../institution/catalogue.ts';
import { readActivityDates, readCalendarDates } from './civil-dates.ts';
import { isEditable, isPublished, type CalendarStatus } from './lifecycle.ts';
import type { InstitutionalEventSnapshot } from './model.ts';
import { prepareOfferCalendarSave } from './prepare-save.ts';
import { contentIssues } from './readiness.ts';
import { rulesetVersion } from '../policies/registry.ts';

/** The copy of the base a submission keeps. */
export interface RehearsalSubmission {
  catalogueRevision: number;
  institutionalSnapshot: Record<string, unknown>[];
}
export interface RehearsalCalendar {
  status: CalendarStatus;
  year: number;
  campus: string;
  /**
   * What the campus wrote. A content stored before the base was frozen only on publication may
   * still carry the rules stamp, which a save keeps.
   */
  state: Record<string, unknown>;
  /**
   * The current submission, whose copy of the base the parecer was made against. A calendar keeps
   * no copy of its own until the publication freezes one.
   */
  submitted?: RehearsalSubmission;
  /**
   * Whether a published calendar keeps the copy of the base it was published under, in
   * `publication` or, until the migration ends, in its own fields.
   */
  frozen?: boolean;
}
export interface RehearsalBase {
  revision: number;
  events: CatalogueEvent[];
}
/** A difference between what is stored and what a save would write, under a collapsed path. */
export interface RehearsalChange {
  path: string;
  before: unknown;
  after: unknown;
}
export type RehearsalResult =
  | { outcome: 'saves'; changed: RehearsalChange[] }
  | { outcome: 'fails'; error: string }
  | { outcome: 'unaffected' }
  | { outcome: 'reassess' }
  | { outcome: 'needs-return' };

/** What differs, one entry per path, with list positions collapsed: `periods[].end`. */
function changedPaths(before: unknown, after: unknown, path = ''): RehearsalChange[] {
  if (equalValues(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    const seen = new Map<string, RehearsalChange>();
    for (const [i, item] of before.entries())
      for (const change of changedPaths(item, after[i], `${path}[]`))
        if (!seen.has(change.path)) seen.set(change.path, change);
    return [...seen.values()];
  }
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) =>
      changedPaths(
        (before as Record<string, unknown>)[key],
        (after as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key,
      ),
    );
  }
  return [{ path, before, after }];
}

/**
 * Runs one stored calendar through the checks a real save goes through, with the rules of the code
 * being released: a calendar in editing must keep saving with no action from the campus.
 */
export function rehearseCalendar(
  calendar: RehearsalCalendar,
  base: RehearsalBase,
): RehearsalResult {
  // A published calendar reads only the base frozen with it, and there is nothing to return.
  if (isPublished(calendar.status))
    return calendar.frozen
      ? { outcome: 'unaffected' }
      : { outcome: 'fails', error: 'Calendário publicado sem a cópia da base.' };
  const stored = JSON.parse(JSON.stringify(calendar.state)) as Record<string, unknown>;
  try {
    const state = {
      ...(readCalendarDates(calendar.state as never) as object),
      year: calendar.year,
      campus: calendar.campus,
    } as unknown as Parameters<typeof applicableEvents>[1] & Parameters<typeof rulesetVersion>[0];
    const events = applicableEvents(base, state).map(
      readActivityDates,
    ) as InstitutionalEventSnapshot[];
    // Under review, only a pendency asks for a return; events changed since the submission the
    // parecer answers outdate it.
    if (!isEditable(calendar.status)) {
      if (contentIssues(state as never, events).length) return { outcome: 'needs-return' };
      // Under review means submitted: without the submission there is no parecer to reassess, and
      // the backend would refuse to conclude or publish it, whatever the release.
      const reference = calendar.submitted;
      if (!reference)
        return { outcome: 'fails', error: 'Calendário em análise sem o envio atual.' };
      const assessment = inspectCalendar(
        {
          state,
          catalogueRevision: reference.catalogueRevision,
          institutionalSnapshot: reference.institutionalSnapshot.map((event) =>
            readActivityDates(event as never),
          ) as InstitutionalEventSnapshot[],
        },
        {
          currentCatalogueRevision: base.revision,
          institutionalEvents: events,
          currentRulesetVersion: rulesetVersion(state),
        },
      );
      return { outcome: assessment.kind === 'events' ? 'reassess' : 'unaffected' };
    }
    const prepared = prepareOfferCalendarSave(
      state as never,
      readCalendarOfferInput({ ...state, rulesetVersion: rulesetVersion(state) }) as never,
      {
        storedContent: stored,
        catalogue: base as never,
        allowOfferRemoval: calendar.status === 'rascunho',
      },
    );
    return {
      outcome: 'saves',
      changed: changedPaths(stored, JSON.parse(JSON.stringify(prepared.content))),
    };
  } catch (cause) {
    return { outcome: 'fails', error: cause instanceof Error ? cause.message : String(cause) };
  }
}
