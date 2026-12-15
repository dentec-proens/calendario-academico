import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  ExternalLink,
  FileSpreadsheet,
  Pencil,
  Plus,
} from 'lucide-react';
import { editorUrl } from '#src/app/routes.ts';
import { statusLabels } from '#src/domain/calendar/lifecycle.ts';
import { modalityLabels } from '#src/domain/calendar/modalities.ts';
import type { Id } from '../../../convex/_generated/dataModel.js';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/Feedback.tsx';
import { TextField } from '../../components/ui/Field.tsx';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { PanelDialog, PanelHeader } from '../../components/ui/Panel.tsx';
import { PersonTag } from '../../components/ui/PersonTag.tsx';
import { institution } from '../../shared/convex/institution.ts';
import type { Notify } from '../../shared/convex/types.ts';
import { updatedLabel } from '../../shared/dates.ts';
import { FormActions } from '../../shared/forms/FormActions.tsx';
import { FormFeedback } from '../../shared/forms/FormFeedback.tsx';
import { SearchField } from '../../shared/forms/SearchField.tsx';
import { useDraftForm } from '../../shared/forms/useDraftForm.ts';
import {
  calendarBreakdownLabel,
  calendarStatusTone,
  campusCoverageOf,
  countByCoverage,
  coverageBadge,
  filterCampusOverview,
  type CampusCoverage,
  type CampusOverviewCalendar,
  type CampusOverviewData,
  type CampusOverviewItem,
} from './campus-coverage.ts';
import './campuses.css';

const coverageCards: readonly {
  key: '' | CampusCoverage;
  label: string;
  tone?: 'info' | 'success' | 'warning';
}[] = [
  { key: '', label: 'Todos os campi' },
  { key: 'sem-envio', label: 'Sem envio' },
  { key: 'em-tramitacao', label: 'Em tramitação', tone: 'info' },
  { key: 'vigente', label: 'Vigentes', tone: 'success' },
  { key: 'manual', label: 'Fluxo manual · SEI', tone: 'warning' },
];

function calendarCountLabel(count: number) {
  if (count === 0) return 'Nenhum calendário';
  return count === 1 ? '1 calendário' : `${count} calendários`;
}

function CampusSeiCell({
  campus,
  canEditSei,
  onEditSei,
}: {
  campus: CampusOverviewItem;
  canEditSei: boolean;
  onEditSei: () => void;
}) {
  return (
    <div className="campus-cell-stack">
      {campus.seiProcess ? (
        <span className="campus-sei-number">SEI nº {campus.seiProcess}</span>
      ) : (
        <small>Não informado</small>
      )}
      {canEditSei ? (
        <button
          type="button"
          className="campus-sei-edit"
          data-edit-campus-sei={campus.id}
          aria-label={
            campus.seiProcess
              ? `Editar processo SEI de ${campus.name}`
              : `Informar processo SEI de ${campus.name}`
          }
          onClick={onEditSei}
        >
          {campus.seiProcess ? (
            <>
              <Pencil size={13} aria-hidden="true" />
              Editar SEI
            </>
          ) : (
            <>
              <Plus size={13} aria-hidden="true" />
              Informar SEI
            </>
          )}
        </button>
      ) : null}
    </div>
  );
}

function CampusAssigneeCell({ campus, userId }: { campus: CampusOverviewItem; userId: string }) {
  const nonDraft = campus.calendars.filter((calendar) => calendar.status !== 'rascunho');
  if (campus.manualFlow && nonDraft.length === 0) {
    return <small>Tramitação no SEI</small>;
  }
  if (!campus.calendars.length) {
    return <small>—</small>;
  }
  if (campus.calendars.length === 1) {
    const [calendar] = campus.calendars;
    if (calendar.status === 'rascunho') return <small>Ainda em rascunho</small>;
    return (
      <PersonTag
        name={calendar.assignee?.name}
        personId={calendar.assignee?.id}
        isSelf={calendar.assignee?.id === userId}
        emptyTone="warning"
      />
    );
  }
  if (!nonDraft.length) return <small>Apenas rascunhos</small>;
  const uniqueAssignees = new Map<string, NonNullable<CampusOverviewCalendar['assignee']>>();
  for (const calendar of nonDraft) {
    if (calendar.assignee) uniqueAssignees.set(calendar.assignee.id, calendar.assignee);
  }
  const unassignedCount = nonDraft.filter((calendar) => !calendar.assignee).length;
  return (
    <div className="ui-person-list">
      {[...uniqueAssignees.values()].map((person) => (
        <PersonTag
          key={person.id}
          name={person.name}
          personId={person.id}
          isSelf={person.id === userId}
        />
      ))}
      {unassignedCount > 0 ? (
        <PersonTag
          name={null}
          emptyTone="warning"
          emptyLabel={
            unassignedCount === 1
              ? '1 calendário sem parecerista'
              : `${unassignedCount} calendários sem parecerista`
          }
        />
      ) : null}
    </div>
  );
}

