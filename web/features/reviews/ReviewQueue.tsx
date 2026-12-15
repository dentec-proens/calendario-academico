import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { FunctionReturnType } from 'convex/server';
import { ExternalLink, FilePlus2, FileText, PenLine, RefreshCw, UserCheck } from 'lucide-react';
import { editorUrl } from '#src/app/routes.ts';
import { reviewEditable, type CalendarStatus } from '#src/domain/calendar/lifecycle.ts';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/Feedback.tsx';
import type { functions } from '../../shared/convex/client.ts';
import { nativeError } from '../../shared/convex/errors.ts';
import { reviews } from '../../shared/convex/reviews.ts';
import { elapsedLabel, updatedLabel, waitingLabel } from '../../shared/dates.ts';
import { useNow } from '../../shared/useNow.ts';
import CalendarIdentityCell from '../calendar-list/CalendarIdentityCell.tsx';
import CalendarTable, { type CalendarColumn } from '../calendar-list/CalendarTable.tsx';
import { assumeReview } from './review-assignment.ts';

type QueueItem = FunctionReturnType<typeof functions.reviews.reviewQueue>['page'][number];

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** The state decides both the badge and the verb, so a reviewer never opens a parecer blindly. */
export function reviewState(review: QueueItem['review']) {
  if (!review)
    return {
      tone: 'neutral',
      label: 'Parecer não iniciado',
      action: 'Iniciar parecer',
      Icon: FilePlus2,
    } as const;
  if (review.otherSubmission)
    return {
      tone: 'warning',
      label: `Parecer de outro envio (rev. ${review.revision})`,
      action: 'Reavaliar parecer',
      Icon: RefreshCw,
    } as const;
  // A reassessment saved under the current rules still has reopened criteria to assess.
  if (typeof review.reopened === 'number' && review.rulesChanged === false)
    return {
      tone: 'warning',
      label: [
        `${review.reopened} ${review.reopened === 1 ? 'critério reaberto' : 'critérios reabertos'} a reavaliar`,
        review.calendarChanged ? 'calendário também alterado' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      action: 'Reavaliar parecer',
      Icon: RefreshCw,
    } as const;
  // Rules adopted since the parecer was saved reopen some criteria; the others stay assessed. When
  // they reopen none and the calendar holds, what is left is confirming the assessments.
  if (review.reopened !== null) {
    const confirmOnly = review.reopened === 0 && !review.calendarChanged;
    return {
      tone: 'warning',
      label: [
        `Regras alteradas depois da rev. ${review.revision}`,
        review.reopened === 'all'
          ? 'todos os critérios a reavaliar'
          : review.reopened === 0
            ? 'avaliações mantidas, a confirmar'
            : `${review.reopened} ${review.reopened === 1 ? 'critério' : 'critérios'} a reavaliar`,
        review.calendarChanged ? 'calendário também alterado' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      action: confirmOnly ? 'Confirmar parecer' : 'Reavaliar parecer',
      Icon: RefreshCw,
    } as const;
  }
  if (review.calendarChanged)
    return {
      tone: 'warning',
      label: `Calendário alterado depois da rev. ${review.revision}`,
      action: 'Reavaliar parecer',
      Icon: RefreshCw,
    } as const;
  if (review.reviewed < review.total)
    return {
      tone: 'info',
      label: `Em andamento · ${review.reviewed} de ${review.total} critérios avaliados`,
      action: 'Continuar parecer',
      Icon: PenLine,
    } as const;
  return {
    tone: 'success',
    label: 'Todos os critérios avaliados',
    action: 'Ver parecer',
    Icon: FileText,
  } as const;
}

type QueueFilters = {
  campus?: string;
  situacao?: Exclude<CalendarStatus, 'rascunho' | 'enviado'>;
  responsavel?: string;
  busca?: string;
};

/** What the person can do depends on who holds the parecer; opening it never changes anything. */
function ReviewRowActions({
  item,
  filters,
  userId,
  onError,
}: {
  item: QueueItem;
  filters: QueueFilters;
  userId: Id<'users'>;
  onError: (message: string) => void;
}) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const state = reviewState(item.review);
  const editable = reviewEditable(item.status);
  const holder = item.assignee;
  const free = editable && !holder;
  const mine = editable && holder?.id === userId;
  const other = editable && holder && !mine ? holder : null;
  async function run(operation: () => Promise<void>) {
    setPending(true);
    try {
      await operation();
    } catch (cause) {
      onError(nativeError(cause).message);
    } finally {
      setPending(false);
    }
  }
  const open = (
    <Link
      to="/revisoes/$calendarId"
      params={{ calendarId: item.id }}
      search={filters}
      className={`ui-button ${free || !editable ? 'ui-button--secondary' : 'ui-button--primary'}`}
      data-open-review={item.id}
    >
      {free || other || !editable ? (
        <>
          <FileText size={18} aria-hidden="true" />
          Ver parecer
        </>
      ) : (
        <>
          <state.Icon size={18} aria-hidden="true" />
          {state.action}
        </>
      )}
    </Link>
  );
  return (
    <div className="calendar-list-actions">
      {free ? (
        <Button
          variant="primary"
          data-assume-review={item.id}
          pending={pending}
          onClick={() =>
            void run(async () => {
              await reviews.assume(item.id, null);
              await navigate({
                to: '/revisoes/$calendarId',
                params: { calendarId: item.id },
                search: filters,
              });
            })
          }
        >
          <UserCheck size={18} aria-hidden="true" />
          Assumir parecer
        </Button>
      ) : null}
      {open}
      {mine ? (
        <Button
          variant="secondary"
          data-release-review={item.id}
          pending={pending}
          onClick={() => void run(() => reviews.release(item.id).then(() => undefined))}
        >
          Liberar
        </Button>
      ) : null}
      {other ? (
        <Button
          variant="secondary"
          data-assume-review={item.id}
          pending={pending}
          onClick={() => void assumeReview(item.id, other)}
        >
          <UserCheck size={18} aria-hidden="true" />
          Assumir
        </Button>
      ) : null}
    </div>
  );
}

export default function ReviewQueue({
  id = 'review-calendars',
  items,
  filters,
  userId,
  onError,
}: {
  id?: string;
  items: QueueItem[];
  /** The selected filters, carried to the parecer so that its trail returns here. */
  filters: QueueFilters;
  userId: Id<'users'>;
  onError: (message: string) => void;
}) {
  const now = useNow();
  const columns: CalendarColumn<QueueItem>[] = [
    {
      label: 'Calendário',
      width: 'minmax(0, 1fr)',
      render: (calendar) => <CalendarIdentityCell calendar={calendar} withOrigin />,
    },
    {
      label: 'Parecerista',
      width: '10.5rem',
      render: ({ assignee, status }) => (
        <div className="review-queue-person">
          <span className="review-queue-avatar" aria-hidden="true">
            {assignee ? initialsOf(assignee.name) : '—'}
          </span>
          <div className="review-queue-person-info" data-review-assignee>
            <strong className="review-queue-assignee">
              {!assignee
                ? 'Sem parecerista'
                : assignee.id === userId
                  ? `${assignee.name} (você)`
                  : assignee.name}
            </strong>
            {assignee && reviewEditable(status) ? (
              <small>Assumido {elapsedLabel(assignee.at, now)}</small>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      label: 'Tempo na etapa',
      width: '9.5rem',
      render: ({ submission, status, statusAt }) => {
        if (status === 'devolvido') {
          const elapsed = elapsedLabel(statusAt, now);
          return (
            <div className="review-queue-submission" data-submission={submission?.sequence}>
              <strong className="review-queue-waiting review-queue-waiting--return" data-waiting>
                {elapsed ? `Sem retorno ${elapsed}` : 'Aguardando retorno'}
              </strong>
              <small>Devolvido em {updatedLabel(statusAt)}</small>
              {submission ? (
                <small>
                  Envio {submission.sequence}
                  {submission.resubmission ? ' · reenvio' : ''}
                </small>
              ) : null}
            </div>
          );
        }
        const stageVerb =
          status === 'revisado'
            ? 'Concluído'
            : status === 'vigente'
              ? 'Publicado'
              : status === 'arquivado'
                ? 'Arquivado'
                : null;
        return submission ? (
          <div className="review-queue-submission" data-submission={submission.sequence}>
            {status === 'enviado' ? (
              <strong className="review-queue-waiting" data-waiting>
                {waitingLabel(submission.submittedAt, now)}
              </strong>
            ) : status === 'em_revisao' ? (
              <strong className="review-queue-waiting">
                Em análise {elapsedLabel(statusAt, now) ?? ''}
              </strong>
            ) : stageVerb ? (
              <strong className="review-queue-waiting">
                {stageVerb} {elapsedLabel(statusAt, now) ?? ''}
              </strong>
            ) : null}
            <small>
              Envio {submission.sequence}
              {submission.resubmission ? ' · reenvio' : ''} · {updatedLabel(submission.submittedAt)}
            </small>
          </div>
        ) : (
          <small>Envio não registrado</small>
        );
      },
    },
    {
      label: 'Parecer',
      width: '12.5rem',
      render: ({ review, status }) => {
        const state = reviewState(review);
        const returnedWaiting =
          status === 'devolvido' && review && !review.otherSubmission && !review.calendarChanged;
        return (
          <div className="review-queue-progress">
            <span className="visually-hidden">Parecer: </span>
            <StatusBadge tone={returnedWaiting ? 'warning' : state.tone} data-review-label>
              {returnedWaiting ? 'Devolutiva enviada ao campus' : state.label}
            </StatusBadge>
            {review ? (
              <small>
                Rev. {review.revision} · {review.reviewerName} · {updatedLabel(review.updatedAt)}
              </small>
            ) : null}
          </div>
        );
      },
    },
    {
      label: 'Ações',
      width: '11.5rem',
      render: (item) => {
        const { id } = item;
        return (
          <div className="review-queue-actions">
            <ReviewRowActions item={item} filters={filters} userId={userId} onError={onError} />
            <a
              className="review-queue-calendar"
              href={editorUrl(id, 'calendar')}
              target="_blank"
              rel="noopener"
              data-open-calendar={id}
            >
              <ExternalLink size={16} aria-hidden="true" />
              Abrir calendário<span className="visually-hidden"> em outra aba</span>
            </a>
          </div>
        );
      },
    },
  ];
  return (
    <CalendarTable
      id={id}
      items={items}
      columns={columns}
      rowProps={({ review, status }) => {
        const state = reviewState(review);
        const returnedWaiting =
          status === 'devolvido' && review && !review.otherSubmission && !review.calendarChanged;
        return {
          'data-review-state': returnedWaiting ? 'warning' : state.tone,
        };
      }}
    />
  );
}
