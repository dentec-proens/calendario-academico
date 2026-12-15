import { olderAuditPage } from './audit-data.ts';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import type { reviews } from '../../web/shared/convex/reviews.ts';
import { initialConclusion } from '../../src/domain/reviews/conclusion.ts';
import { reviewSupport } from '../../src/domain/reviews/technical-support.ts';
import { getFunctionName, type FunctionReference } from 'convex/server';
import type { Bootstrap } from '../../web/shared/convex/types.ts';
import { RECENT_AUTH_ERROR_CODE } from '../../src/shared/auth-errors.ts';

function reviewStatus(value: string) {
  if (
    value === 'PENDENTE' ||
    value === 'ATENDIDO' ||
    value === 'NAO_ATENDIDO' ||
    value === 'NAO_APLICAVEL'
  )
    return value;
  throw new Error('Situação de revisão inválida na fixture.');
}

type SavedReview = NonNullable<Awaited<ReturnType<typeof reviews.get>>['review']>;
const SAVED_REVIEWS_KEY = 'portal-router-test-reviews';
const savedReviews = new Map<string, SavedReview>();

function readSavedReview(id: string): SavedReview | null {
  try {
    const raw = localStorage.getItem(SAVED_REVIEWS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, SavedReview>;
      if (id in parsed) return structuredClone(parsed[id]);
    }
  } catch {
    // Storage may be mocked to throw in tests covering unavailable browser storage.
  }
  const memory = savedReviews.get(id);
  return memory ? structuredClone(memory) : null;
}

function writeSavedReview(id: string, review: SavedReview) {
  savedReviews.set(id, structuredClone(review));
  try {
    const raw = localStorage.getItem(SAVED_REVIEWS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, SavedReview>) : {};
    parsed[id] = review;
    localStorage.setItem(SAVED_REVIEWS_KEY, JSON.stringify(parsed));
  } catch {
    // Storage may be mocked to throw in tests covering unavailable browser storage.
  }
}

export function portalReview(id: string): Awaited<ReturnType<typeof reviews.get>> {
  if (!['calendar-a', 'calendar-b', 'calendar-offpage'].includes(id))
    throw new Error('Calendário não encontrado.');
  const support = reviewSupport(
    {
      id,
      name: id === 'calendar-a' ? 'Calendário de teste' : `Calendário ${id}`,
      version: 1,
      state: {
        year: 2027,
        campus: 'Campus de teste',
        schemaVersion: 7,
        offers: [
          { id: 'integrado', kind: 'integrado', delivery: 'a-conferir', organization: 'anual' },
        ],
        weekdays: [],
        weekConfirmed: false,
        periods: [],
        events: [],
      },
    },
    [],
  );
  return {
    ...support,
    // Held by the person of the fixture (`user` in portal-navigation.ts): only the holder edits.
    assignee: { id: 'user-a' as Id<'users'>, name: 'Pessoa de teste', at: '2026-10-23T15:00:00Z' },
    baseIdentity: 'base-v3:synthetic',
    baseChanges: [],
    contentIssues: [],
    criteria: support.criteria.map((criterion) => ({
      ...criterion,
      initial: { ...criterion.initial, status: reviewStatus(criterion.initial.status) },
    })),
    calendar: {
      ...support.calendar,
      id: id as Id<'calendars'>,
      campus: 'Campus de teste',
      courses: 'Curso de teste',
      offerKinds: ['integrado'],
      offers: [
        { id: 'integrado', kind: 'integrado', delivery: 'a-conferir', organization: 'anual' },
      ],
      regime: 'anual',
    },
    teachingDays: support.teachingDays,
    catalogueRevision: 1,
    officialApproval: false,
    status: 'enviado' as const,
    statusRevision: 1,
    submission: null,
    initialConclusion: initialConclusion(support),
    review: readSavedReview(id),
    reopenedCriteria: null,
    stale: false,
  };
}

