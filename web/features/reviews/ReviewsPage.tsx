import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { usePaginatedQuery, useQuery } from 'convex/react';
import type { CalendarStatus } from '#src/domain/calendar/lifecycle.ts';
import { useFeatureRoute } from '../../app/navigation.ts';
import { useAppSession } from '../../app/session.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { functions } from '../../shared/convex/client.ts';
import Pagination from '../../shared/forms/Pagination.tsx';
import { SearchField } from '../../shared/forms/SearchField.tsx';
import { useUrlSearchText } from '../../shared/forms/useUrlSearchText.ts';
import CampusFilter from '../calendar-list/CampusFilter.tsx';
import { useSelectedCampus } from '../calendar-list/selected-campus.ts';
import { useSearchPagination } from '../calendars/useSearchPagination.ts';
import ReviewQueue from './ReviewQueue.tsx';
import './reviews.css';

type QueueStatus = Exclude<CalendarStatus, 'rascunho'>;
type ActiveStatus = 'enviado' | 'em_revisao' | 'devolvido' | 'revisado';
type ClosedStatus = 'vigente' | 'arquivado';
type StageTone = 'info' | 'primary' | 'warning' | 'success';

const activeStages = [
  {
    status: 'enviado',
    label: 'Aguardando análise',
    subtitle: 'Fila de entrada · mais antigo primeiro',
    tone: 'info',
  },
  {
    status: 'em_revisao',
    label: 'Em análise',
    subtitle: 'Com pareceristas da PROENS',
    tone: 'primary',
  },
  {
    status: 'devolvido',
    label: 'Aguardando retorno do campus',
    subtitle: 'Devolutiva enviada · sem retorno',
    tone: 'warning',
  },
  {
    status: 'revisado',
    label: 'Revisados',
    singular: 'revisado',
    subtitle: 'Revisão concluída · SEI e publicação',
    tone: 'success',
  },
] as const satisfies readonly {
  status: ActiveStatus;
  label: string;
  singular?: string;
  subtitle: string;
  tone: StageTone;
}[];

/** `singular` names the stage after "Nenhum calendário", where the plural tab label does not fit. */
const closedStages = [
  { status: 'vigente', label: 'Vigentes', singular: 'vigente' },
  { status: 'arquivado', label: 'Arquivados', singular: 'arquivado' },
] as const satisfies readonly { status: ClosedStatus; label: string; singular: string }[];

const allQueueStatuses: readonly QueueStatus[] = [
  ...activeStages.map((stage) => stage.status),
  ...closedStages.map((stage) => stage.status),
];

function isClosedStatus(status: QueueStatus): status is ClosedStatus {
  return status === 'vigente' || status === 'arquivado';
}

/** The selected stage as the empty queue names it: "Nenhum calendário aguardando análise". */
function emptyStageLabel(status: QueueStatus) {
  if (isClosedStatus(status))
    return closedStages.find((stage) => stage.status === status)?.singular;
  const stage = activeStages.find((item) => item.status === status);
  return stage ? ('singular' in stage ? stage.singular : stage.label.toLowerCase()) : undefined;
}

function formatCount(entry: { count: number; more: boolean } | undefined) {
  if (!entry) return '—';
  return entry.more ? `${entry.count}+` : String(entry.count);
}

function sumCounts(entries: readonly ({ count: number; more: boolean } | undefined)[]) {
  if (entries.some((entry) => !entry)) return null;
  let total = 0;
  let more = false;
  for (const entry of entries) {
    if (!entry) continue;
    total += entry.count;
    if (entry.more) more = true;
  }
  return more ? `${total}+` : String(total);
}

