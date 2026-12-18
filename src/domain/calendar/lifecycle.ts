/** Calendar lifecycle, from draft to publication. Pure: no database, clock or identity. */
import { DomainError } from '../errors.ts';

export const calendarStatuses = [
  'rascunho',
  'enviado',
  'em_revisao',
  'devolvido',
  'revisado',
  'vigente',
  'arquivado',
] as const;
export type CalendarStatus = (typeof calendarStatuses)[number];

export const lifecycleActions = [
  'submit',
  'withdraw',
  'startReview',
  'return',
  'conclude',
  'reopen',
  'publish',
  'unpublish',
  'archive',
  'reinstate',
] as const;
export type LifecycleAction = (typeof lifecycleActions)[number];
export type LifecycleRole = 'ADMIN' | 'CAMPUS' | 'PARECERISTA';

/** Who acts: the campus edits its calendar, the reviewer analyses it, the administration publishes. */
export type LifecycleActor = 'campus' | 'reviewer' | 'admin';
const transitions: Record<
  LifecycleAction,
  { from: readonly CalendarStatus[]; to: CalendarStatus | 'origin'; actor: LifecycleActor }
> = {
  submit: { from: ['rascunho', 'devolvido'], to: 'enviado', actor: 'campus' },
  withdraw: { from: ['enviado'], to: 'origin', actor: 'campus' },
  startReview: { from: ['enviado'], to: 'em_revisao', actor: 'reviewer' },
  return: { from: ['enviado', 'em_revisao', 'revisado'], to: 'devolvido', actor: 'reviewer' },
  conclude: { from: ['em_revisao'], to: 'revisado', actor: 'reviewer' },
  reopen: { from: ['revisado'], to: 'em_revisao', actor: 'reviewer' },
  publish: { from: ['revisado'], to: 'vigente', actor: 'admin' },
  unpublish: { from: ['vigente'], to: 'revisado', actor: 'admin' },
  archive: { from: ['vigente'], to: 'arquivado', actor: 'admin' },
  reinstate: { from: ['arquivado'], to: 'vigente', actor: 'admin' },
};

/** The administration may perform every action in the table, never a jump outside it. */
function allowed(actor: LifecycleActor, role: LifecycleRole) {
  if (role === 'ADMIN') return true;
  return actor === 'campus' ? role === 'CAMPUS' : actor === 'reviewer' && role === 'PARECERISTA';
}

/**
 * Messages interpolate these labels with `.toLowerCase()` ("um calendário enviado para análise"),
 * so a label must read well in lower case: no acronyms or proper nouns.
 */
export const statusLabels: Record<CalendarStatus, string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado para análise',
  em_revisao: 'Em revisão',
  devolvido: 'Devolvido ao campus',
  revisado: 'Revisado',
  vigente: 'Vigente',
  arquivado: 'Arquivado',
};

/** Lower-case plural of each label, next to it so counts follow any change of wording. */
const pluralStatusLabels: Record<CalendarStatus, string> = {
  rascunho: 'rascunhos',
  enviado: 'enviados para análise',
  em_revisao: 'em revisão',
  devolvido: 'devolvidos ao campus',
  revisado: 'revisados',
  vigente: 'vigentes',
  arquivado: 'arquivados',
};

/** A count of calendars in one status, such as "2 devolvidos ao campus". */
export function statusCountLabel(status: CalendarStatus, count: number) {
  return `${count} ${count === 1 ? statusLabels[status].toLowerCase() : pluralStatusLabels[status]}`;
}

export const actionLabels: Record<LifecycleAction, string> = {
  submit: 'Enviar para análise',
  withdraw: 'Recolher envio',
  startReview: 'Iniciar revisão',
  return: 'Devolver ao campus',
  conclude: 'Encaminhar para publicação',
  reopen: 'Reabrir revisão',
  publish: 'Publicar',
  unpublish: 'Despublicar',
  archive: 'Arquivar',
  reinstate: 'Restabelecer',
};

/** Statuses whose content the campus still edits. */
export const editableStatuses: readonly CalendarStatus[] = ['rascunho', 'devolvido'];
/** Statuses with an open submission for the reviewer. */
export const underReviewStatuses: readonly CalendarStatus[] = ['enviado', 'em_revisao', 'revisado'];
/** Published statuses read only the institutional base frozen with the content. */
export const publishedStatuses: readonly CalendarStatus[] = ['vigente', 'arquivado'];

export const isEditable = (status: CalendarStatus) => editableStatuses.includes(status);
export const isPublished = (status: CalendarStatus) => publishedStatuses.includes(status);
export const isUnderReview = (status: CalendarStatus) => underReviewStatuses.includes(status);
/** Logical deletion is limited to drafts and returned calendars, even for the administration. */
export const isDeletable = (status: CalendarStatus) => isEditable(status);
/** Only a published calendar carries the official approval of its SEI process. */
export const officialApproval = (status: CalendarStatus) => status === 'vigente';

