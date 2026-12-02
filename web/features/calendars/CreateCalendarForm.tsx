import { calendarYears, defaultCalendarYear } from '#src/domain/policies/registry.ts';
import { useNavigate } from '@tanstack/react-router';
import { CalendarDays, MapPin } from 'lucide-react';
import { Button } from '../../components/ui/Button.tsx';
import { TextField } from '../../components/ui/Field.tsx';
import { ChoiceGroup } from '../../components/ui/ChoiceGroup.tsx';
import type { Bootstrap } from '../../shared/convex/types.ts';
import { calendars as calendarClient } from '../../shared/convex/calendars.ts';
import { calendarName, missingLabelIssue } from '#src/domain/calendar/label.ts';
import { useDraftForm } from '../../shared/forms/useDraftForm.ts';
import { FormFeedback } from '../../shared/forms/FormFeedback.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import CreationLabelField from './CreationLabelField.tsx';
import OfferChoices, { offersSummary, type CreationOffer } from './OfferChoices.tsx';
import { chosenCampus, creationCampuses } from './chosen-campus.ts';

/** Only a year with a configured norm has calendars. */
const yearOptions = calendarYears.map((year) => ({ value: String(year), label: String(year) }));

/**
 * Creation asks what opens the editor and names the calendar: campus, year, label and one offer per
 * kind, and the SEI process when the campus already has it. Courses, classes, shifts and repeated
 * kinds are filled in the editor, where everything remains editable.
 */
export default function CreateCalendarForm({
  info,
  canSelectCampus,
}: {
  info: Bootstrap;
  canSelectCampus: boolean;
}) {
  const navigate = useNavigate();
  const campuses = creationCampuses(info);
  const defaults: {
    campusId: string;
    year: string;
    label: string;
    seiProcess: string;
    offers: CreationOffer[];
  } = {
    campusId: '',
    year: String(defaultCalendarYear),
    label: '',
    seiProcess: '',
    offers: [],
  };
  const { form, values, submit, pending, error, clearDraft } = useDraftForm({
    draftKey: `calendar:new:${info.user.id}`,
    defaultValues: defaults,
    onSubmit: async (value, { isCurrent }) => {
      const selectedCampus = chosenCampus(campuses, value.campusId, canSelectCampus);
      if (!campuses.length)
        throw new Error(
          'Nenhum campus ativo está disponível para esta conta. Solicite à administração PROENS a conferência do seu cadastro.',
        );
      if (!selectedCampus) throw new Error('Escolha o campus.');
      if (!value.label.trim()) throw new Error(missingLabelIssue);
      if (!value.offers.length) throw new Error('Marque ao menos uma oferta.');
      const calendar = await calendarClient.create({
        campusId: selectedCampus.id,
        year: Number(value.year),
        label: value.label,
        offers: value.offers,
        seiProcess: value.seiProcess,
      });
      if (!isCurrent()) return;
      clearDraft();
      await navigate({
        to: '/calendarios/$calendarId/editar',
        params: { calendarId: calendar.id },
      });
    },
  });
  const campus = chosenCampus(campuses, values.campusId, canSelectCampus);
  const available = campuses.length > 0;
  const summary = offersSummary(values.offers);

  return (
    <form id="create-calendar" onSubmit={submit}>
      {!available ? (
        <Notice tone="warning" id="calendar-campus-notice" announce="polite">
          Nenhum campus ativo vinculado à conta. Solicite a regularização à administração PROENS.
        </Notice>
      ) : null}
      <fieldset className="form-fields" disabled={pending || !available}>
        {canSelectCampus ? (
          <label className="calendar-create-campus">
            Campus
            <select
              id="calendar-campus"
              required
              value={campus?.id || ''}
              onChange={(event) => form.setFieldValue('campusId', event.target.value)}
            >
              {campus ? null : (
                <option value="" disabled>
                  Selecione o campus
                </option>
              )}
              {campuses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ) : campus ? (
          <p id="calendar-campus" className="calendar-create-campus-name">
            <MapPin aria-hidden="true" size={16} /> Campus {campus.name}
          </p>
        ) : null}
        {yearOptions.length > 1 ? (
          <ChoiceGroup
            id="calendar-year"
            label="Ano letivo"
            className="calendar-create-year"
            value={values.year}
            options={yearOptions}
            onValueChange={(choice) => form.setFieldValue('year', choice)}
          />
        ) : (
          <p id="calendar-year" className="calendar-create-year-name">
            <CalendarDays aria-hidden="true" size={16} /> Ano letivo {values.year}
          </p>
        )}
        <CreationLabelField
          value={values.label}
          onChange={(label) => form.setFieldValue('label', label)}
        />
        <div className="calendar-create-sei">
          <TextField
            id="calendar-create-sei"
            name="seiProcess"
            label={
              <>
                Processo SEI nº <span className="field-optional">(opcional)</span>
              </>
            }
            description="Formato 00000.000000/0000-00. Sem o número agora, informe depois no próprio calendário."
            pattern="\d{5}\.\d{6}/\d{4}-\d{2}"
            value={values.seiProcess}
            onValueChange={(value) => form.setFieldValue('seiProcess', String(value))}
          />
        </div>
        <OfferChoices
          offers={values.offers}
          onChange={(offers) => form.setFieldValue('offers', offers)}
        />
        <div className="calendar-create-footer">
          <div className="calendar-create-preview">
            <output
              id="calendar-name"
              htmlFor="calendar-campus calendar-year"
              aria-label="Nome do calendário"
            >
              {campus
                ? calendarName(values.year, campus.name, values.label)
                : available
                  ? 'Escolha o campus'
                  : 'Nenhum campus disponível'}
            </output>
            <small id="calendar-offer-summary">
              {summary || 'Nenhuma oferta marcada'} · começa como rascunho
            </small>
          </div>
          <Button type="submit" pending={pending} loadingLabel="Criando…">
            Criar rascunho
          </Button>
        </div>
      </fieldset>
      <FormFeedback error={error} />
    </form>
  );
}