export default function ReviewsPage() {
  const { info } = useAppSession();
  const route = useFeatureRoute();
  const campus = useSelectedCampus();
  const navigate = useNavigate();
  const searchText = useUrlSearchText();
  const search = route.busca.trim();

  // A situation the queue does not list, such as a draft, falls back to the default stage.
  const status: QueueStatus =
    allQueueStatuses.find((value) => value === route.situacao) ?? 'enviado';
  const mode: 'active' | 'closed' = isClosedStatus(status) ? 'closed' : 'active';

  // Preserve the raw URL filter immediately so queries, links and navigation never flash or drop
  // the selected reviewer while the `reviewers` option list is still loading.
  const responsavel: string | undefined =
    route.responsavel === info.user.id ? 'meus' : route.responsavel;

  const holderArg: string | undefined =
    responsavel === 'meus' ? 'mine' : responsavel === 'livres' ? 'none' : responsavel;

  const selectedReviewerId =
    holderArg && holderArg !== 'mine' && holderArg !== 'none' ? holderArg : undefined;

  const reviewers = useQuery(
    functions.reviews.reviewers,
    selectedReviewerId ? { selectedId: selectedReviewerId } : {},
  );
  const otherReviewers = (reviewers ?? []).filter((person) => person.id !== info.user.id);

  const filters = {
    campus: campus?.id,
    situacao: status === 'enviado' ? undefined : status,
    responsavel,
    busca: search || undefined,
  };

  const [error, setError] = useState('');
  const pagination = usePaginatedQuery(
    functions.reviews.reviewQueue,
    {
      status,
      ...(campus ? { campusId: campus.id } : {}),
      ...(holderArg ? { holder: holderArg } : {}),
      ...(search ? { search } : {}),
    } as const,
    { initialNumItems: 50 },
  );
  const listPagination = useSearchPagination(pagination, search);
  const counts = useQuery(functions.reviews.reviewQueueCounts, {
    ...(campus ? { campusId: campus.id } : {}),
    ...(holderArg ? { holder: holderArg } : {}),
  } as const);

  const activeTotal = sumCounts(activeStages.map((stage) => counts?.[stage.status]));
  const closedTotal = sumCounts(closedStages.map((stage) => counts?.[stage.status]));
  const hasFilters = Boolean(campus || responsavel || search);

  function selectStatus(next: QueueStatus) {
    setError('');
    void navigate({
      to: '/revisoes',
      search: {
        ...filters,
        situacao: next === 'enviado' ? undefined : next,
      },
      replace: true,
    });
  }

  function setResponsavel(value: string) {
    setError('');
    void navigate({
      to: '/revisoes',
      search: {
        ...filters,
        responsavel: value || undefined,
      },
      replace: true,
    });
  }

  function clearFilters() {
    setError('');
    searchText.reset();
    void navigate({
      to: '/revisoes',
      search: {
        situacao: status === 'enviado' ? undefined : status,
      },
      replace: true,
    });
  }

  const visibleTabs: readonly QueueStatus[] =
    mode === 'active'
      ? activeStages.map((stage) => stage.status)
      : closedStages.map((stage) => stage.status);

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const focused = (event.target as HTMLElement).id;
    const index = visibleTabs.findIndex((value) => `review-tab-${value}` === focused);
    if (index < 0) return;
    let next: QueueStatus | undefined;
    if (event.key === 'ArrowRight') next = visibleTabs[(index + 1) % visibleTabs.length];
    else if (event.key === 'ArrowLeft')
      next = visibleTabs[(index - 1 + visibleTabs.length) % visibleTabs.length];
    else if (event.key === 'Home') next = visibleTabs[0];
    else if (event.key === 'End') next = visibleTabs[visibleTabs.length - 1];
    if (!next) return;
    event.preventDefault();
    selectStatus(next);
    document.getElementById(`review-tab-${next}`)?.focus();
  }

  return (
    <section id="review-panel" className="page">
      <div className="panel review-queue-shell">
        <div className="review-mode-bar">
          <div className="review-mode-switch" role="group" aria-label="Escopo da fila">
            <button
              type="button"
              className="review-mode-button"
              aria-pressed={mode === 'active'}
              data-review-mode="active"
              onClick={() => {
                if (mode !== 'active') selectStatus('enviado');
              }}
            >
              Em tramitação
              {activeTotal !== null ? (
                <span className="review-mode-count">{activeTotal}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="review-mode-button"
              aria-pressed={mode === 'closed'}
              data-review-mode="closed"
              onClick={() => {
                if (mode !== 'closed') selectStatus('vigente');
              }}
            >
              Vigentes e arquivados
              {closedTotal !== null ? (
                <span className="review-mode-count">{closedTotal}</span>
              ) : null}
            </button>
          </div>
          <p className="review-queue-note">
            A revisão apoia o parecer; assinatura e tramitação ocorrem no SEI.
          </p>
        </div>

        {mode === 'active' ? (
          <div
            className="review-funnel"
            role="tablist"
            aria-label="Etapas da tramitação"
            onKeyDown={handleTabKeyDown}
          >
            {activeStages.map((stage) => {
              const selected = status === stage.status;
              const entry = counts?.[stage.status];
              return (
                <button
                  key={stage.status}
                  type="button"
                  role="tab"
                  id={`review-tab-${stage.status}`}
                  className="review-stage-card"
                  data-tone={stage.tone}
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-controls="review-queue-panel"
                  onClick={() => selectStatus(stage.status)}
                >
                  <span className="review-stage-top">
                    <span className="review-stage-label">{stage.label}</span>
                    <span className="review-stage-dot" aria-hidden="true" />
                  </span>
                  <strong className="review-stage-count" data-queue-count={stage.status}>
                    {formatCount(entry)}
                  </strong>
                  <span className="review-stage-sub">{stage.subtitle}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div
            className="ui-tabs review-tabs"
            role="tablist"
            aria-label="Situação dos calendários concluídos"
            onKeyDown={handleTabKeyDown}
          >
            {closedStages.map((stage) => {
              const selected = status === stage.status;
              const entry = counts?.[stage.status];
              return (
                <button
                  key={stage.status}
                  type="button"
                  role="tab"
                  id={`review-tab-${stage.status}`}
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-controls="review-queue-panel"
                  onClick={() => selectStatus(stage.status)}
                >
                  <span className="ui-tab-label" data-label={stage.label}>
                    {stage.label}
                  </span>
                  {entry ? (
                    <span className="review-tab-count" data-queue-count={stage.status}>
                      {formatCount(entry)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        <div id="review-queue-panel" role="tabpanel" aria-labelledby={`review-tab-${status}`}>
          <div className="review-filters-box">
            <div className="calendar-list-tools review-queue-tools">
              <label>
                Filtrar por parecerista
                <select
                  id="review-holder-filter"
                  value={responsavel ?? ''}
                  onChange={(event) => setResponsavel(event.target.value)}
                >
                  <option value="">Todos os pareceristas</option>
                  <option value="meus">Meus pareceres</option>
                  <option value="livres">Sem parecerista</option>
                  {otherReviewers.length > 0 ? (
                    <optgroup label="Pareceristas">
                      {otherReviewers.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </label>
              <CampusFilter
                campuses={info.campuses}
                value={campus?.id ?? ''}
                onChange={(id) => {
                  setError('');
                  void navigate({
                    to: '/revisoes',
                    search: { ...filters, campus: id || undefined },
                    replace: true,
                  });
                }}
              />
              <SearchField
                id="review-search"
                value={searchText.text}
                hint="Calendário, curso ou nº SEI"
                onChange={searchText.setText}
              />
            </div>

            <div className="review-quick-filters" role="group" aria-label="Atalhos de filtro">
              <button
                type="button"
                className="review-quick-chip"
                aria-pressed={responsavel === 'meus'}
                data-quick-filter="meus"
                onClick={() => setResponsavel(responsavel === 'meus' ? '' : 'meus')}
              >
                Somente meus pareceres
              </button>
              <button
                type="button"
                className="review-quick-chip"
                aria-pressed={responsavel === 'livres'}
                data-quick-filter="livres"
                onClick={() => setResponsavel(responsavel === 'livres' ? '' : 'livres')}
              >
                Sem parecerista
              </button>
              {hasFilters ? (
                <button
                  type="button"
                  className="review-quick-chip review-quick-chip--clear"
                  data-quick-filter="clear"
                  onClick={clearFilters}
                >
                  Limpar filtros
                </button>
              ) : null}
              {search ? (
                <span className="review-search-count-note">
                  Contadores das etapas consideram campus e parecerista (sem o texto da busca).
                </span>
              ) : null}
            </div>
          </div>

          <ReviewQueue
            items={pagination.results}
            filters={filters}
            userId={info.user.id}
            onError={setError}
          />
          <Pagination
            pagination={listPagination}
            label="Carregar mais calendários"
            loadingLabel="Carregando calendários para revisão…"
          />

          <div id="review-message" role="status" aria-live="polite">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {!pagination.results.length && listPagination.status === 'Exhausted' ? (
              <Notice tone="info">
                Nenhum calendário {emptyStageLabel(status)}
                {campus ? ' neste campus' : ''}
                {responsavel ? ' para este parecerista' : ''}
                {search ? ` para “${search}”` : ''} no momento.
              </Notice>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
