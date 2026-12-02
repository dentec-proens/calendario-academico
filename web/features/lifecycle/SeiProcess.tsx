import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { isPublished, seiRefusal, type CalendarStatus } from '#src/domain/calendar/lifecycle.ts';
import { PanelDialog, PanelHeader } from '../../components/ui/Panel.tsx';
import { TextField } from '../../components/ui/Field.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { FormActions } from '../../shared/forms/FormActions.tsx';
import { FormFeedback } from '../../shared/forms/FormFeedback.tsx';
import { useDraftForm } from '../../shared/forms/useDraftForm.ts';
import { calendars } from '../../shared/convex/calendars.ts';
import { useAppSession } from '../../app/session.tsx';

/**
 * The SEI process of a calendar, with the way to inform or correct it where the person may: in the
 * editor header and in the parecer. It stays outside the submitted content, so changing it asks for
 * no resubmission or reassessment, and an unsaved change never holds the submission back.
 */
export function SeiProcess({
  calendarId,
  status,
  seiProcess,
  foreign = false,
}: {
  calendarId: string;
  status: CalendarStatus;
  seiProcess?: string;
  /** A campus following another campus's calendar reads the process without changing it. */
  foreign?: boolean;
}) {
  const { info, editorRecovery, maintenance } = useAppSession();
  const [open, setOpen] = useState(false);
  const paused = Boolean(editorRecovery || maintenance);
  const editable = !foreign && !paused && !seiRefusal(status, info.user.role);
  if (!seiProcess && !editable) return null;
  return (
    <>
      {seiProcess ? <span id="calendar-sei">Processo SEI nº {seiProcess}</span> : null}
      {editable ? (
        <button
          id="calendar-sei-edit"
          type="button"
          className="editor-inline-action"
          aria-label={seiProcess ? 'Editar processo SEI' : undefined}
          onClick={() => setOpen(true)}
        >
          {seiProcess ? (
            <>
              <Pencil aria-hidden="true" size={14} /> Editar
            </>
          ) : (
            'Informar processo SEI'
          )}
        </button>
      ) : null}
      {open && editable ? (
        <PanelDialog
          id="sei-panel"
          className="ui-panel-dialog--side"
          open
          aria-labelledby="sei-panel-title"
          onClose={() => setOpen(false)}
          returnFocus={() => document.getElementById('calendar-sei-edit')}
        >
          <PanelHeader
            title="Processo SEI"
            titleId="sei-panel-title"
            closeId="sei-panel-close"
            onClose={() => setOpen(false)}
          />
          <SeiForm
            calendarId={calendarId}
            status={status}
            seiProcess={seiProcess ?? ''}
            onSaved={() => setOpen(false)}
          />
        </PanelDialog>
      ) : null}
    </>
  );
}

function SeiForm({
  calendarId,
  status,
  seiProcess,
  onSaved,
}: {
  calendarId: string;
  status: CalendarStatus;
  seiProcess: string;
  onSaved: () => void;
}) {
  const required = isPublished(status);
  // `expected` keeps the number this edit started from. No draft key: an unsaved number is not
  // unapplied work of the calendar and never blocks its submission.
  const saved = { seiProcess, expected: seiProcess };
  const { form, values, dirty, pending, error, submit } = useDraftForm({
    defaultValues: saved,
    nonEditingFields: ['expected'],
    onSubmit: async ({ expected, seiProcess }, { isCurrent }) => {
      await calendars.updateSei(calendarId, { expected, seiProcess });
      if (isCurrent()) onSaved();
    },
  });
  return (
    <form id="sei-form" onSubmit={submit}>
      <p className="help">
        {required
          ? 'O número acompanha a publicação e aparece no calendário oficial.'
          : 'Não é exigido para enviar o calendário à PROENS. Informe quando o processo estiver aberto; a publicação confirma o número.'}
      </p>
      <fieldset className="form-fields" disabled={pending}>
        <TextField
          id="sei-process"
          name="seiProcess"
          label={
            required ? (
              'Processo SEI nº'
            ) : (
              <>
                Processo SEI nº <span className="field-optional">(opcional)</span>
              </>
            )
          }
          description="Formato 00000.000000/0000-00."
          required={required}
          pattern="\d{5}\.\d{6}/\d{4}-\d{2}"
          value={values.seiProcess}
          onValueChange={(value) => form.setFieldValue('seiProcess', String(value))}
        />
        <FormActions>
          <Button type="submit" pending={pending} loadingLabel="Salvando…">
            Salvar processo
          </Button>
          {dirty ? (
            <Button type="button" variant="secondary" onClick={() => form.reset(saved)}>
              Descartar alterações
            </Button>
          ) : null}
        </FormActions>
      </fieldset>
      <FormFeedback error={error} />
    </form>
  );
}