let resolvePendingMutation: (() => void) | undefined;
async function finishMutation<T>(operation: string, result: T): Promise<T> {
  if (window.portalRouterTest.deferNextMutation) {
    window.portalRouterTest.deferNextMutation = false;
    window.portalRouterTest.pendingMutation = operation;
    await new Promise<void>((resolve) => {
      resolvePendingMutation = resolve;
    });
  }
  window.portalRouterTest.completedMutation = operation;
  return result;
}
window.portalRouterTest = {
  catalogue: { revision: 1, events: [] },
  members: [],
  mutations: [],
  requireRecentAuth: false,
  reauthPassword: 'admin-synthetic-password',
  publishCatalogue() {
    throw new Error('Fixture de catálogo ainda não iniciada.');
  },
  publishMember() {
    throw new Error('Fixture de contas ainda não iniciada.');
  },
  publishCampusSei() {
    throw new Error('Fixture de campi ainda não iniciada.');
  },
  publishCampusManualFlow() {
    throw new Error('Fixture de campi ainda não iniciada.');
  },
  publishReview() {},
  deferNextReview: false,
  deferNextMutation: false,
  pendingMutation: null,
  completedMutation: null,
  pendingReviewId: null,
  restoreCalendar: () => {
    throw new Error('Fixture de calendários ainda não iniciada.');
  },
  removeCalendar: () => {
    throw new Error('Fixture de calendários ainda não iniciada.');
  },
  resolvePendingMutation() {
    if (!resolvePendingMutation) throw new Error('Nenhuma mutação sintética pendente.');
    resolvePendingMutation();
    resolvePendingMutation = undefined;
    this.pendingMutation = null;
  },
  resolvePendingCollections() {
    throw new Error('Fixture de coleções ainda não iniciada.');
  },
  resolvePendingReview() {
    throw new Error('Nenhuma revisão sintética pendente.');
  },
};

