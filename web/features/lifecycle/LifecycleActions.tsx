import { useState, type FormEvent } from 'react';
import { useQuery } from 'convex/react';
import {
  Archive,
  ArchiveRestore,
  CheckCheck,
  Ellipsis,
  RotateCcw,
  Send,
  Stamp,
  Undo2,
} from 'lucide-react';
import {
  actionLabels,
  canTransition,
  maximumNoteLength,
  statusLabels,
  type CalendarStatus,
  type LifecycleAction,
  type LifecycleRole,
} from '#src/domain/calendar/lifecycle.ts';
import { modalityLabels } from '#src/domain/calendar/modalities.ts';
import type { ReturnedCriterion } from '#src/domain/reviews/returned-criteria.ts';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { ActionMenu, ActionMenuItem } from '../../components/ui/ActionMenu.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { TextAreaField, TextField } from '../../components/ui/Field.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { PanelDialog, PanelHeader } from '../../components/ui/Panel.tsx';
import { confirmAction } from '../../components/confirmation.ts';
import { calendars } from '../../shared/convex/calendars.ts';
import { functions } from '../../shared/convex/client.ts';
import { nativeError } from '../../shared/convex/errors.ts';
import { useFeedback } from '../feedback/FeedbackProvider.tsx';
import { ReturnedCriteria } from './ReturnNote.tsx';
import './lifecycle.css';

export function CalendarStatusBadge({ status }: { status: CalendarStatus }) {
  return (
    <span className="status-badge" data-status={status}>
      {statusLabels[status]}
    </span>
  );
}

export interface LifecycleCalendar {
  id: string;
  name: string;
  status: CalendarStatus;
  statusRevision: number;
}

const confirmations: Partial<
  Record<LifecycleAction, { description: string; consequence?: string; intent?: 'warning' }>
> = {
  submit: {
    description: 'O calendário seguirá para a análise da PROENS e ficará travado para edição.',
    consequence: 'Você pode recolher o envio enquanto a revisão não começar.',
  },
  withdraw: {
    description: 'O calendário volta para edição. O envio fica registrado no histórico.',
    intent: 'warning',
  },
  conclude: {
    description:
      'O parecer favorável fica registrado e o calendário aguarda a publicação pela administração.',
  },
  reopen: { description: 'A revisão volta a ficar em análise.', intent: 'warning' },
  archive: {
    description: 'O calendário deixa de ser vigente e fica disponível apenas para consulta.',
    intent: 'warning',
  },
  reinstate: { description: 'O calendário volta a ser vigente.' },
};

const icons: Partial<Record<LifecycleAction, typeof Send>> = {
  submit: Send,
  withdraw: Undo2,
  return: RotateCcw,
  conclude: CheckCheck,
  reopen: RotateCcw,
  publish: Stamp,
  unpublish: Undo2,
  archive: Archive,
  reinstate: ArchiveRestore,
};

/** Order in which the actions appear; the review starts on its own with the first save. */
const offered: LifecycleAction[] = [
  'submit',
  'withdraw',
  'conclude',
  'reopen',
  'return',
  'publish',
  'unpublish',
  'archive',
  'reinstate',
];

/**
 * Offers the transitions the role may perform from the current status. The backend checks the
 * same table and every condition again; this only avoids offering an impossible action.
 */
