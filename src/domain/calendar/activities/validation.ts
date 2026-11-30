import type { ActivityState, AssessmentSettings, CalendarEvent, CalendarPeriod } from '../model.ts';
import { parseDate } from '../../civil-date.ts';
import { offerFor } from '../offers.ts';
import { isAssessmentStage, sameActivity } from './activity-ref.ts';
import { assessmentIntervalIssue } from './assessment-intervals.ts';
import { policyFor } from '../../policies/registry.ts';
import { periodsForOffer } from '../organization/periods.ts';
import { DomainError } from '../../errors.ts';
export function temporalPosition(
  state: Pick<ActivityState, 'year'>,
  event: Pick<CalendarEvent, 'start' | 'end'>,
) {
  const start = parseDate(event.start),
    end = parseDate(event.end);
  if (start > end) throw new DomainError('O término não pode ser anterior ao início.');
  const first = `${state.year}-01-01`,
    last = `${state.year}-12-31`;
  if (event.end > last) return event.start > last ? 'future' : 'future-crossing';
  return event.start > last
    ? 'future'
    : event.start < first
      ? event.end < first
        ? 'prior'
        : 'crossing'
      : 'current';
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
  const position = temporalPosition(state, event);
  if (!['include', 'exclude', 'note'].includes(event.effect))
    throw new DomainError('Efeito inválido.');
  if (position === 'future' || position === 'future-crossing')
    throw new DomainError(
      'A ocorrência não pode ser inteiramente futura nem terminar depois do ano do calendário.',
    );
  const outOfYear = position !== 'current';
  if (outOfYear) {
    if (event.effect !== 'note')
      throw new DomainError(
        'Referências e ocorrências fora do ano são informativas, sem efeito letivo.',
      );
    if (event.hours !== undefined || event.assessmentAutoStart || /^saturday/.test(event.id))
      throw new DomainError(
        'Referência anterior não comprova horas, férias, sábados ou etapas atuais.',
      );
    const requirement = event.activity
      ? policyFor(state.year)
          .requirements(state)
          .find((r) => sameActivity(r.activity, event.activity))
      : undefined;
    if (event.activity && !options.keptWithoutActivity && !requirement?.acceptsPriorReference)
      throw new DomainError('Esta atividade não aceita referência anterior ou datas fora do ano.');
  }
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
