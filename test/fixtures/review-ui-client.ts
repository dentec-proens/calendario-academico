import type { reviews as reviewOperations } from '../../web/shared/convex/reviews.ts';
import type { Bootstrap, Status } from '../../web/shared/convex/types.ts';
import type { Id } from '../../convex/_generated/dataModel.js';
import { api } from '../../convex/_generated/api.js';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { reviewSupport } from '../../src/domain/reviews/technical-support.ts';
import { initialConclusion } from '../../src/domain/reviews/conclusion.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { calendarOffersFixture } from './calendar-offers.ts';
import { definedStage, semesterLink } from '../helpers/activity-links.ts';
import { activityPlan } from '../../src/domain/calendar/activities/plan.ts';
import { assessed, carryOver } from '../../src/domain/reviews/carry-over.ts';
import { reviewEditable } from '../../src/domain/calendar/lifecycle.ts';
import { mergeReassessment, pendingReassessment } from '../../src/domain/reviews/reassessment.ts';

type Support = Awaited<ReturnType<typeof reviewOperations.get>>;
/** The synthetic calendar under review; `publishHolidays` and `publishInternalDates` add dates to its criteria. */
const reviewRecord = () => ({
  id: 'synthetic-review',
  name: '2027 — Campus de teste',
  version: 1,
  state: {
    year: 2027,
    campus: 'Campus de teste',
    schemaVersion: 7 as const,
    offers: [
      {
        id: 'integrado',
        kind: 'integrado' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
      },
    ],
    weekdays: [],
    weekConfirmed: false,
    periods: [],
    events: [],
  },
});
const support = reviewSupport(reviewRecord(), []);
const initial = {
  ...support,
  calendar: {
    ...support.calendar,
    id: support.calendar.id as Id<'calendars'>,
    campus: support.calendar.campus ?? '',
    courses: 'Curso de teste',
  },
  catalogueRevision: 1,
  baseIdentity: 'base-v3:synthetic',
  baseChanges: [],
  contentIssues: [],
  initialConclusion: initialConclusion(support),
  // Held by the person of the fixture, `user` below: only the holder changes a parecer, so most
  // tests start from one already assumed, and `publishRelease` gives one nobody holds.
  assignee: {
    id: 'synthetic-reviewer' as Id<'users'>,
    name: 'Parecerista de teste',
    at: '2026-10-23T15:00:00Z',
  },
  review: null,
  reopenedCriteria: null,
  stale: false,
  status: 'enviado',
  statusRevision: 1,
  submission: {
    id: 'synthetic-submission' as Id<'calendarSubmissions'>,
    sequence: 1,
    submittedAt: '2026-10-23T15:00:00Z',
    submittedBy: 'Campus de teste',
    submittedFrom: 'rascunho',
    outcome: 'submitted',
  },
} as Support;
let snapshot = structuredClone(initial);
/** The system reads the calendar again: its criteria and its dates change together. */
function adopt(read: ReturnType<typeof reviewSupport>) {
  snapshot.criteria = read.criteria as Support['criteria'];
  snapshot.dates = read.dates;
}
const calls = {
  saves: 0,
  failSave: false,
  deferNextSave: false,
  pendingSave: false,
  /** Reads of the parecer by `reviews.get` that fail before one goes through. */
  failReads: 0,
  /** Reads of the parecer by `reviews.get`, failed ones included. */
  reads: 0,
  /**
   * The next save reaches the live queries only after the next read of the parecer settles, as if
   * the read went out before the update arrived. Otherwise, as Convex does, a save resolves only
   * after the live queries show it, and here after the page rendered them.
   */
  deferLiveAfterSave: false,
  /** The next save goes through and the calendar changes right after it, before it is read back. */
  changeAfterSave: false,
  lastSave: null as Parameters<typeof reviewOperations.save>[1] | null,
  conclusionSaves: 0,
  lastConclusionSave: null as { revision: number; conclusion: string } | null,
  lastSei: null as string | null,
  /** Confirmations of the reassessment by "Confirmo que reavaliei". */
  confirmations: 0,
  lastTransition: null as Record<string, unknown> | null,
};
let finishPendingSave: (() => void) | undefined;
/** A save whose live update waits for the next read of the parecer; see `deferLiveAfterSave`. */
let liveAfterRead = false;
/** A turn of the event loop that the page's held timers do not stop, so the page renders. */
const nextTask = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
function publish() {
  listeners.forEach((listener) => listener.refresh());
  listeners.forEach((listener) => listener.notify());
}
/** As the server: only who holds the parecer changes it. */
function assertHolder(purpose: string) {
  if (snapshot.assignee?.id !== user.id)
    throw new Error(
      `${snapshot.assignee ? `${snapshot.assignee.name} assumiu este parecer` : 'Este parecer está sem responsável'}. Assuma-o para ${purpose}.`,
    );
}
function setAssignee(id: Id<'users'>, name: string) {
  snapshot.assignee = { id, name, at: '2026-10-23T15:00:00Z' };
  publish();
}
const listeners = new Set<{ refresh: () => void; notify: () => void }>();
const user: Bootstrap['user'] = {
  id: 'synthetic-reviewer' as Id<'users'>,
  name: 'Parecerista de teste',
  email: 'parecer@example.invalid',
  // Reviewers are the usual case; a test opens the page with ?role=ADMIN for what only they see.
  role: new URLSearchParams(location.search).get('role') === 'ADMIN' ? 'ADMIN' : 'PARECERISTA',
  active: true,
  campusId: null,
  inviteExpiresAt: null,
  loginMethod: 'local',
};
export const info: Bootstrap = {
  user,
  campuses: [
    { id: 'synthetic-campus' as Id<'campuses'>, name: 'Campus de teste', archived: false },
  ],
  users: [user],
  calendars: [],
  catalogue: { revision: 1, events: [] },
};
export const status: Status = { user, hosted: true, setupRequired: false, googleEnabled: false };
const calendars: Bootstrap['calendars'] = [
  {
    id: 'synthetic-review' as Id<'calendars'>,
    name: '2027 — Campus de teste',
    campusId: 'synthetic-campus' as Id<'campuses'>,
    campusName: 'Campus de teste',
    year: 2027,
    offerKinds: ['integrado'],
    status: 'enviado',
    statusRevision: 1,
    courses: 'Curso de teste',
    classes: '',
    shifts: '',
    version: 1,
    updatedAt: '2026-10-23T15:00:00Z',
  },
];

