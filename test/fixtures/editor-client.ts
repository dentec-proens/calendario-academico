import type { FunctionReturnType } from 'convex/server';
type WireCalendarRecord = FunctionReturnType<typeof api.calendars.calendar>;
import { civilDate } from '../../src/domain/civil-date.ts';
import type { CalendarState } from '../../web/features/calendar-editor/types.ts';
import type { Bootstrap } from '../../web/shared/convex/types.ts';
import type { Id } from '../../convex/_generated/dataModel.js';
import { api } from '../../convex/_generated/api.js';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { teacherDayId } from './observances.ts';
import { kinds } from '../../src/domain/calendar/offers.ts';
import { missingLabelIssue } from '../../src/domain/calendar/label.ts';
import { seiPattern } from '../../src/domain/calendar/lifecycle.ts';
import { rulesetChangesBetween, rulesetVersion } from '../../src/domain/policies/registry.ts';

export const record: WireCalendarRecord = {
  id: 'synthetic-calendar' as Id<'calendars'>,
  campusId: 'campus-a' as Id<'campuses'>,
  campusName: 'Campus de teste',
  name: '2027 — Campus de teste',
  // The name keeps a short synthetic form; the label exists, as every submission requires.
  label: 'Cursos integrados',
  year: 2027,
  offerKinds: ['integrado'],
  state: {
    schemaVersion: 7,
    offers: [{ id: 'integrado', kind: 'integrado', delivery: 'a-conferir', organization: 'anual' }],
    campus: 'Campus de teste',
    year: 2027,
    weekdays: [1, 2, 3, 4, 5],
    weekConfirmed: true,
    periods: [],
    events: [],
  },
  status: 'rascunho',
  statusRevision: 0,
  courses: 'Curso sintético',
  classes: '',
  shifts: '',
  version: 1,
  catalogueRevision: 1,
  currentCatalogueRevision: 1,
  updatedAt: '2026-10-23T12:00:00Z',
  institutionalEvents: [
    {
      id: teacherDayId,
      name: 'Dia do Professor',
      start: civilDate('2027-10-15'),
      end: civilDate('2027-10-15'),
      effect: 'exclude',
      evidence: 'Base sintética',
      offers: ['integrado'],
      institutional: true,
    },
  ],
  institutionalSnapshot: [],
  submission: null,
  lastReturn: null,
  readiness: { ready: false, issues: [], warnings: [], officialApproval: false },
};
record.state.rulesetVersion = rulesetVersion(record.state);
record.institutionalSnapshot = structuredClone(record.institutionalEvents);
// Saved the day after the latest rules, so no rule change is news when the editor opens: a save on
// the very day of a version may precede it and still hears about it (`announcedRuleChanges`).
const latestRules = rulesetChangesBetween(undefined, record.state.rulesetVersion).at(-1)!.date;
record.updatedAt = new Date(Date.parse(`${latestRules}T12:00:00-03:00`) + 86_400_000).toISOString();
export const calls = {
  saves: 0,
  transitions: 0,
  failTransition: false,
  lastTransition: null as Record<string, unknown> | null,
  lastSei: null as string | null,
};
type ReplacementPreview = FunctionReturnType<typeof api.calendars.replacementPreview>;
/** What the publication dialog shows; tests set the origin and the other calendars in force. */
const replacement: ReplacementPreview = { origin: null, others: [], seiProcess: '' };
/** Every query the screen watched, to tell which reads a profile never asks for. */
const watched = new Set<string>();
/** Feedback requests, apart from `calls`; no invitation unless a test asks for one. */
const feedback = { invite: false, calls: [] as { name: string; args: Record<string, unknown> }[] };
export const fixtureProfile: {
  role: Bootstrap['user']['role'];
  campusId: Bootstrap['user']['campusId'];
} = { role: 'ADMIN', campusId: null };
/** Other calendars of the campus, for the screen that copies their dates. */
const copySources: WireCalendarRecord[] = [];
export const functions = api;
const listeners = new Set<() => void>();
const connection = {
  isWebSocketConnected: true,
  hasEverConnected: true,
  timeOfOldestInflightRequest: null,
  hasInflightRequests: false,
  inflightMutations: 0,
  inflightActions: 0,
};
export function publish() {
  for (const listener of listeners) listener();
}
function result(name: string, args?: Record<string, unknown>) {
  switch (name) {
    case 'calendars:calendar':
      return structuredClone(copySources.find((item) => item.id === args?.id) ?? record);
    case 'calendars:history':
      return {
        page: [
          {
            at: '2026-10-23T15:24:00Z',
            action: 'Calendário salvo',
            actor: 'Pessoa editora',
            calendar: record.name,
            version: 2,
          },
          {
            at: '2026-10-22T13:10:00Z',
            action: 'Calendário criado',
            actor: 'Pessoa editora',
            calendar: record.name,
            version: 1,
          },
        ],
        isDone: true,
        continueCursor: '',
      };
    case 'calendars:calendarPage':
      return { page: [record, ...copySources], isDone: true, continueCursor: '' };
    case 'operations:availability':
      return { maintenance: false };
    case 'presence:online':
      return [];
    case 'calendars:submissionContent':
      // A returned calendar compares itself with the submission it answers.
      return {
        state: record.state,
        institutionalSnapshot: record.institutionalSnapshot,
        catalogueRevision: record.catalogueRevision,
      };
    case 'calendars:replacementPreview':
      return structuredClone(replacement);
    case 'calendars:calendarSubmissions':
      return { page: [], isDone: true, continueCursor: '', defaultBases: [], related: [] };
    default:
      return { page: [], isDone: true, continueCursor: '' };
  }
}
export const convex = {
  url: 'http://127.0.0.1',
  connectionState: () => connection,
  subscribeToConnectionState: () => () => {},
  watchQuery(reference: FunctionReference<'query'>, args?: Record<string, unknown>) {
    const name = getFunctionName(reference);
    watched.add(name);
    let cached = result(name, args);
    return {
      localQueryResult: () => cached,
      journal: () => undefined,
      onUpdate(callback: () => void) {
        const listener = () => {
          cached = result(name, args);
          callback();
        };
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  },
  query: (reference: FunctionReference<'query'>) =>
    Promise.resolve(result(getFunctionName(reference))),
  mutation(reference: FunctionReference<'mutation'>, args: Record<string, unknown>) {
    switch (getFunctionName(reference)) {
      case 'calendars:saveCalendar': {
        const body = args.body as { state: CalendarState; version: number };
        if (body.version !== record.version)
          return Promise.reject(
            Object.assign(new Error('Há versão mais recente. Reabra o calendário.'), {
              status: 409,
              code: 'VERSION_CONFLICT',
            }),
          );
        calls.saves++;
        const serverRuleset = record.state.rulesetVersion;
        record.state = { ...structuredClone(body.state), rulesetVersion: serverRuleset };
        record.offerKinds = kinds(body.state);
        record.version++;
        publish();
        return Promise.resolve({
          base: {
            revision: record.currentCatalogueRevision,
            events: record.institutionalEvents,
          },
          state: structuredClone(record.state),
          version: record.version,
          updatedAt: record.updatedAt,
          readiness: record.readiness,
        });
      }
      case 'calendars:updateCalendarIdentity': {
        const body = args.body as { courses: string; classes: string; shifts: string };
        Object.assign(record, {
          courses: body.courses.trim(),
          classes: body.classes.trim(),
          shifts: body.shifts.trim(),
        });
        publish();
        return Promise.resolve({ ok: true });
      }
      case 'calendars:renameCalendar': {
        const label = (args.label as string).trim();
        // The server requires the label; this fixture does not model the repeated ones.
        if (!label)
          return Promise.reject(Object.assign(new Error(missingLabelIssue), { status: 409 }));
        const base = record.name.split(' — ').slice(0, 2).join(' — ');
        Object.assign(record, { label, name: `${base} — ${label}` });
        publish();
        return Promise.resolve({ ok: true });
      }
      case 'calendars:updateCalendarSei': {
        const seiProcess = (args.seiProcess as string).trim();
        calls.lastSei = seiProcess;
        // As the server, the format is checked; this fixture does not model who may change it.
        if (seiProcess && !seiPattern.test(seiProcess))
          return Promise.reject(
            Object.assign(new Error('Informe o processo SEI no formato 00000.000000/0000-00.'), {
              status: 400,
            }),
          );
        record.seiProcess = seiProcess || undefined;
        publish();
        return Promise.resolve({ ok: true });
      }
      case 'calendars:transitionCalendar': {
        calls.transitions++;
        if (calls.failTransition) return Promise.reject(new Error('Falha sintética ao enviar.'));
        calls.lastTransition = structuredClone(args);
        const { action } = args as { action: string };
        record.status =
          action === 'submit' ? 'enviado' : action === 'publish' ? 'vigente' : 'rascunho';
        record.statusRevision++;
        publish();
        return Promise.resolve({ status: record.status, statusRevision: record.statusRevision });
      }
      case 'feedback:openFeedbackPrompt':
      case 'feedback:rateFeedback':
      case 'feedback:dismissFeedback':
      case 'feedback:commentFeedback':
      case 'feedback:sendFeedback': {
        const name = getFunctionName(reference);
        feedback.calls.push({ name, args: structuredClone(args) });
        return Promise.resolve(
          name === 'feedback:openFeedbackPrompt' && feedback.invite ? 'feedback-1' : null,
        );
      }
      default:
        return Promise.reject(
          new Error(`Mutação sintética não implementada: ${getFunctionName(reference)}`),
        );
    }
  },
  action(reference: FunctionReference<'action'>, _args: Record<string, unknown>): Promise<unknown> {
    return Promise.reject(
      new Error(`Action sintética não implementada: ${getFunctionName(reference)}`),
    );
  },
};
window.editorTest = {
  record,
  calls,
  replacement,
  feedback,
  watched: () => [...watched],
  addCopySource(source) {
    copySources.push({ ...structuredClone(record), ...source });
    publish();
  },
};
window.publishReviewerCalendar = () => {
  publish();
  return Promise.resolve();
};
declare global {
  interface Window {
    editorTest: {
      record: typeof record;
      calls: typeof calls;
      replacement: ReplacementPreview;
      feedback: typeof feedback;
      watched: () => string[];
      addCopySource: (source: Partial<WireCalendarRecord>) => void;
    };
    publishReviewerCalendar: () => Promise<void>;
  }
}