export const functions = api;
export const convex = {
  url: 'http://127.0.0.1',
  query: (reference: FunctionReference<'query'>, args: Record<string, unknown>) => {
    if (getFunctionName(reference) === 'catalogue:catalogueImpact')
      return Promise.resolve(
        window.portalRouterTest.catalogueImpact ?? {
          reached: 0,
          withNewIssues: 0,
          underReview: { reached: 0, withNewIssues: 0 },
          partial: false,
        },
      );
    if (getFunctionName(reference) === 'workspace:logs')
      return olderAuditPage((args.paginationOpts as { cursor?: string }).cursor);
    if (getFunctionName(reference) === 'reviews:review')
      return Promise.resolve(portalReview(String(args.id)));
    return Promise.reject(
      new Error(`Consulta sintética não implementada: ${getFunctionName(reference)}`),
    );
  },
  mutation: (reference: FunctionReference<'mutation'>, args: Record<string, unknown>) => {
    const name = getFunctionName(reference);
    window.portalRouterTest.mutations.push({ name, args: structuredClone(args) });
    switch (name) {
      case 'calendars:createCalendar': {
        const body = args.body as { year: number; campusId: string; label: string };
        return finishMutation('createCalendar', {
          id: 'calendar-new',
          campusId: body.campusId,
          year: body.year,
          label: body.label.trim(),
          state: {
            schemaVersion: 7,
            year: body.year,
            campus: 'Campus de teste',
            offers: [],
            weekdays: [],
            weekConfirmed: false,
            periods: [],
            events: [],
          },
          institutionalEvents: [],
          institutionalSnapshot: [],
        });
      }
      case 'calendars:deleteCalendar':
        window.portalRouterTest.removeCalendar(String(args.id));
        return finishMutation('deleteCalendar', { ok: true });
      case 'calendars:restoreCalendar':
        window.portalRouterTest.restoreCalendar(String(args.id));
        return finishMutation('restoreCalendar', { ok: true });
      case 'catalogue:saveCatalogue': {
        const body = args.body as Bootstrap['catalogue']['events'][number] & { revision: number };
        const catalogue = window.portalRouterTest.catalogue;
        if (body.revision !== catalogue.revision)
          return Promise.reject(new Error('Base atualizada por outra sessão. Recarregue.'));
        const { revision: _revision, ...event } = body;
        window.portalRouterTest.publishCatalogue({
          revision: catalogue.revision + 1,
          events: catalogue.events.map((item) => (item.id === event.id ? event : item)),
        });
        return finishMutation('saveCatalogue', { ok: true });
      }
      case 'access/security:unlockPassword':
        if (window.portalRouterTest.requireRecentAuth)
          return Promise.reject({
            data: {
              status: 403,
              error:
                'Esta operação exige autenticação recente. Confirme sua senha ou entre novamente antes de continuar.',
              code: RECENT_AUTH_ERROR_CODE,
            },
          });
        return finishMutation('unlockPassword', { ok: true });
      case 'access/passwordRecovery:passwordRecovery': {
        if (window.portalRouterTest.requireRecentAuth)
          return Promise.reject({
            data: {
              status: 403,
              error:
                'Esta operação exige autenticação recente. Confirme sua senha ou entre novamente antes de continuar.',
              code: RECENT_AUTH_ERROR_CODE,
            },
          });
        const member = window.portalRouterTest.members.find((item) => item.id === args.id);
        if (!member) return Promise.reject(new Error('Membro não encontrado.'));
        return finishMutation('passwordRecovery', {
          url: `http://127.0.0.1:4183/recuperar-senha#token=${'a'.repeat(64)}`,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000,
          email: member.email,
        });
      }
      case 'access/members:updateMemberRole': {
        if (window.portalRouterTest.requireRecentAuth)
          return Promise.reject({
            data: {
              status: 403,
              error:
                'Esta operação exige autenticação recente. Confirme sua senha ou entre novamente antes de continuar.',
              code: RECENT_AUTH_ERROR_CODE,
            },
          });
        const member = window.portalRouterTest.members.find((item) => item.id === args.id);
        const expected = args.expected as { role: string; campusId: string | null } | undefined;
        if (
          !member ||
          !expected ||
          member.role !== expected.role ||
          member.campusId !== expected.campusId
        )
          return Promise.reject(new Error('O perfil mudou em outra sessão. Atualize a lista.'));
        window.portalRouterTest.publishMember({
          ...member,
          role: args.role as Bootstrap['user']['role'],
          campusId: args.role === 'CAMPUS' ? (args.campusId as Id<'campuses'>) : null,
        });
        return finishMutation('updateMemberRole', { ok: true });
      }
      case 'campuses:setCampusSei': {
        const seiProcess = typeof args.seiProcess === 'string' ? args.seiProcess.trim() : '';
        window.portalRouterTest.publishCampusSei(String(args.campusId), seiProcess || undefined);
        return finishMutation('setCampusSei', seiProcess ? { seiProcess } : {});
      }
      case 'reviews:saveReview': {
        const id = String(args.id);
        const body = args.body as Parameters<typeof reviews.save>[1];
        const nextRevision = body.revision + 1;
        return finishMutation('saveReview', { revision: nextRevision }).then((result) => {
          writeSavedReview(id, {
            calendarId: id as Id<'calendars'>,
            ...(body.submissionId ? { submissionId: body.submissionId } : {}),
            calendarVersion: body.calendarVersion,
            catalogueRevision: body.catalogueRevision,
            baseIdentity: body.baseIdentity,
            rulesetVersion: body.rulesetVersion,
            revision: nextRevision,
            entries: structuredClone(body.entries),
            conclusion: body.conclusion,
            applicableNorm: '',
            source: 'SEI 4422750',
            officialApproval: false,
            reviewer: { id: 'user-a' as Id<'users'>, name: 'Pessoa de teste' },
            updatedAt: '2026-10-23T15:00:00Z',
          });
          window.portalRouterTest.publishReview();
          return result;
        });
      }
      case 'campuses:setManualFlow': {
        const result = args.manual
          ? {
              ...(typeof args.note === 'string' && args.note.trim()
                ? { note: args.note.trim() }
                : {}),
              updatedAt: '2026-10-23T15:00:00Z',
              updatedByName: 'Pessoa de teste',
            }
          : null;
        window.portalRouterTest.publishCampusManualFlow(String(args.campusId), result);
        return finishMutation('setManualFlow', result);
      }
      default:
        return Promise.reject(
          new Error(`Mutação sintética não implementada: ${getFunctionName(reference)}`),
        );
    }
  },
  action: (reference: FunctionReference<'action'>, args: Record<string, unknown>) => {
    const name = getFunctionName(reference);
    if (name === 'access/security:reauthenticate') {
      if (args.password !== window.portalRouterTest.reauthPassword) {
        return Promise.reject({ data: { status: 401, error: 'Senha incorreta.' } });
      }
      window.portalRouterTest.requireRecentAuth = false;
      return Promise.resolve({ authenticatedAt: Date.now() });
    }
    return Promise.reject(new Error(`Action sintética não implementada: ${name}`));
  },
};

declare global {
  interface Window {
    portalRouterTest: {
      catalogue: Bootstrap['catalogue'];
      catalogueImpact?: {
        reached: number;
        withNewIssues: number;
        underReview: { reached: number; withNewIssues: number };
        partial: boolean;
      };
      members: Bootstrap['users'];
      mutations: { name: string; args: Record<string, unknown> }[];
      requireRecentAuth: boolean;
      reauthPassword: string;
      publishCatalogue(catalogue: Bootstrap['catalogue']): void;
      publishMember(member: Bootstrap['users'][number]): void;
      publishCampusSei(campusId: string, seiProcess: string | undefined): void;
      publishCampusManualFlow(
        campusId: string,
        flow: {
          note?: string;
          updatedAt: string;
          updatedByName: string;
        } | null,
      ): void;
      publishReview(): void;
      deferNextReview: boolean;
      deferNextMutation: boolean;
      pendingMutation: string | null;
      completedMutation: string | null;
      removeCalendar(id: string): void;
      restoreCalendar(id: string): void;
      pendingReviewId: string | null;
      resolvePendingCollections(): void;
      resolvePendingReview(): void;
      resolvePendingMutation(): void;
    };
  }
}