/** The submission under review becomes the second round, which answers the returned first. */
function openSecondRound() {
  snapshot.submission = {
    ...snapshot.submission!,
    id: 'synthetic-round-2' as Id<'calendarSubmissions'>,
    sequence: 2,
    submittedFrom: 'devolvido',
    previousSubmissionId: 'synthetic-round-1' as Id<'calendarSubmissions'>,
  };
}

/** Filled by `publishResubmission`: a second round that answers the returned first one. */
let submissions: ReturnType<typeof returnedRound> | null = null;
function returnedRound(returnedCriteria?: { criterionId: string; title: string; note?: string }[]) {
  const round = (sequence: number, decisions: unknown[]) => ({
    id: `synthetic-round-${sequence}`,
    sequence,
    submittedAt: '2026-10-23T15:00:00Z',
    submittedBy: 'Campus de teste',
    decisions,
    ...(sequence > 1 ? { previousSubmissionId: `synthetic-round-${sequence - 1}` } : {}),
  });
  return {
    page: [
      round(2, []),
      round(1, [
        {
          action: 'returned',
          at: '2026-10-22T15:00:00Z',
          by: { id: user.id, name: user.name },
          note: 'Ajustar a semana letiva.',
          ...(returnedCriteria ? { returnedCriteria } : {}),
        },
      ]),
    ],
    isDone: true,
    continueCursor: '',
    defaultBases: ['synthetic-round-1'],
    related: [],
  };
}

/** Whether the saved parecer answers the open submission, calendar and base, as on the server. */
function stampsCurrent() {
  const review = snapshot.review;
  return (
    !!review &&
    review.submissionId === snapshot.submission?.id &&
    review.calendarVersion === snapshot.calendar.version &&
    review.baseIdentity === snapshot.baseIdentity
  );
}

