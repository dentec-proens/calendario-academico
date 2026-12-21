import { civilDate } from '../../civil-date.ts';
import { modalityIds, termLabels } from '../../calendar/config.ts';
import type {
  AssessmentSettings,
  ActivityPlanItem,
  AcademicTerm,
  CalendarOffer,
} from '../../calendar/model.ts';
import {
  calendarOffers,
  offerFor,
  scopeStatus,
  stageCycle as offerStageCycle,
} from '../../calendar/offers.ts';
import {
  declareRules,
  expandRules,
  type ActivityRule,
  type Slot,
} from '../../calendar/activities/rules.ts';
import { termsFor } from '../../calendar/organization/periods.ts';
import type { Applicability } from '../contract.ts';

const excludedModalities = ['posgraduacao'] as const;
export const excluded = (modality: string) => excludedModalities.some((item) => item === modality);
const supported = (state: AssessmentSettings) =>
  calendarOffers(state).filter((offer) => !excluded(offer.kind));
const supportedKinds = (state: AssessmentSettings) => [
  ...new Set(supported(state).map((offer) => offer.kind)),
];
const termNumber = (term: AcademicTerm) => (term === 'annual' ? 0 : term === 'first' ? 1 : 2);
const stageCycle = ({ offer }: Slot) => offerStageCycle(offer!);
const stageNumber = (slot: Slot, title = 'etapa') =>
  `${slot.number}ª ${title}${slot.term && slot.term !== 'annual' ? ` do ${termLabels[slot.term]}` : ''}`;
const perTerm = (title: string) => ({
  title,
  name: (s: Slot) => `${title} — ${termLabels[s.term!]}`,
});
const perSemester = (title: string) => ({
  title,
  name: (s: Slot) => `${title} — ${s.n}º semestre`,
});
const familyMeetingOffers: readonly string[] = ['integrado'];
const councilOnlyOnIntegrated = Object.fromEntries(
  modalityIds
    .filter((m) => m !== 'integrado')
    .map((m) => [m, 'Exigido por etapa apenas no técnico integrado; cadastro permitido.']),
);
const meetingInCouncil = Object.fromEntries(
  modalityIds.map((m) => [
    m,
    'É a mesma atividade do conselho de classe, coletivo pedagógico ou reunião pedagógica da etapa; registre a data lá.',
  ]),
);
/** Art. 11, V: veteran enrolment is asked of subsequent and undergraduate offers only. */
const notOnIntegrated = {
  integrado: 'Não exigido por este inciso para o integrado; cadastro permitido.',
};
/** Art. 11, VII: course withdrawal and component cancellation exist only in these courses. */
const withdrawalKinds = ['subsequente', 'graduacao'] as const;
/**
 * Art. 11, parágrafo único: the weeks of XXIV to XXVI are "facultativa nos calendários dos cursos de
 * graduação, sendo recomendável o envolvimento de toda a comunidade acadêmica". A new record of them
 * therefore starts marked for undergraduate offers too, which the campus may unmark.
 */
const campusWeek = {
  optionalFor: {
    graduacao:
      'Facultativa na graduação; a norma recomenda o envolvimento de toda a comunidade acadêmica.',
  },
  recommendedFor: ['graduacao'],
};
/** v13: a retired row asks nothing of any offer; it stays only for the links already stored. */
const retiredRow = Object.fromEntries(
  modalityIds.map((m) => [m, 'Atividade retirada; a data permanece só nos registros antigos.']),
);
const perCycle =
  'Frequência por ciclo de organização da oferta; o inciso não fixa dois semestres para cursos anuais.';

/**
 * Resolução 292 is scoped to technical and undergraduate offers. Every row requires all covered
 * offers unless it declares `modalities` or `optionalFor`, or, as a cycle row, reaches only the
 * `offerKinds` it names; pending interpretation remains human.
 */
