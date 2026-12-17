import type {
  ActivityPlanItem,
  AssessmentSettings,
  CalendarEvent,
  CalendarPeriod,
} from '../model.ts';
import { parseDate } from '../../civil-date.ts';
import { offerFor } from '../offers.ts';
import { isAssessmentStage, sameActivity } from './activity-ref.ts';
import { assessmentIntervalIssue } from './assessment-intervals.ts';
import { policyFor } from '../../policies/registry.ts';
import { periodsForOffer } from '../organization/periods.ts';
import { DomainError } from '../../errors.ts';

/**
 * Indica se o intervalo cabe inteiramente no ano do calendário.
 *
 * Compartilhada por validação e impressão: fora do ano, o registro só existe como referência
 * informativa (sem efeito letivo) e aparece na seção de outros anos, ou marca o intervalo
 * integral quando cruza a virada dentro da lista mensal.
 */
export function withinCalendarYear(
  year: number,
  event: Pick<CalendarEvent, 'start' | 'end'>,
): boolean {
  return event.start.startsWith(`${year}-`) && event.end.startsWith(`${year}-`);
}

const dateLabel = (name: string) => (name.trim() ? `“${name.trim()}”` : 'A data');

function validateOutsideYear(
  state: AssessmentSettings & { year: number },
  event: CalendarEvent,
  options: { keptWithoutActivity?: boolean },
) {
  const label = dateLabel(event.name);
  const startYear = Number(event.start.slice(0, 4));
  const endYear = Number(event.end.slice(0, 4));
  if (startYear < state.year - 1 || endYear > state.year + 1)
    throw new DomainError(
      `${label}: datas fora do ano devem ficar entre ${state.year - 1} e ${state.year + 1}.`,
    );
  if (event.effect !== 'note') {
    const endingHint =
      event.effect === 'exclude' && event.end > `${state.year}-12-31`
        ? ` Para exclusões ou recessos na virada do ano, encerre em 31/12/${state.year}.`
        : '';
    throw new DomainError(
      `${label}: datas fora de ${state.year} são apenas informativas, sem efeito letivo.${endingHint}`,
    );
  }
  if (event.hours !== undefined || event.assessmentAutoStart || /^saturday/.test(event.id))
    throw new DomainError(
      `${label}: datas fora de ${state.year} não comprovam horas, férias, sábados ou etapas atuais.`,
    );
  if (!event.activity || options.keptWithoutActivity) return;
  const requirement: ActivityPlanItem | undefined = policyFor(state.year)
    .requirements(state)
    .find((r) => sameActivity(r.activity, event.activity));
  const scope = requirement?.outsideYear;
  const touchesPrior = event.start < `${state.year}-01-01`;
  const touchesFollowing = event.end > `${state.year}-12-31`;
  const priorAllowed = scope === 'prior' || scope === 'both';
  const followingAllowed = scope === 'following' || scope === 'both';
  if (!scope)
    throw new DomainError(`${label}: esta atividade não aceita datas fora de ${state.year}.`);
  if (touchesPrior && !priorAllowed)
    throw new DomainError(`${label}: esta atividade não aceita datas anteriores a ${state.year}.`);
  if (touchesFollowing && !followingAllowed)
    throw new DomainError(`${label}: esta atividade não aceita datas posteriores a ${state.year}.`);
}

/**
 * Structural validation is shared by command/import/backend. It does not certify normative
 * coverage. Saving paths follow the link rule (`links.ts`): the stage interval is checked only on
 * edited dates, and a link kept without a generated activity is not re-evaluated.
 */
export function validateActivityRecord(
  state: AssessmentSettings & { year: number; periods?: CalendarPeriod[] },
  event: CalendarEvent,
  options: { stageInterval?: boolean; keptWithoutActivity?: boolean } = {},
) {
  const start = parseDate(event.start),
    end = parseDate(event.end);
  if (start > end) throw new DomainError('O término não pode ser anterior ao início.');
  if (!['include', 'exclude', 'note'].includes(event.effect))
    throw new DomainError('Efeito inválido.');
  if (!withinCalendarYear(state.year, event)) validateOutsideYear(state, event, options);
  if (isAssessmentStage(event.activity) && state.periods && options.stageInterval !== false) {
    const modality = event.activity.offerId;
    const offer = offerFor(state, modality);
    if (!offer) throw new DomainError('A oferta da etapa de avaliação não pertence ao calendário.');
    const issue = assessmentIntervalIssue(
      periodsForOffer({ ...state, periods: state.periods }, modality),
      event.start,
      event.end,
    );
    if (issue) throw new DomainError(issue);
  }
  if (event.effect === 'include' && state.periods) {
    const scope = event.offers;
    for (let time = parseDate(event.start); time <= parseDate(event.end); time += 86400000) {
      const date = new Date(time).toISOString().slice(0, 10);
      if (
        scope.some(
          (modality) =>
            !periodsForOffer({ ...state, periods: state.periods ?? [] }, modality).some(
              (period) => period.start <= date && period.end >= date,
            ),
        )
      )
        throw new DomainError(
          'O dia letivo acrescentado precisa estar dentro de um período letivo da oferta.',
        );
    }
  }
}