export default function LifecycleActions({
  calendar,
  role,
  notify,
  prepare,
  submitSummary,
  guard,
  unavailable,
  visibleReasons = true,
  className = '',
  placement = 'header',
  menuActions = [],
  primaryActions,
  formsIn = 'page',
  returnCriteria,
  returnCriteriaWait,
  returnNote,
  reassessment,
}: {
  calendar: LifecycleCalendar;
  role: LifecycleRole;
  notify: (text: string, error?: boolean) => void;
  /** Runs before submitting, e.g. to flush the editor, and returns what is being submitted. */
  prepare?: () => Promise<{ version?: number }>;
  /** Shown in the submission dialog, such as what changed since the return. */
  submitSummary?: string;
  /** A reason to refuse every action now, such as unsaved work in the review form. */
  guard?: () => string | undefined;
  /** Why an offered action cannot run now: the button stays visible, disabled, with the reason. */
  unavailable?: Partial<Record<LifecycleAction, string>>;
  /** False keeps each reason only as the button's description, for a header short on space. */
  visibleReasons?: boolean;
  className?: string;
  /** The footer of the review step repeats only the submission, as the step's conclusion. */
  placement?: 'header' | 'footer';
  /** Occasional actions, kept in a menu instead of beside the main ones. */
  menuActions?: readonly LifecycleAction[];
  /** The actions shown as primary; by default, all but returning, withdrawing and unpublishing. */
  primaryActions?: readonly LifecycleAction[];
  /** Where returning, publishing and unpublishing are filled in: below the buttons, or in a dialog over a bar. */
  formsIn?: 'page' | 'dialog';
  /** The unmet criteria of the saved parecer, to fill the note; only the parecer's page has them. */
  returnCriteria?: readonly ReturnedCriterion[];
  /** Why the saved parecer gives no criteria yet, such as rules adopted since it was saved. */
  returnCriteriaWait?: string;
  /** What the return note starts with, such as the pendencies only the campus corrects. */
  returnNote?: string;
  /**
   * The saved parecer answers an earlier calendar, base or submission: concluding or returning
   * first asks the reviewer to state the reassessment, which the decision records with it.
   * `returnCriteria` are those the parecer gives once confirmed.
   */
  reassessment?: {
    statement: string;
    returnCriteria: readonly ReturnedCriterion[];
    /** The parecer revision confirmed, which the server checks is still the saved one. */
    reviewRevision: number;
  };
}) {
  const [form, setForm] = useState<'return' | 'publish' | 'unpublish' | null>(null);
  // Stated before the return form opens, apart from the note: the decision records it on its own.
  const [reassessed, setReassessed] = useState(false);
  const [pending, setPending] = useState(false);
  const feedback = useFeedback();
  const actions = offered.filter(
    (action) =>
      canTransition(calendar.status, action, role) &&
      (placement === 'header' || action === 'submit'),
  );
  // The footer copy has its own ids, so the header keeps the attributes tests and links use.
  const idPrefix = placement === 'footer' ? 'footer-' : '';
  if (!actions.length) return null;
  const inMenu = actions.filter((action) => menuActions.includes(action));

  async function perform(
    action: LifecycleAction,
    extra: {
      note?: string;
      sei?: string;
      replaces?: Id<'calendars'>[];
      reassessed?: boolean;
      reviewRevision?: number;
    } = {},
  ) {
    const submitted = action === 'submit' && prepare ? await prepare() : {};
    await calendars.transition(calendar.id, {
      from: calendar.status,
      statusRevision: calendar.statusRevision,
      action,
      ...submitted,
      ...extra,
    });
    notify(
      action === 'submit' ? 'Calendário enviado à PROENS.' : `${actionLabels[action]}: concluído.`,
    );
    feedback.offer(action, calendar.id);
  }

  function start(action: LifecycleAction) {
    const refusal = guard?.();
    if (refusal) {
      notify(refusal, true);
      return;
    }
    if (action === 'return' && reassessment && form !== 'return') {
      void confirmAction({
        title: `${actionLabels.return}?`,
        description: reassessment.statement,
        consequence:
          'O parecer salvo passa a valer para a situação atual do calendário, e a devolução leva os critérios que ele marca como Não atendido.',
        intent: 'primary',
        confirmLabel: 'Confirmo que reavaliei',
      }).then((confirmed) => {
        if (!confirmed) return;
        setReassessed(true);
        setForm('return');
      });
      return;
    }
    if (action === 'return' || action === 'publish' || action === 'unpublish') {
      setReassessed(false);
      setForm(form === action ? null : action);
      return;
    }
    const confirmation = confirmations[action]!;
    const confirmsReassessment = action === 'conclude' && !!reassessment;
    void confirmAction({
      title: `${actionLabels[action]}?`,
      description: confirmsReassessment
        ? `${reassessment.statement} ${confirmation.description}`
        : confirmation.description,
      consequence:
        action === 'submit' && submitSummary
          ? [submitSummary, confirmation.consequence].filter(Boolean).join(' ')
          : confirmation.consequence,
      intent: confirmation.intent ?? 'primary',
      confirmLabel: actionLabels[action],
      pendingLabel: 'Registrando…',
      onConfirm: () =>
        perform(
          action,
          confirmsReassessment
            ? { reassessed: true, reviewRevision: reassessment.reviewRevision }
            : {},
        ),
    });
  }

  async function run(operation: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    try {
      await operation();
      setForm(null);
    } catch (cause) {
      notify(nativeError(cause).message, true);
    } finally {
      setPending(false);
    }
  }

  const forms = (
    <>
      {form === 'return' ? (
        <ReturnForm
          criteria={reassessed && reassessment ? reassessment.returnCriteria : returnCriteria}
          criteriaWait={reassessed ? undefined : returnCriteriaWait}
          initialNote={returnNote}
          pending={pending}
          onCancel={() => setForm(null)}
          onSubmit={(note) =>
            void run(() =>
              perform('return', {
                note,
                ...(reassessed && reassessment
                  ? { reassessed, reviewRevision: reassessment.reviewRevision }
                  : {}),
              }),
            )
          }
        />
      ) : null}
      {form === 'publish' ? (
        <PublishForm
          calendarId={calendar.id}
          pending={pending}
          onCancel={() => setForm(null)}
          onSubmit={(sei, replaces) => void run(() => perform('publish', { sei, replaces }))}
        />
      ) : null}
      {form === 'unpublish' ? (
        <UnpublishForm
          pending={pending}
          onCancel={() => setForm(null)}
          onSubmit={(note) => void run(() => perform('unpublish', { note }))}
        />
      ) : null}
    </>
  );
  return (
    <div className={`lifecycle-actions ${className}`}>
      <div className="actions">
        {actions
          .filter((action) => !inMenu.includes(action))
          .map((action) => {
            const Icon = icons[action] ?? Send;
            const reason = unavailable?.[action];
            return (
              <Button
                key={action}
                type="button"
                data-lifecycle-action={placement === 'header' ? action : undefined}
                data-lifecycle-footer-action={placement === 'footer' ? action : undefined}
                variant={
                  (primaryActions?.includes(action) ??
                  (action !== 'return' && action !== 'withdraw' && action !== 'unpublish'))
                    ? 'primary'
                    : 'secondary'
                }
                disabled={pending || !!reason}
                aria-describedby={reason ? `${idPrefix}lifecycle-${action}-unavailable` : undefined}
                aria-haspopup={
                  formsIn === 'dialog' &&
                  (action === 'return' || action === 'publish' || action === 'unpublish')
                    ? 'dialog'
                    : undefined
                }
                aria-expanded={
                  formsIn === 'page' &&
                  (action === 'return' || action === 'publish' || action === 'unpublish')
                    ? form === action
                    : undefined
                }
                onClick={() => start(action)}
              >
                <Icon aria-hidden="true" size={18} /> {actionLabels[action]}
              </Button>
            );
          })}
        {inMenu.length ? (
          <ActionMenu
            label="Mais ações"
            disabled={pending}
            trigger={<Ellipsis aria-hidden="true" size={18} />}
          >
            {inMenu.map((action) => {
              const Icon = icons[action] ?? Send;
              return (
                <ActionMenuItem
                  key={action}
                  data-lifecycle-action={action}
                  disabled={!!unavailable?.[action]}
                  onClick={() => start(action)}
                >
                  <Icon aria-hidden="true" size={18} /> {actionLabels[action]}
                </ActionMenuItem>
              );
            })}
          </ActionMenu>
        ) : null}
      </div>
      {actions.map((action) =>
        unavailable?.[action] ? (
          <p
            key={action}
            id={`${idPrefix}lifecycle-${action}-unavailable`}
            className={visibleReasons ? 'lifecycle-unavailable' : 'visually-hidden'}
          >
            {unavailable[action]}
          </p>
        ) : null,
      )}
      {formsIn === 'page' ? (
        forms
      ) : form ? (
        <PanelDialog
          open
          id="lifecycle-dialog"
          className="ui-panel-dialog--side lifecycle-dialog"
          aria-labelledby="lifecycle-dialog-title"
          onClose={() => {
            if (!pending) setForm(null);
          }}
        >
          <PanelHeader
            title={
              form === 'return'
                ? actionLabels.return
                : form === 'unpublish'
                  ? 'Despublicar calendário'
                  : 'Publicar calendário'
            }
            titleId="lifecycle-dialog-title"
            closeId="lifecycle-dialog-close"
            disabled={pending}
            onClose={() => setForm(null)}
          />
          {forms}
        </PanelDialog>
      ) : null}
    </div>
  );
}