function CampusSeiDialog({
  campus,
  year,
  onClose,
  notify,
}: {
  campus: CampusOverviewItem;
  year: number;
  onClose: () => void;
  notify: Notify;
}) {
  const saved = {
    seiProcess: campus.seiProcess ?? '',
    expected: campus.seiProcess ?? '',
  };
  const { form, values, dirty, pending, error, submit } = useDraftForm({
    defaultValues: saved,
    nonEditingFields: ['expected'],
    onSubmit: async ({ expected, seiProcess }, { isCurrent }) => {
      const result = await institution.setCampusSei({
        campusId: campus.id as Id<'campuses'>,
        year,
        expected,
        seiProcess,
      });
      if (!isCurrent()) return;
      notify(
        result.seiProcess
          ? `Processo SEI de ${campus.name} (${year}) atualizado.`
          : `Processo SEI de ${campus.name} (${year}) removido.`,
      );
      onClose();
    },
  });

  return (
    <PanelDialog
      id="campus-sei-dialog"
      className="ui-panel-dialog--side"
      open
      aria-labelledby="campus-sei-title"
      onClose={onClose}
      returnFocus={() =>
        document.querySelector<HTMLElement>(`[data-edit-campus-sei="${campus.id}"]`)
      }
    >
      <PanelHeader
        title={`Processo SEI · ${campus.name}`}
        titleId="campus-sei-title"
        closeId="campus-sei-close"
        onClose={onClose}
      />
      <form id="campus-sei-form" onSubmit={submit}>
        <p className="help">
          Processo único do campus para o ano de {year}, compartilhado por todos os calendários
          deste campus no sistema e também pelo acompanhamento manual no SEI.
        </p>
        <fieldset className="form-fields" disabled={pending}>
          <TextField
            id="campus-sei-input"
            name="seiProcess"
            label={
              campus.hasPublished ? (
                'Processo SEI nº'
              ) : (
                <>
                  Processo SEI nº <span className="field-optional">(opcional)</span>
                </>
              )
            }
            description="Formato 00000.000000/0000-00."
            required={campus.hasPublished}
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
    </PanelDialog>
  );
}