/** The queue rows as the server lists them. */
function queueRows() {
  // As the server, criteria the rules reopened no longer count as assessed, while the parecer
  // can change; afterwards the list counts what was saved.
  const editable = reviewEditable(snapshot.status);
  const reopened = editable ? snapshot.reopenedCriteria : null;
  const carried = carryOver(snapshot.criteria, snapshot.review?.entries ?? [], reopened);
  const persisted = editable ? snapshot.review?.reassessment?.reopened : undefined;
  const pending = new Set([
    ...carried.filter((item) => item.outcome === 'reopened').map((item) => item.id),
    ...(persisted
      ? pendingReassessment(snapshot.criteria, snapshot.review?.entries ?? [], persisted)
      : []
    ).map((criterion) => criterion.id),
  ]);
  // As the server, saving the first parecer starts the review and moves the calendar there.
  return calendars.map((calendar) => ({
    ...calendar,
    status: snapshot.review ? ('em_revisao' as const) : ('enviado' as const),
    statusAt: '2026-10-23T15:00:00Z',
    assignee: snapshot.assignee,
    submission: {
      id: 'synthetic-submission' as Id<'calendarSubmissions'>,
      sequence: 1,
      submittedAt: '2026-10-23T15:00:00Z',
      resubmission: false,
    },
    review: snapshot.review
      ? {
          revision: snapshot.review.revision,
          reviewerName: snapshot.review.reviewer.name,
          updatedAt: snapshot.review.updatedAt,
          reviewed: carried.filter((item) => item.outcome === 'kept' && assessed(item.saved))
            .length,
          total: snapshot.criteria.length,
          calendarChanged: snapshot.review.calendarVersion !== calendar.version,
          otherSubmission: false,
          rulesChanged: reopened !== null,
          reopened:
            reopened === 'all'
              ? reopened
              : reopened === null && !pending.size
                ? null
                : pending.size,
        }
      : null,
  }));
}

function matchesHolder(assigneeId: Id<'users'> | undefined, holder?: string) {
  if (!holder) return true;
  if (holder === 'mine') return assigneeId === user.id;
  if (holder === 'none') return assigneeId === undefined;
  return assigneeId === holder;
}