function ReturnForm({
  criteria,
  criteriaWait,
  initialNote = '',
  pending,
  onSubmit,
  onCancel,
}: {
  criteria?: readonly ReturnedCriterion[];
  criteriaWait?: string;
  initialNote?: string;
  pending: boolean;
  onSubmit: (note: string) => void;
  onCancel: () => void;
}) {
  // The unmet criteria of the saved parecer go with the return as they are, said once; the note is
  // only what the reviewer wants to add, and required when no criterion says what to adjust.
  const [note, setNote] = useState(initialNote);
  const unmet = criteria ?? [];
  return (
    <form
      className="lifecycle-form"
      aria-label="Devolver ao campus"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit(note);
      }}
    >
      {unmet.length ? (
        <div id="lifecycle-return-criteria">
          <p className="lifecycle-return-heading">
            {unmet.length === 1
              ? 'O campus recebe este apontamento do parecer:'
              : `O campus recebe estes ${unmet.length} apontamentos do parecer:`}
          </p>
          <ReturnedCriteria criteria={unmet} />
        </div>
      ) : criteriaWait ? (
        <Notice tone="warning" id="lifecycle-fill-unavailable">
          {criteriaWait}
        </Notice>
      ) : null}
      <TextAreaField
        id="lifecycle-return-note"
        label={unmet.length ? 'Mensagem ao campus (opcional)' : 'O que o campus precisa ajustar'}
        description={
          unmet.length || !criteria || criteriaWait
            ? undefined
            : 'Nenhum critério está marcado como Não atendido nem possui observação no parecer salvo: a nota é o que o campus recebe.'
        }
        required={!unmet.length}
        rows={unmet.length ? 2 : 4}
        maxLength={maximumNoteLength}
        value={note}
        disabled={pending}
        onValueChange={setNote}
      />
      <FormButtons pending={pending} label="Devolver ao campus" onCancel={onCancel} />
    </form>
  );
}