export const rules: ActivityRule[] = [
  ...declareRules(
    {
      repeat: 'stage',
      each: {
        modalities: (s) => [s.offer!.kind],
        reason: (s) =>
          excluded(s.offer!.kind) ? 'Pós-graduação depende de norma própria.' : undefined,
      },
    },
    [
      {
        id: 'stage',
        title: 'Etapa de avaliação — início e término',
        name: (s) =>
          `${stageNumber(s, 'etapa de avaliação')} — início e término — ${stageCycle(s)}`,
        basis: 'Art. 11, I',
        group: 'assessment',
        criterion: 'I',
        category: 'limite',
        variant: 'stage',
      },
      {
        id: 'results',
        title: 'Prazo de lançamento dos resultados (rendimento e frequência) de cada etapa',
        name: (s) =>
          `Prazo de lançamento dos resultados (rendimento e frequência) da ${stageNumber(s)} — ${stageCycle(s)}`,
        basis: 'Art. 11, IX',
        group: 'assessment',
        criterion: 'IX',
      },
      // Art. 11, XIII, names councils, pedagogical collectives and pedagogical meetings; campuses
      // and courses use either term for the same meeting, so v11 asks for one activity. Its text does
      // not say "each stage": one per stage is asked of the integrated offer only (v11).
      {
        id: 'council',
        title: 'Conselho de classe, coletivo pedagógico ou reunião pedagógica de cada etapa',
        name: (s) =>
          `Conselho de classe, coletivo pedagógico ou reunião pedagógica da ${stageNumber(s)} — ${stageCycle(s)}`,
        basis: 'Art. 11, XIII',
        decision: 'por etapa apenas no técnico integrado (consup-292-2027-v11)',
        optionalFor: councilOnlyOnIntegrated,
        group: 'assessment',
        criterion: 'XIII',
        category: 'conselho',
      },
      // Released before v11, the meeting stays declared: dates of submissions keep linking to it.
      // It asks for nothing; the migration moved the dates of calendars in editing to the council.
      {
        id: 'pedagogical-meeting',
        title: 'Reunião pedagógica após os resultados parciais de cada etapa',
        name: (s) =>
          `Reunião pedagógica após os resultados parciais da ${stageNumber(s)} — ${stageCycle(s)}`,
        basis: 'Art. 11, XIII',
        decision: 'mesma atividade do conselho de classe da etapa (consup-292-2027-v11)',
        mergedInto: 'council',
        optionalFor: meetingInCouncil,
        group: 'assessment',
        criterion: 'XIII',
        category: 'institucional',
      },
    ],
  ),
  ...declareRules(
    {
      repeat: 'cycle',
      cycles: (state) =>
        (['annual', 'first', 'second'] as const)
          .map((term) => ({
            n: termNumber(term),
            term,
            offers: supported(state)
              .filter((offer) => termsFor(state, offer.id).includes(term))
              .map((offer) => offer.id),
          }))
          .filter((cycle) => cycle.offers.length),
      each: {
        modalities: (s) => [
          ...new Set(
            s.offers?.flatMap((id) => {
              const offer = offerFor(s.state, id);
              return offer ? [offer.kind] : [];
            }),
          ),
        ],
        term: (s) => s.term,
      },
    },
    [
      {
        id: 'final',
        ...perTerm('Prazo de lançamento do resultado final (rendimento e frequência)'),
        basis: 'Art. 11, X',
        group: 'assessment',
        criterion: 'X',
      },
      {
        id: 'diary',
        ...perTerm('Prazo de fechamento e entrega dos diários de classe'),
        basis: 'Art. 11, XI',
        decision: 'fechamento não antecede o prazo dos resultados finais (consup-292-2027-v21)',
        endsNotBefore: 'final',
        group: 'assessment',
        criterion: 'XI',
      },
      {
        id: 'final-appeal',
        ...perTerm('Prazo para estudantes solicitarem revisão de resultados finais'),
        basis: 'Art. 11, XIV',
        group: 'assessment',
        criterion: 'XIV',
      },
      {
        id: 'registration',
        ...perTerm('Período destinado à matrícula de ingressantes'),
        basis: 'Regra local de ingresso',
        reason: 'Defina ingresso e eventual exigência com fonte por oferta e período.',
        intake: true,
        group: 'admission',
      },
      {
        id: 'enrolment',
        ...perTerm('Rematrícula dos estudantes'),
        basis: 'Art. 11, V',
        reason: perCycle,
        optionalFor: notOnIntegrated,
        group: 'admission',
        criterion: 'V',
      },
      {
        id: 'adjustment',
        ...perTerm('Ajuste de matrículas dos veteranos'),
        basis: 'Art. 11, V',
        reason: perCycle,
        optionalFor: notOnIntegrated,
        group: 'admission',
        criterion: 'V',
      },
      {
        id: 'recognition',
        ...perTerm(
          'Aproveitamento de estudos, certificação de conhecimentos e equivalência de estágio',
        ),
        basis: 'Art. 11, VI',
        group: 'admission',
        criterion: 'VI',
      },
      // Art. 11, VII, names two deadlines; v7 declares each as its own activity. A date linked
      // to `withdrawal` before v7 keeps meaning the course withdrawal deadline. The inciso addresses
      // only subsequent and undergraduate courses: since v19 neither reaches an integrated offer.
      {
        id: 'withdrawal',
        ...perTerm('Prazo de trancamento de curso'),
        basis: 'Art. 11, VII',
        reason: perCycle,
        offerKinds: withdrawalKinds,
        group: 'admission',
        criterion: 'VII',
      },
      {
        id: 'component-cancellation',
        ...perTerm('Prazo de cancelamento de matrícula em componente'),
        basis: 'Art. 11, VII',
        reason: perCycle,
        offerKinds: withdrawalKinds,
        group: 'admission',
        criterion: 'VII',
      },
    ],
  ),
  ...declareRules(
    {
      repeat: 'semester',
      each: { basis: 'Art. 11, XII', term: (s) => s.term, criterion: 'XII' },
    },
    [
      // Cursos anuais entregam o Plano de Ensino uma vez no ano: o prazo do 2º semestre só é
      // exigido das ofertas semestrais (v24). PIT e RIT seguem semestrais para todas.
      {
        id: 'teaching-plan',
        ...perSemester('Prazo de entrega do Plano de Ensino'),
        decision:
          'nas ofertas anuais, uma vez no ano, no 1º semestre; o do 2º semestre é opcional (consup-292-2027-v24)',
        optionalForOrganization: (s) =>
          s.term === 'second'
            ? {
                anual:
                  'Cursos anuais entregam o Plano de Ensino uma vez no ano; cadastro permitido.',
              }
            : undefined,
        group: 'teaching',
      },
      { id: 'pit', ...perSemester('Prazo de entrega do PIT'), group: 'teaching' },
      // O inciso XII não fixa o ano civil de entrega: como exceção para campi que precisam
      // concluir o RIT do 2º semestre no ano seguinte, o segundo slot admite `ano + 1` (v23).
      {
        id: 'rit',
        ...perSemester('Prazo de entrega do RIT'),
        outsideYear: (s) => (s.term === 'second' ? 'following' : undefined),
        group: 'teaching',
      },
    ],
  ),
  ...declareRules({ repeat: 'once' }, [
    {
      id: 'extraordinary-council',
      name: 'Conselho de classe/coletivo pedagógico extraordinário para revisão dos resultados finais',
      basis: 'Art. 11, XV',
      group: 'assessment',
      criterion: 'XV',
      category: 'conselho',
    },
    {
      id: 'family-meeting',
      name: 'Reunião com familiares, responsáveis e comunidade',
      basis: 'Art. 11, XVI',
      decision: 'exigida apenas no técnico integrado (consup-292-2027-v2)',
      modalities: ({ state }) =>
        supported(state)
          .filter((offer) => familyMeetingOffers.includes(offer.kind))
          .map((offer) => offer.kind),
      optionalFor: Object.fromEntries(
        modalityIds
          .filter((m) => !familyMeetingOffers.includes(m))
          .map((m) => [m, 'Exigida apenas para o integrado; cadastro permitido.']),
      ),
      group: 'campus',
      criterion: 'XVI',
      category: 'institucional',
    },
    {
      id: 'campus-events',
      name: 'Eventos de ensino, pesquisa, extensão e inovação do campus',
      basis: 'Art. 11, XVII',
      group: 'campus',
      criterion: 'XVII',
      category: 'evento',
    },
    {
      id: 'alumni-meeting',
      name: 'Encontro dos egressos',
      basis: 'Art. 11, XVIII',
      group: 'campus',
      criterion: 'XVIII',
      category: 'evento',
    },
    {
      id: 'internship-event',
      name: 'Evento sobre a temática de estágios',
      basis: 'Art. 11, XIX',
      group: 'campus',
      criterion: 'XIX',
      category: 'evento',
    },
    {
      id: 'school-vacation',
      name: 'Férias escolares',
      basis: 'Art. 11, III',
      group: 'other',
      criterion: 'III',
      category: 'ferias',
      variant: 'vacation',
    },
    {
      id: 'teacher-vacation',
      name: 'Férias docentes',
      basis: 'Art. 11, IV',
      exactDays: 45,
      group: 'other',
      criterion: 'IV',
      category: 'ferias',
      variant: 'vacation',
    },
    // Art. 11, VIII, asks for the date in every offer (v17). It is a date like any other, once per
    // calendar, and may be dated in the year before as a reference; whether it comes before the
    // start of the academic period is left to the reviewer (v16).
    {
      id: 'admission-notice',
      name: 'Publicação dos editais de transferência interna e externa, reingresso e portadores de diploma',
      basis: 'Art. 11, VIII',
      decision: 'obrigatória em todas as ofertas (consup-292-2027-v17)',
      outsideYear: 'prior',
      group: 'admission',
      criterion: 'VIII',
    },
    // Released before v13, the notice stays declared: dates of submissions keep linking to it. The
    // Processo Seletivo is published by the Reitoria (Art. 10); its deadline is a base date (Art.
    // 2º), so the campus registers nothing. Calendars in editing had these dates removed.
    {
      id: 'regular-admission-notice',
      name: 'Publicação dos editais do Processo Seletivo 2028',
      basis: 'Art. 10',
      decision: 'data da base institucional, sem registro do campus (consup-292-2027-v13)',
      retired: 'consup-292-2027-v13',
      optionalFor: retiredRow,
      group: 'admission',
    },
    {
      id: 'robotics',
      name: 'Fase local da Olimpíada Brasileira de Robótica',
      basis: 'Art. 11, XX',
      deadline: civilDate('2027-08-31'),
      group: 'campus',
      criterion: 'XX',
      category: 'evento',
    },
    {
      id: 'course-showcase',
      name: 'Mostra de Cursos do campus',
      basis: 'Art. 11, XXI',
      deadline: civilDate('2027-09-30'),
      group: 'campus',
      criterion: 'XXI',
      category: 'evento',
    },
    {
      id: 'pedagogical-training',
      name: 'Formação pedagógica',
      basis: 'Art. 11, XXII',
      minHours: 40,
      group: 'teaching',
      criterion: 'XXII',
      category: 'formacao',
    },
    {
      id: 'collective-planning',
      name: 'Planejamento/replanejamento coletivo',
      basis: 'Art. 11, XXIII',
      minHours: 20,
      group: 'teaching',
      criterion: 'XXIII',
      category: 'formacao',
    },
    {
      id: 'women-week',
      name: 'Semana de Valorização de Mulheres que Fizeram História',
      basis: 'Art. 11, XXIV',
      month: 3,
      reviewInstruction:
        'Confira a segunda semana de março; o critério operacional de semana depende de definição institucional.',
      ...campusWeek,
      group: 'campus',
      criterion: 'XXIV',
      category: 'comemorativo',
    },
    {
      id: 'ethics-week',
      name: 'Semana da Ética e da Cidadania',
      basis: 'Art. 11, XXV',
      month: 5,
      reviewInstruction:
        'Confira a primeira semana de maio; o critério operacional de semana depende de definição institucional.',
      ...campusWeek,
      group: 'campus',
      criterion: 'XXV',
      category: 'comemorativo',
    },
    {
      id: 'cultural-week',
      name: 'Semana Cultural Interescolar',
      basis: 'Art. 11, XXVI',
      month: 10,
      ...campusWeek,
      group: 'campus',
      criterion: 'XXVI',
      category: 'evento',
    },
  ]),
];
/**
 * Rows of the 2027 policy, only from its own declarations. A declared link the configuration does
 * not generate (as a stage beyond the count of its offer) has no row here: it is never rebound and
 * stays under “Vínculo a conferir” until corrected.
 */