function ManualFlowDialog({
  campus,
  year,
  onClose,
  notify,
}: {
  campus: CampusOverviewItem;
  year: number;
  onClose: () => void;
  notify: Notify;
}) {
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const initial = {
    note: campus.manualFlow?.note ?? '',
  };
  const { form, values, pending, error, submit } = useDraftForm({
    defaultValues: initial,
    onSubmit: async (value, { isCurrent }) => {
      setClearError('');
      await institution.setCampusManualFlow({
        campusId: campus.id as Id<'campuses'>,
        year,
        manual: true,
        note: value.note,
      });
      if (!isCurrent()) return;
      notify(
        campus.manualFlow
          ? `Fluxo manual de ${campus.name} atualizado.`
          : `${campus.name} marcado como fluxo manual (${year}).`,
      );
      onClose();
    },
  });

  async function handleClear() {
    setClearError('');
    setClearing(true);
    try {
      await institution.setCampusManualFlow({
        campusId: campus.id as Id<'campuses'>,
        year,
        manual: false,
      });
      if (!mounted.current) return;
      notify(`${campus.name} voltou para o acompanhamento pelo sistema (${year}).`);
      onClose();
    } catch (cause) {
      if (!mounted.current) return;
      setClearError(cause instanceof Error ? cause.message : 'Não foi possível atualizar o fluxo.');
    } finally {
      if (mounted.current) setClearing(false);
    }
  }

  const busy = pending || clearing;

  return (
    <PanelDialog
      id="campus-manual-flow-dialog"
      className="ui-panel-dialog--side"
      open
      aria-labelledby="campus-manual-flow-title"
      onClose={onClose}
      returnFocus={() => document.querySelector<HTMLElement>(`[data-manual-flow="${campus.id}"]`)}
    >
      <PanelHeader
        title={`Fluxo manual · ${campus.name}`}
        titleId="campus-manual-flow-title"
        closeId="campus-manual-flow-close"
        onClose={onClose}
      />
      <form id="campus-manual-flow-form" onSubmit={submit}>
        <p className="help">
          Registro gerencial para o ano de {year}: indica que o campus optou por tramitar o
          calendário 100% pelo SEI, fora do fluxo do sistema. Não bloqueia o acesso do campus nem
          altera o processo SEI registrado.
        </p>
        <fieldset className="form-fields" disabled={busy}>
          <TextField
            id="manual-flow-note"
            name="note"
            label={
              <>
                Observação <span className="field-optional">(opcional)</span>
              </>
            }
            description="Ex.: encaminhado direto no SEI pela direção de ensino."
            maxLength={240}
            value={values.note}
            onValueChange={(value) => form.setFieldValue('note', String(value))}
          />
          <FormActions>
            <Button type="submit" pending={pending} loadingLabel="Salvando…">
              {campus.manualFlow ? 'Salvar fluxo manual' : 'Marcar fluxo manual'}
            </Button>
            {campus.manualFlow ? (
              <Button
                type="button"
                variant="secondary"
                pending={clearing}
                loadingLabel="Removendo…"
                onClick={() => void handleClear()}
              >
                Retomar fluxo no sistema
              </Button>
            ) : null}
          </FormActions>
        </fieldset>
        <FormFeedback error={error || clearError} />
      </form>
    </PanelDialog>
  );
}