function UnpublishForm({
  pending,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  onSubmit: (note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState('');
  return (
    <form
      className="lifecycle-form"
      aria-label="Despublicar calendário"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit(note);
      }}
    >
      <p className="help">
        O calendário deixa de ser vigente e volta para Revisado, onde pode ser devolvido ao campus
        para ajustes ou publicado novamente. Se a publicação arquivou outro calendário, ele continua
        arquivado e pode ser restabelecido manualmente.
      </p>
      <TextAreaField
        id="lifecycle-unpublish-note"
        label="Motivo da despublicação"
        required
        rows={4}
        maxLength={maximumNoteLength}
        value={note}
        disabled={pending}
        onValueChange={setNote}
      />
      <FormButtons pending={pending} label="Despublicar" onCancel={onCancel} />
    </form>
  );
}

type Replacement = 'replace' | 'keep';

/**
 * The SEI process and, for every other calendar in force of the campus and year, whether this one
 * replaces it. No answer is preselected: a forgotten one would leave two calendars in force for
 * the same courses, or archive one that should stay.
 */
function PublishForm({
  calendarId,
  pending,
  onSubmit,
  onCancel,
}: {
  calendarId: string;
  pending: boolean;
  onSubmit: (sei: string, replaces: Id<'calendars'>[]) => void;
  onCancel: () => void;
}) {
  const preview = useQuery(functions.calendars.replacementPreview, {
    id: calendarId as Id<'calendars'>,
  });
  const [sei, setSei] = useState<string | null>(null);
  const [choices, setChoices] = useState<Partial<Record<string, Replacement>>>({});
  if (!preview) return <p className="help">Carregando a publicação…</p>;
  const { origin, others } = preview;
  const unanswered = others.filter((other) => !choices[other.id]).length;
  return (
    <form
      className="lifecycle-form"
      aria-label="Publicar calendário"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (unanswered) return;
        onSubmit(
          sei ?? preview.seiProcess,
          others.filter((other) => choices[other.id] === 'replace').map((other) => other.id),
        );
      }}
    >
      <TextField
        id="lifecycle-sei"
        label="Processo SEI nº"
        description="Formato 00000.000000/0000-00. Preenchido com o número informado no calendário; confirme ou corrija."
        required
        pattern="\d{5}\.\d{6}/\d{4}-\d{2}"
        value={sei ?? preview.seiProcess}
        disabled={pending}
        onValueChange={(value) => setSei(String(value))}
      />
      {origin ? (
        <p id="lifecycle-origin" className="lifecycle-origin">
          {origin.status === 'vigente'
            ? `Substitui ${origin.name}.`
            : `A origem, ${origin.name}, já foi substituída${origin.successorName ? ` por ${origin.successorName}` : ''}.`}
        </p>
      ) : null}
      {others.length ? (
        <div className="lifecycle-replaced">
          <p>
            Outros calendários vigentes neste campus e ano. Indique o que acontece com cada um ao
            publicar.
          </p>
          <ul className="lifecycle-others">
            {others.map((other) => (
              <li key={other.id} data-replacement={other.id}>
                <fieldset disabled={pending}>
                  <legend>{other.name}</legend>
                  <p className="lifecycle-other-details">
                    {other.offerKinds.map((kind) => modalityLabels[kind]).join(', ')}
                    {' · '}
                    {other.courses || 'Cursos não informados'}
                  </p>
                  {(
                    [
                      ['replace', 'Substituído por este'],
                      ['keep', 'Continua vigente'],
                    ] as const
                  ).map(([value, label]) => (
                    <label className="check" key={value}>
                      <input
                        type="radio"
                        name={`lifecycle-replacement-${other.id}`}
                        value={value}
                        required
                        checked={choices[other.id] === value}
                        onChange={() => setChoices({ ...choices, [other.id]: value })}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              </li>
            ))}
          </ul>
          {unanswered ? (
            <p className="help" id="lifecycle-publish-unanswered">
              Responda{' '}
              {unanswered === 1 ? 'o calendário vigente' : `os ${unanswered} calendários vigentes`}{' '}
              acima para publicar.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="help">Nenhum outro calendário vigente neste campus e ano.</p>
      )}
      <FormButtons
        pending={pending}
        label="Publicar"
        disabled={unanswered > 0}
        describedBy={unanswered ? 'lifecycle-publish-unanswered' : undefined}
        onCancel={onCancel}
      />
    </form>
  );
}

function FormButtons({
  pending,
  label,
  disabled,
  describedBy,
  onCancel,
}: {
  pending: boolean;
  label: string;
  disabled?: boolean;
  /** Why the submission is disabled, when it is. */
  describedBy?: string;
  onCancel: () => void;
}) {
  return (
    <div className="actions">
      <Button
        type="submit"
        pending={pending}
        disabled={disabled}
        aria-describedby={describedBy}
        loadingLabel="Registrando…"
      >
        {label}
      </Button>
      <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>
        Cancelar
      </Button>
    </div>
  );
}