export function requirements(state: AssessmentSettings): ActivityPlanItem[] {
  return expandRules(rules, state).map(({ row }) => ({
    modalities: supportedKinds(state),
    ...row,
  }));
}
/**
 * Precedence of the 2027 policy, first match wins:
 * 1. an excluded offer or one under its own regulation is `unconfigured`;
 * 2. an offer outside `modalities` (always present: `requirements` injects the supported kinds),
 *    `offerId` or `offerIds` is `optional`;
 * 3. an entry in `optionalFor` for the offer's kind, or in `optionalForOrganization` for its
 *    organization, even `''`, is `optional`;
 * 4. an `intake` row reads the offer's requirement for `term ?? 'annual'`: `required` when the campus
 *    declared it, `optional` otherwise, and the row's own fields are not read;
 * 5. otherwise `applicability`, and without it `required: false` is `optional`, else `required`.
 */
export function applicability(
  _state: AssessmentSettings,
  requirement: ActivityPlanItem,
  offer: CalendarOffer,
): Applicability {
  const kind = offer.kind;
  if (excluded(kind) || scopeStatus(offer) === 'own-regulation') return 'unconfigured';
  if (requirement.modalities && !requirement.modalities.includes(kind)) return 'optional';
  if (requirement.offerId && requirement.offerId !== offer.id) return 'optional';
  if (requirement.offerIds && !requirement.offerIds.includes(offer.id)) return 'optional';
  if (requirement.optionalFor?.[kind] !== undefined) return 'optional';
  if (requirement.optionalForOrganization?.[offer.organization] !== undefined) return 'optional';
  if (requirement.intake)
    return offer.intake?.[requirement.term ?? 'annual'] === true ? 'required' : 'optional';
  return requirement.applicability ?? (requirement.required === false ? 'optional' : 'required');
}