export default function CampusesPanel({
  overview,
  year,
  availableYears,
  coverage,
  search,
  userId,
  canEditCalendars,
  canManageFlow,
  onYearChange,
  onCoverageChange,
  onSearchChange,
  notify,
}: {
  overview: CampusOverviewData | undefined;
  year: number;
  availableYears: readonly number[];
  coverage?: CampusCoverage;
  search: string;
  userId: string;
  canEditCalendars: boolean;
  canManageFlow: boolean;
  onYearChange: (year: number) => void;
  onCoverageChange: (coverage: CampusCoverage | undefined) => void;
  onSearchChange: (value: string) => void;
  notify: Notify;
}) {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [editingFlowCampusId, setEditingFlowCampusId] = useState<string | null>(null);
  const [editingSeiCampusId, setEditingSeiCampusId] = useState<string | null>(null);

  if (!overview) {
    return (
      <section id="campuses" className="page">
        <div className="panel">
          <LoadingIndicator label="Carregando situação dos campi…" />
        </div>
      </section>
    );
  }

  const counts = countByCoverage(overview.campuses);
  const visible = filterCampusOverview(overview.campuses, { coverage, search });
  const expandableIds = visible
    .filter((campus) => campus.calendars.length > 1)
    .map((campus) => campus.id);
  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expandedIds.has(id));
  const editingFlowCampus = editingFlowCampusId
    ? (overview.campuses.find((campus) => campus.id === editingFlowCampusId) ?? null)
    : null;
  const editingSeiCampus = editingSeiCampusId
    ? (overview.campuses.find((campus) => campus.id === editingSeiCampusId) ?? null)
    : null;

  function toggleExpanded(id: string) {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleExpandAll() {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(expandableIds));
    }
  }

  return (
    <section id="campuses" className="page">
      <div className="panel campus-overview-shell">
        <div
          className="campus-coverage-summary"
          role="group"
          aria-label={`Resumo de cobertura dos campi em ${year}`}
        >
          {coverageCards.map((card) => {
            const active = (coverage ?? '') === card.key;
            const count = card.key === '' ? counts.total : counts[card.key];
            return (
              <button
                key={card.key || 'all'}
                type="button"
                className="campus-coverage-card"
                data-coverage-filter={card.key || 'all'}
                data-tone={card.tone}
                aria-pressed={active}
                onClick={() => onCoverageChange(card.key || undefined)}
              >
                <span className="campus-coverage-label">{card.label}</span>
                <strong className="campus-coverage-count">{count}</strong>
              </button>
            );
          })}
        </div>

        <div className="campus-overview-tools">
          <label>
            Ano de referência
            <select
              id="campus-year-filter"
              value={String(year)}
              onChange={(event) => onYearChange(Number(event.target.value))}
            >
              {availableYears.map((item) => (
                <option key={item} value={String(item)}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <SearchField
            id="campus-search"
            value={search}
            hint="Campus, calendário, nº SEI ou parecerista"
            onChange={onSearchChange}
          />
        </div>

        {visible.length === 0 ? (
          <Notice tone="info">Nenhum campus encontrado para os filtros selecionados.</Notice>
        ) : (
          <div className="campus-table-wrap">
            <div className="campus-table-toolbar">
              <span className="campus-table-summary">
                {visible.length === overview.campuses.length
                  ? visible.length === 1
                    ? '1 campus'
                    : `${visible.length} campi`
                  : `${visible.length} de ${overview.campuses.length} campi`}
                {expandableIds.length > 0
                  ? ` · ${expandableIds.length} com vários calendários`
                  : ''}
              </span>
              {expandableIds.length > 0 ? (
                <button
                  type="button"
                  className="campus-table-expand-all"
                  aria-expanded={allExpanded}
                  data-expand-all
                  onClick={toggleExpandAll}
                >
                  {allExpanded ? (
                    <>
                      <ChevronsDownUp size={16} aria-hidden="true" />
                      Recolher todos
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown size={16} aria-hidden="true" />
                      Expandir todos
                    </>
                  )}
                </button>
              ) : null}
            </div>
            <table id="campus-list" className="campus-table">
              <thead>
                <tr>
                  <th scope="col">Campus</th>
                  <th scope="col">Situação ({year})</th>
                  <th scope="col">Processo SEI</th>
                  <th scope="col">Parecerista</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((campus) => {
                  const badge = coverageBadge(campus);
                  const coverageKey = campusCoverageOf(campus);
                  const expandable = campus.calendars.length > 1;
                  const expanded = expandable && expandedIds.has(campus.id);
                  const breakdown = calendarBreakdownLabel(campus.calendars, {
                    manual: Boolean(campus.manualFlow),
                  });
                  const canEditSei = canManageFlow || !campus.hasPublished;
                  const singleReviewable =
                    campus.calendars.length === 1 && campus.calendars[0].status !== 'rascunho'
                      ? campus.calendars[0]
                      : null;

                  return (
                    <Fragment key={campus.id}>
                      <tr
                        className="campus-row"
                        data-campus-row={campus.id}
                        data-coverage={coverageKey}
                      >
                        <td data-label="Campus">
                          <div className="campus-name-info">
                            <strong>{campus.name}</strong>
                            {expandable ? (
                              <button
                                type="button"
                                className="campus-expand-toggle"
                                aria-expanded={expanded}
                                aria-controls={`campus-subrow-${campus.id}`}
                                aria-label={
                                  expanded
                                    ? `Recolher ${calendarCountLabel(campus.calendars.length)} de ${campus.name}`
                                    : `Expandir ${calendarCountLabel(campus.calendars.length)} de ${campus.name}`
                                }
                                data-expand-campus={campus.id}
                                onClick={() => toggleExpanded(campus.id)}
                              >
                                {expanded ? (
                                  <ChevronDown size={15} aria-hidden="true" />
                                ) : (
                                  <ChevronRight size={15} aria-hidden="true" />
                                )}
                                <span>{calendarCountLabel(campus.calendars.length)}</span>
                              </button>
                            ) : (
                              <small>{calendarCountLabel(campus.calendars.length)}</small>
                            )}
                          </div>
                        </td>
                        <td data-label={`Situação (${year})`}>
                          <div className="campus-cell-stack">
                            <div>
                              <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                            </div>
                            {breakdown ? <small>{breakdown}</small> : null}
                            {campus.manualFlow?.note ? (
                              <small>{campus.manualFlow.note}</small>
                            ) : null}
                            {campus.manualFlow ? (
                              <small>
                                Marcado por {campus.manualFlow.updatedByName} em{' '}
                                {updatedLabel(campus.manualFlow.updatedAt)}
                              </small>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Processo SEI">
                          <CampusSeiCell
                            campus={campus}
                            canEditSei={canEditSei}
                            onEditSei={() => setEditingSeiCampusId(campus.id)}
                          />
                        </td>
                        <td data-label="Parecerista">
                          <CampusAssigneeCell campus={campus} userId={userId} />
                        </td>
                        <td data-label="Ações">
                          <div className="campus-row-actions">
                            {singleReviewable ? (
                              <Link
                                to="/revisoes/$calendarId"
                                params={{ calendarId: singleReviewable.id }}
                                className="ui-button ui-button--secondary"
                                data-open-campus-review={campus.id}
                              >
                                <ClipboardCheck size={16} aria-hidden="true" />
                                Ver parecer
                              </Link>
                            ) : canEditCalendars ? (
                              <Link
                                to="/calendarios"
                                search={{ campus: campus.id, ano: String(year) }}
                                className="ui-button ui-button--secondary"
                                data-campus={campus.id}
                              >
                                <CalendarDays size={16} aria-hidden="true" />
                                Ver calendários
                              </Link>
                            ) : campus.calendars.some((item) => item.status !== 'rascunho') ? (
                              <Link
                                to="/revisoes"
                                search={{ campus: campus.id }}
                                className="ui-button ui-button--secondary"
                                data-campus={campus.id}
                              >
                                <ClipboardCheck size={16} aria-hidden="true" />
                                Ver revisões
                              </Link>
                            ) : null}
                            {canManageFlow ? (
                              <Button
                                type="button"
                                variant="secondary"
                                data-manual-flow={campus.id}
                                onClick={() => setEditingFlowCampusId(campus.id)}
                              >
                                <FileSpreadsheet size={16} aria-hidden="true" />
                                {campus.manualFlow ? 'Editar fluxo manual' : 'Fluxo manual'}
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {expanded ? (
                        <tr
                          id={`campus-subrow-${campus.id}`}
                          className="campus-subrow"
                          data-campus-subrow={campus.id}
                        >
                          <td colSpan={5}>
                            <div className="campus-subtable">
                              {campus.calendars.map((calendar) => (
                                <div
                                  key={calendar.id}
                                  className="campus-subitem"
                                  data-campus-calendar={calendar.id}
                                >
                                  <div className="campus-subitem-title">
                                    <strong>{calendar.name}</strong>
                                    <small>
                                      {calendar.offerKinds
                                        .map((kind) => modalityLabels[kind] || kind)
                                        .join(' + ')}
                                    </small>
                                  </div>
                                  <div>
                                    <StatusBadge tone={calendarStatusTone(calendar.status)}>
                                      {statusLabels[calendar.status]}
                                    </StatusBadge>
                                  </div>
                                  <div>
                                    {calendar.status === 'rascunho' ? (
                                      <small>Em rascunho</small>
                                    ) : (
                                      <PersonTag
                                        name={calendar.assignee?.name}
                                        personId={calendar.assignee?.id}
                                        isSelf={calendar.assignee?.id === userId}
                                        emptyTone="warning"
                                      />
                                    )}
                                  </div>
                                  <div className="campus-subitem-links">
                                    {calendar.status !== 'rascunho' ? (
                                      <Link
                                        to="/revisoes/$calendarId"
                                        params={{ calendarId: calendar.id }}
                                        className="campus-inline-link"
                                      >
                                        <ClipboardCheck size={15} aria-hidden="true" />
                                        Parecer
                                      </Link>
                                    ) : null}
                                    <a
                                      href={editorUrl(calendar.id, 'calendar')}
                                      target="_blank"
                                      rel="noopener"
                                      className="campus-inline-link"
                                    >
                                      <ExternalLink size={15} aria-hidden="true" />
                                      Calendário
                                    </a>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingSeiCampus ? (
        <CampusSeiDialog
          campus={editingSeiCampus}
          year={year}
          onClose={() => setEditingSeiCampusId(null)}
          notify={notify}
        />
      ) : null}

      {editingFlowCampus && canManageFlow ? (
        <ManualFlowDialog
          campus={editingFlowCampus}
          year={year}
          onClose={() => setEditingFlowCampusId(null)}
          notify={notify}
        />
      ) : null}
    </section>
  );
}