function query(
  reference: FunctionReference<'query'>,
  args: { status?: string; submissionId?: string; holder?: string } = {},
) {
  switch (getFunctionName(reference)) {
    case 'reviews:review':
      return structuredClone(snapshot);
    case 'calendars:calendarPage':
      return { page: calendars, isDone: true, continueCursor: '' };
    case 'reviews:reviewQueue':
      return {
        page: queueRows().filter(
          (calendar) =>
            calendar.status === (args.status ?? 'enviado') &&
            matchesHolder(calendar.assignee?.id, args.holder),
        ),
        isDone: true,
        continueCursor: '',
      };
    case 'reviews:reviewers':
      return [{ id: user.id, name: user.name }];
    case 'reviews:reviewQueueCounts': {
      const rows = queueRows().filter((calendar) =>
        matchesHolder(calendar.assignee?.id, args.holder),
      );
      const count = (status: string) => ({
        count: rows.filter((calendar) => calendar.status === status).length,
        more: false,
      });
      return {
        enviado: count('enviado'),
        em_revisao: count('em_revisao'),
        devolvido: count('devolvido'),
        revisado: count('revisado'),
        vigente: count('vigente'),
        arquivado: count('arquivado'),
      };
    }
    case 'calendars:calendarSubmissions':
      return (
        submissions ?? {
          page: [],
          isDone: true,
          continueCursor: '',
          defaultBases: [],
          related: [],
        }
      );
    case 'calendars:submissionContent': {
      const { state } = reviewRecord();
      return {
        // The second round confirmed the week the first one left open.
        state: { ...state, weekConfirmed: args.submissionId === 'synthetic-round-2' },
        institutionalSnapshot: [],
        catalogueRevision: 1,
      };
    }
    // The document itself is covered by the export tests; the interface only shows it.
    case 'reviews:exportReview': {
      if (!snapshot.review) throw new Error('Salve o parecer antes de exportar.');
      if (snapshot.stale)
        throw new Error(
          snapshot.status === 'revisado'
            ? 'O parecer está desatualizado. Reabra a revisão e reavalie os critérios antes de exportar.'
            : 'O parecer está desatualizado. Reavalie os critérios e confirme a reavaliação antes de exportar.',
        );
      const conclusion = snapshot.review.conclusion || 'Parecer sintético.';
      const body = `<article><h1>PARECER</h1><p>${conclusion}</p></article>`;
      return {
        html: `<!doctype html><html><body>${body}</body></html>`,
        body,
        text: `PARECER\n\n${conclusion}`,
      };
    }
    default:
      throw new Error(`Consulta sintética não implementada: ${getFunctionName(reference)}`);
  }
}
export const functions = api;
export const convex = {
  url: 'http://127.0.0.1',
  connectionState: () => ({
    isWebSocketConnected: true,
    hasEverConnected: true,
    timeOfOldestInflightRequest: null,
    hasInflightRequests: false,
    inflightMutations: 0,
    inflightActions: 0,
  }),
  subscribeToConnectionState: () => () => {},
  query: (reference: FunctionReference<'query'>) => {
    if (getFunctionName(reference) !== 'reviews:review') return Promise.resolve(query(reference));
    calls.reads++;
    const read =
      calls.failReads > 0
        ? (calls.failReads--, Promise.reject(new Error('Falha sintética ao ler o parecer.')))
        : Promise.resolve(query(reference));
    if (liveAfterRead) {
      liveAfterRead = false;
      void read
        .catch(() => undefined)
        .then(nextTask)
        .then(publish);
    }
    return read;
  },
  mutation: async (
    reference: FunctionReference<'mutation'>,
    args: { body: Parameters<typeof reviewOperations.save>[1] },
  ) => {
    if (getFunctionName(reference) === 'reviews:assumeReview') {
      setAssignee(user.id, user.name);
      return null;
    }
    if (getFunctionName(reference) === 'reviews:releaseReview') {
      snapshot.assignee = null;
      publish();
      return null;
    }
    if (getFunctionName(reference) === 'reviews:confirmReviewReassessment') {
      calls.confirmations++;
      if (!snapshot.review) throw new Error('Salve o parecer antes de confirmar a reavaliação.');
      assertHolder('confirmar a reavaliação');
      // As the server, the confirmation stamps the parecer with the current calendar and base.
      snapshot.review = {
        ...snapshot.review,
        submissionId: snapshot.submission?.id,
        calendarVersion: snapshot.calendar.version,
        catalogueRevision: snapshot.catalogueRevision,
        baseIdentity: snapshot.baseIdentity,
        revision: snapshot.review.revision + 1,
      };
      snapshot.stale = snapshot.reopenedCriteria !== null;
      publish();
      await nextTask();
      return { revision: snapshot.review.revision };
    }
    if (getFunctionName(reference) === 'calendars:updateCalendarSei') {
      const { seiProcess } = args as unknown as { seiProcess: string };
      calls.lastSei = seiProcess;
      snapshot.calendar = { ...snapshot.calendar, seiProcess: seiProcess.trim() || undefined };
      publish();
      return { ok: true };
    }
    if (getFunctionName(reference) === 'calendars:transitionCalendar') {
      const transitionArgs = args as unknown as { action?: string; reassessed?: boolean };
      calls.lastTransition = structuredClone(args);
      if (transitionArgs.reassessed && snapshot.review) {
        snapshot.review = {
          ...snapshot.review,
          submissionId: snapshot.submission?.id,
          calendarVersion: snapshot.calendar.version,
          catalogueRevision: snapshot.catalogueRevision,
          baseIdentity: snapshot.baseIdentity,
          revision: snapshot.review.revision + 1,
        };
        snapshot.stale = false;
      }
      const nextStatus: Record<string, Support['status']> = {
        conclude: 'revisado',
        reopen: 'em_revisao',
        publish: 'vigente',
        unpublish: 'revisado',
        archive: 'arquivado',
        reinstate: 'vigente',
        return: 'devolvido',
      };
      snapshot.status = nextStatus[transitionArgs.action ?? ''] ?? 'devolvido';
      snapshot.statusRevision++;
      publish();
      return { status: snapshot.status, statusRevision: snapshot.statusRevision };
    }
    if (getFunctionName(reference) === 'reviews:saveReviewConclusion') {
      const { revision, conclusion } = args as unknown as {
        revision: number;
        conclusion: string;
      };
      calls.conclusionSaves++;
      if (calls.deferNextSave) {
        calls.deferNextSave = false;
        calls.pendingSave = true;
        await new Promise<void>((resolve) => {
          finishPendingSave = resolve;
        });
        calls.pendingSave = false;
      }
      if (calls.failSave) return Promise.reject(new Error('Falha sintética ao salvar.'));
      calls.lastConclusionSave = { revision, conclusion };
      if (snapshot.status !== 'revisado')
        throw new Error(
          'A conclusão só pode ser alterada isoladamente enquanto o calendário está revisado.',
        );
      if (!snapshot.review || snapshot.stale)
        throw new Error(
          'O parecer está desatualizado. Reabra a revisão e reavalie os critérios antes de alterar a conclusão.',
        );
      if (revision !== snapshot.review.revision)
        throw new Error('Outro revisor atualizou este parecer. Reabra antes de salvar.');
      snapshot.review = {
        ...snapshot.review,
        revision: snapshot.review.revision + 1,
        conclusion,
        reviewer: { id: user.id, name: user.name },
        updatedAt: '2026-10-23T15:00:00Z',
      };
      publish();
      await nextTask();
      await nextTask();
      return { revision: snapshot.review.revision };
    }
    if (getFunctionName(reference) !== 'reviews:saveReview')
      return Promise.reject(new Error('Mutação sintética não implementada.'));
    calls.saves++;
    if (calls.deferNextSave) {
      calls.deferNextSave = false;
      calls.pendingSave = true;
      await new Promise<void>((resolve) => {
        finishPendingSave = resolve;
      });
      calls.pendingSave = false;
    }
    if (calls.failSave) return Promise.reject(new Error('Falha sintética ao salvar.'));
    const body = args.body;
    calls.lastSave = structuredClone(body);
    if (
      body.calendarVersion !== snapshot.calendar.version ||
      body.baseIdentity !== snapshot.baseIdentity
    )
      throw new Error('O calendário ou a base mudou. Reabra a revisão.');
    if (body.revision !== (snapshot.review?.revision ?? 0))
      throw new Error('Outro revisor atualizou este parecer. Reabra antes de salvar.');
    assertHolder('salvar');
    const prior = snapshot.review;
    // As the server, an outdated parecer is saved with the stamps it had until it is confirmed,
    // and keeps what the rules reopened while it answers the same submission.
    const stamped = !prior || !!body.acknowledgeStale || stampsCurrent();
    const stamps = stamped
      ? {
          submissionId: body.submissionId,
          calendarVersion: body.calendarVersion,
          catalogueRevision: body.catalogueRevision,
          baseIdentity: body.baseIdentity,
        }
      : {
          submissionId: prior.submissionId,
          calendarVersion: prior.calendarVersion,
          catalogueRevision: prior.catalogueRevision,
          baseIdentity: prior.baseIdentity,
        };
    const reassessment =
      prior &&
      mergeReassessment(
        prior,
        snapshot.reopenedCriteria,
        prior.submissionId === stamps.submissionId,
      );
    snapshot.review = {
      calendarId: snapshot.calendar.id,
      ...stamps,
      rulesetVersion: body.rulesetVersion,
      revision: body.revision + 1,
      entries: structuredClone(body.entries),
      conclusion: body.conclusion,
      applicableNorm: body.applicableNorm ?? '',
      source: 'SEI 4422750',
      officialApproval: false,
      reviewer: { id: user.id, name: user.name },
      updatedAt: '2026-10-23T15:00:00Z',
      ...(reassessment ? { reassessment } : {}),
    };
    // As the server, a saved parecer follows the current rules, and is current unless it kept
    // the stamps of an earlier calendar.
    snapshot.reopenedCriteria = null;
    snapshot.stale = !stamped;
    if (calls.changeAfterSave) {
      calls.changeAfterSave = false;
      snapshot.calendar.version++;
      calendars[0].version = snapshot.calendar.version;
      snapshot.stale = true;
    }
    if (calls.deferLiveAfterSave) {
      calls.deferLiveAfterSave = false;
      liveAfterRead = true;
    } else {
      publish();
      // The page renders the live update before the save returns, as it may with Convex.
      await nextTask();
      await nextTask();
      await nextTask();
    }
    return { revision: snapshot.review.revision };
  },
  watchQuery: (reference: FunctionReference<'query'>, args: { status?: string } = {}) => {
    const read = (): { value: unknown; error?: Error } => {
      try {
        return { value: query(reference, args) };
      } catch (cause) {
        return {
          value: undefined,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        };
      }
    };
    let current = read();
    return {
      onUpdate: (notify: () => void) => {
        const listener = {
          notify,
          refresh: () => {
            current = read();
          },
        };
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      localQueryResult: () => {
        if (current.error) throw current.error;
        return current.value;
      },
      journal: () => undefined,
    };
  },
};
window.reviewUiTest = {
  calls,
  publishAssignee: (name: string) => setAssignee('synthetic-colleague' as Id<'users'>, name),
  publishRelease() {
    snapshot.assignee = null;
    publish();
  },
  /** A parecer under review with every criterion assessed under the current rules. */
  publishAssessedReview() {
    window.reviewUiTest.publishTightenedReview();
    snapshot.review!.rulesetVersion = snapshot.rulesetVersion;
    snapshot.review!.entries = snapshot.review!.entries.map((entry) => ({
      ...entry,
      status: 'ATENDIDO',
    }));
    snapshot.reopenedCriteria = null;
    snapshot.stale = false;
    snapshot.status = 'em_revisao';
    publish();
  },
  /** A new version of the calendar after the parecer was saved, as a resubmission brings. */
  publishCalendarChange() {
    snapshot.calendar.version++;
    calendars[0].version = snapshot.calendar.version;
    snapshot.stale = !!snapshot.review;
    publish();
  },
  /** The opened submission becomes the second round, sent in answer to the returned first. */
  publishResubmission() {
    submissions = returnedRound();
    openSecondRound();
    publish();
  },
  /** The opened submission becomes the second round, sent in answer to a return with criteria. */
  publishAnsweredReturn() {
    submissions = returnedRound([
      { criterionId: 'VI', title: 'Aproveitamento e certificação', note: 'Falta o prazo.' },
      { criterionId: 'minutes', title: 'Atas do CGPC e do Codic' },
    ]);
    openSecondRound();
    publish();
  },
  /** The opened submission is the third, after the campus withdrew the first two. */
  publishAfterWithdrawals() {
    const withdrawnRound = (sequence: number) => ({
      id: `synthetic-round-${sequence}`,
      sequence,
      submittedAt: '2026-10-22T15:00:00Z',
      submittedBy: 'Campus de teste',
      decisions: [
        { action: 'withdrawn', at: '2026-10-22T16:00:00Z', by: { id: user.id, name: user.name } },
      ],
    });
    submissions = {
      page: [
        {
          id: 'synthetic-round-3',
          sequence: 3,
          submittedAt: '2026-10-23T15:00:00Z',
          submittedBy: 'Campus de teste',
          decisions: [],
        },
        withdrawnRound(2),
        withdrawnRound(1),
      ],
      isDone: true,
      continueCursor: '',
      defaultBases: [],
      related: [],
    } as unknown as typeof submissions;
    snapshot.submission = {
      ...snapshot.submission!,
      id: 'synthetic-round-3' as Id<'calendarSubmissions'>,
      sequence: 3,
    };
    publish();
  },
  publishStatus(status: Support['status']) {
    snapshot.status = status;
    publish();
  },
  /** Pendencies the rules in force find in the calendar, which only the campus corrects. */
  publishContentIssues(issues: string[]) {
    snapshot.contentIssues = issues;
    publish();
  },
  publishReview(note: string) {
    if (!snapshot.review) throw new Error('Salve uma revisão antes da atualização remota.');
    const [first, ...others] = snapshot.review.entries;
    snapshot.review = {
      ...snapshot.review,
      entries: [{ ...first!, notes: note }, ...others],
      revision: snapshot.review.revision + 1,
    };
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  publishLegacy2027Review() {
    snapshot.rulesetVersion = 'consup-292-2027-v1';
    snapshot.review = {
      calendarId: snapshot.calendar.id,
      calendarVersion: snapshot.calendar.version,
      catalogueRevision: snapshot.catalogueRevision,
      baseIdentity: snapshot.baseIdentity,
      revision: 1,
      entries: snapshot.criteria.map((criterion) => ({
        id: criterion.id,
        status: 'ATENDIDO',
        reviewed: true,
        notes:
          criterion.id === 'XXV'
            ? 'Semana cultural conforme a regra anterior.'
            : 'Conferência anterior.',
      })),
      conclusion: 'Conclusão anterior: todos os critérios atendidos.',
      applicableNorm: 'Norma anterior',
      source: 'SEI 4422750',
      officialApproval: false,
      reviewer: { id: user.id, name: user.name },
      updatedAt: '2026-10-23T15:00:00Z',
    };
    // Saved without a ruleset version: every criterion goes back to the reviewer.
    snapshot.reopenedCriteria = 'all';
    snapshot.stale = true;
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /**
   * A parecer with every criterion assessed under v16, opened under v17, which tightened only the
   * transfer notices (VIII): that criterion goes back to the reviewer and the others stay.
   */
  publishTightenedReview() {
    snapshot.rulesetVersion = 'consup-292-2027-v17';
    snapshot.review = {
      calendarId: snapshot.calendar.id,
      submissionId: 'synthetic-submission' as Id<'calendarSubmissions'>,
      calendarVersion: snapshot.calendar.version,
      catalogueRevision: snapshot.catalogueRevision,
      baseIdentity: snapshot.baseIdentity,
      rulesetVersion: 'consup-292-2027-v16',
      revision: 1,
      entries: snapshot.criteria.map((criterion) => ({
        id: criterion.id,
        status: criterion.id === 'VIII' ? 'NAO_APLICAVEL' : 'ATENDIDO',
        reviewed: true,
        notes: criterion.id === 'VIII' ? 'Edital a critério do campus.' : 'Conferência anterior.',
      })),
      conclusion: 'Conclusão anterior do parecerista.',
      applicableNorm: 'Norma anterior',
      source: 'SEI 4422750',
      officialApproval: false,
      reviewer: { id: user.id, name: user.name },
      updatedAt: '2026-10-23T15:00:00Z',
    };
    snapshot.assignee = { id: user.id, name: user.name, at: '2026-10-23T15:00:00Z' };
    snapshot.reopenedCriteria = ['VIII'];
    snapshot.stale = true;
    publish();
  },
  /** Holidays from the base, one moved by the campus (an observance), and one of the campus. */
  publishHolidays() {
    const holiday = (id: string, name: string, day: string, extra: object = {}) => ({
      id,
      name,
      start: civilDate(day),
      end: civilDate(day),
      effect: 'exclude' as const,
      category: 'feriado',
      offers: ['integrado'],
      evidence: '',
      ...extra,
    });
    const base = { institutional: true, evidence: 'Resolução 292, art. 2º' };
    adopt(
      reviewSupport(reviewRecord(), [
        holiday('christmas', 'Natal', '2027-12-25', base),
        holiday('teacher', 'Dia do Professor', '2027-10-13', {
          ...base,
          originalStart: civilDate('2027-10-15'),
        }),
        holiday('carnival', 'Carnaval', '2027-02-09', { ...base, category: 'recesso' }),
        holiday('recess', 'Recesso acadêmico e administrativo', '2027-02-08', {
          ...base,
          category: 'recesso',
        }),
        holiday('patron', 'Feriado - Padroeira do município', '2027-09-08'),
        holiday('new-year', 'Confraternização Universal', '2027-01-01', base),
      ]),
    );
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /** Criteria of a calendar with an official and an internal date (art. 18) of the campus. */
  publishInternalDates() {
    const date = (id: string, name: string) => ({
      id,
      name,
      start: civilDate('2027-10-05'),
      end: civilDate('2027-10-05'),
      effect: 'note' as const,
      category: 'evento',
      offers: ['integrado'],
      evidence: '',
    });
    adopt(
      reviewSupport(reviewRecord(), [
        date('cultural-week', 'Semana Cultural Interescolar'),
        { ...date('cultural-rehearsal', 'Ensaio da Semana Cultural'), internal: true },
      ]),
    );
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /**
   * Two offers with the deadlines of partial results registered once per offer, one shared day and
   * one each, and a final deadline repeated in three dates for both.
   */
  publishResultsPerOffer() {
    const state = calendarOffersFixture();
    state.offers = state.offers.filter((offer) => ['integrado', 'graduacao'].includes(offer.id));
    const deadline = (id: string, name: string, day: string, offers: string[], extra = {}) => ({
      id,
      name,
      start: civilDate(day),
      end: civilDate(day),
      effect: 'note' as const,
      category: 'prazo',
      offers,
      evidence: '',
      ...extra,
    });
    const stage = (offer: string, number: number, day: string) =>
      deadline(
        `results-${offer}-${number}`,
        `Prazo de lançamento dos resultados da ${number}ª etapa`,
        day,
        [offer],
        { activity: definedStage('results', offer, 'annual', number) },
      );
    const final = (day: string) =>
      deadline(`final-${day}`, 'Prazo de lançamento do resultado final — ano letivo', day, [
        'integrado',
        'graduacao',
      ]);
    adopt(
      reviewSupport({ ...reviewRecord(), state }, [
        stage('integrado', 1, '2027-05-11'),
        stage('graduacao', 1, '2027-05-11'),
        stage('integrado', 2, '2027-09-03'),
        stage('graduacao', 2, '2027-09-05'),
        final('2027-06-02'),
        final('2027-09-27'),
        final('2027-12-17'),
      ]),
    );
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /**
   * Every stage of the partial results dated, but the 3rd of one offer: a long list where only one
   * offer's line asks for attention.
   */
  publishStagesMissingOne() {
    const state = calendarOffersFixture();
    for (const row of activityPlan(state)) {
      if (row.activity.activityId !== 'results' || row.id === 'results-3:graduacao') continue;
      state.events.push({
        id: `dated-${row.id}`,
        name: row.name,
        activity: row.activity,
        offers: [row.offerId!],
        start: civilDate('2027-06-30'),
        end: civilDate('2027-06-30'),
        effect: 'note',
        category: 'prazo',
      });
    }
    adopt(reviewSupport({ ...reviewRecord(), state }, state.events));
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /** A calendar with covered offers and counted days, so the system has something to suggest. */
  publishCountedCalendar() {
    const state = calendarOffersFixture();
    const counted = reviewSupport(
      { id: 'synthetic-review', name: '2027 — Campus de teste', version: 1, state },
      state.events,
    );
    adopt(counted);
    snapshot.scopeConfirmed = counted.scopeConfirmed;
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /**
   * A calendar with dates of every kind the calendar beside the criteria draws: linked to an
   * activity, only found by name, internal, from the base, of one offer, of several weeks and of
   * another year.
   */
  publishDatedCalendar() {
    const state = calendarOffersFixture();
    const date = (id: string, name: string, start: string, end = start, extra: object = {}) => ({
      id,
      name,
      start: civilDate(start),
      end: civilDate(end),
      effect: 'note' as const,
      category: 'evento',
      offers: state.offers.map((offer) => offer.id),
      ...extra,
    });
    const base = { institutional: true, evidence: 'Resolução 292, art. 2º', category: 'feriado' };
    const dated = reviewSupport(
      { id: 'synthetic-review', name: '2027 — Campus de teste', version: 1, state },
      [
        ...state.events,
        date('enrolment', 'Matrícula de veteranos', '2026-12-14', '2026-12-18', {
          category: 'prazo',
        }),
        date('carnival', 'Carnaval', '2027-02-08', '2027-02-09', base),
        // A deadline registered as the whole stage it closes: drawn by its first and last days.
        date(
          'results',
          'Prazo de lançamento dos resultados — 1ª etapa',
          '2027-02-02',
          '2027-04-16',
          { category: 'prazo' },
        ),
        date('plan', 'Prazo de entrega do Plano de Ensino — 1º semestre', '2027-02-19', undefined, {
          category: 'prazo',
          activity: semesterLink('teaching-plan', 'first'),
        }),
        date('council', 'Conselho de classe — 1ª etapa', '2027-04-17', undefined, {
          effect: 'include',
          category: 'sabado',
        }),
        date('tiradentes', 'Tiradentes', '2027-04-21', undefined, base),
        date('visit', 'Visita técnica', '2027-04-22', undefined, { offers: ['integrado'] }),
        date('vacation', 'Férias escolares', '2027-07-12', '2027-07-23', { category: 'ferias' }),
        date('rehearsal', 'Ensaio da Semana Cultural', '2027-09-10', undefined, {
          internal: true,
        }),
        date('cultural-week', 'Semana Cultural Interescolar', '2027-09-13', '2027-09-17'),
      ],
    );
    adopt(dated);
    snapshot.scopeConfirmed = dated.scopeConfirmed;
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  /** A closed parecer saved before assessments replaced confirmation, with a suggestion in it. */
  publishSavedSuggestion() {
    window.reviewUiTest.publishLegacy2027Review();
    snapshot.rulesetVersion = support.rulesetVersion;
    snapshot.review!.rulesetVersion = support.rulesetVersion;
    snapshot.reopenedCriteria = null;
    snapshot.review!.entries = snapshot.review!.entries.map((entry) => ({
      ...entry,
      reviewed: false,
    }));
    snapshot.status = 'revisado';
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
  resolvePendingSave() {
    if (!finishPendingSave) throw new Error('Nenhuma gravação pendente.');
    finishPendingSave();
    finishPendingSave = undefined;
  },
  publishCourses(courses: string) {
    snapshot.calendar = { ...snapshot.calendar, courses };
    publish();
  },
  publishSaturdays() {
    const state = calendarOffersFixture();
    state.events.push(
      {
        id: 'sat-1',
        name: 'Reposição de aulas (sexta-feira)',
        start: civilDate('2027-03-13'),
        end: civilDate('2027-03-13'),
        effect: 'include',
        category: 'sabado',
        offers: ['integrado', 'graduacao'],
      },
      {
        id: 'sat-2',
        name: 'Conselho de classe',
        start: civilDate('2027-05-15'),
        end: civilDate('2027-05-15'),
        effect: 'include',
        category: 'sabado',
        offers: ['integrado'],
      },
    );
    const updated = reviewSupport({ ...reviewRecord(), state }, state.events);
    adopt(updated);
    snapshot.scopeConfirmed = updated.scopeConfirmed;
    listeners.forEach((listener) => listener.refresh());
    listeners.forEach((listener) => listener.notify());
  },
};
declare global {
  interface Window {
    reviewUiTest: {
      calls: typeof calls;
      publishAssignee: (name: string) => void;
      publishRelease: () => void;
      publishResubmission: () => void;
      publishCalendarChange: () => void;
      publishAssessedReview: () => void;
      publishAnsweredReturn: () => void;
      publishAfterWithdrawals: () => void;
      publishStatus: (status: Support['status']) => void;
      publishContentIssues: (issues: string[]) => void;
      publishReview: (note: string) => void;
      publishLegacy2027Review: () => void;
      publishTightenedReview: () => void;
      publishHolidays: () => void;
      publishInternalDates: () => void;
      publishResultsPerOffer: () => void;
      publishCountedCalendar: () => void;
      publishDatedCalendar: () => void;
      publishStagesMissingOne: () => void;
      publishSavedSuggestion: () => void;
      resolvePendingSave: () => void;
      publishCourses: (courses: string) => void;
      publishSaturdays: () => void;
    };
  }
}