/**
 * Applies the transition table. `origin` is where an open submission came from, needed only to
 * withdraw it. Throws 409 for a transition outside the table and 400 for a role without access.
 */
export function transition(
  status: CalendarStatus,
  action: LifecycleAction,
  role: LifecycleRole,
  origin?: 'rascunho' | 'devolvido',
): CalendarStatus {
  const rule = transitions[action];
  if (!rule.from.includes(status))
    throw new DomainError(
      `${actionLabels[action]} não se aplica a um calendário ${statusLabels[status].toLowerCase()}.`,
      409,
    );
  if (!allowed(rule.actor, role))
    throw new DomainError(`${actionLabels[action]}: ação não permitida para este perfil.`);
  if (rule.to !== 'origin') return rule.to;
  if (!origin) throw new DomainError('O envio não registra o estado de origem.', 409);
  return origin;
}

/** The parecer is saved, and its holder changes, only while the calendar awaits a decision. */
export function reviewEditable(status: CalendarStatus) {
  return status === 'enviado' || status === 'em_revisao';
}

export function actionActor(action: LifecycleAction): LifecycleActor {
  return transitions[action].actor;
}

/** Whether `role` may run `action` from `status`, for the interface to offer it. */
export function canTransition(
  status: CalendarStatus,
  action: LifecycleAction,
  role: LifecycleRole,
) {
  const rule = transitions[action];
  return rule.from.includes(status) && allowed(rule.actor, role);
}

/** A new version copies a published calendar into a new draft for the campus. */
export function canCreateVersion(status: CalendarStatus, role: LifecycleRole) {
  return status === 'vigente' && role !== 'PARECERISTA';
}

/** The print mark depends only on the status, never on readiness. */
export function printMark(
  status: CalendarStatus,
  publication: { seiProcess?: string; supersededByName?: string } = {},
) {
  switch (status) {
    case 'rascunho':
      return 'Rascunho — sem validade';
    case 'enviado':
    case 'em_revisao':
      return 'Em análise na PROENS — sem validade';
    case 'devolvido':
      return 'Em ajuste — sem validade';
    case 'revisado':
      return 'Revisado — aguardando publicação';
    case 'vigente':
      return `Processo SEI nº ${publication.seiProcess ?? '—'}`;
    case 'arquivado':
      return publication.supersededByName
        ? `Substituído por ${publication.supersededByName}`
        : 'Arquivado';
  }
}

/** Prefix of the suggested PDF file name. */
export function fileNamePrefix(status: CalendarStatus) {
  return status === 'vigente'
    ? ''
    : status === 'arquivado'
      ? 'arquivado-'
      : `${status.replace('_', '-')}-`;
}

/**
 * Suggested PDF file name: status, year, campus and version, so files saved from several campuses
 * stay apart. The campus is folded to plain ASCII words joined by hyphens.
 */
export function printFileName(calendar: {
  status: CalendarStatus;
  year: number;
  campusName: string;
  version: number;
  complete?: boolean;
}) {
  const campus = calendar.campusName
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return [
    `${fileNamePrefix(calendar.status)}calendario-${calendar.year}`,
    campus,
    `v${calendar.version}`,
    calendar.complete ? 'completo' : '',
  ]
    .filter(Boolean)
    .join('-');
}

export const seiPattern = /^\d{5}\.\d{6}\/\d{4}-\d{2}$/;
export function validSei(value: string) {
  const sei = value.trim();
  if (!seiPattern.test(sei))
    throw new DomainError('Informe o processo SEI no formato 00000.000000/0000-00.');
  return sei;
}

/**
 * Why this person may not change the SEI process now, or `null` when they may. The process stays
 * outside what a submission fixes or the review judges, so it changes in any status before the
 * publication: the campus from creation, the reviewers while the calendar is under review. A
 * published calendar carries the official approval of its process, which only the administration
 * corrects.
 */
export function seiRefusal(status: CalendarStatus, role: LifecycleRole): string | null {
  if (role === 'ADMIN') return null;
  if (isPublished(status))
    return 'Depois da publicação, só a administração corrige o processo SEI.';
  return null;
}

/**
 * The SEI process to store, `undefined` to leave it empty. It is optional until the publication,
 * which requires it, so a published calendar never loses it.
 */
export function nextSei(status: CalendarStatus, value: string) {
  if (value.trim()) return validSei(value);
  if (isPublished(status))
    throw new DomainError(
      'Um calendário publicado mantém o processo SEI; informe o número correto.',
    );
  return undefined;
}

export const maximumNoteLength = 4000;
