import OfferName from './OfferName.tsx';
import { EditorErrorBoundary } from './EditorErrorBoundary.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Eye, Copy, History } from 'lucide-react';
import LifecycleActions, { CalendarStatusBadge } from '../lifecycle/LifecycleActions.tsx';
import { ReturnNote } from '../lifecycle/ReturnNote.tsx';
import {
  ReturnComparison,
  diffSummary,
  useReturnComparison,
} from '../lifecycle/SubmissionComparison.tsx';
import type { DiffSide } from '#src/domain/calendar/diff.ts';
import { BackLink } from '../../components/ui/BackLink.tsx';
import { activityPlan } from '#src/domain/calendar/activities/plan.ts';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { CalendarEditorProvider, useCalendarEditor } from './session/CalendarEditorProvider.tsx';
import { EventEditorProvider, useEventEditor } from './events/EventEditorProvider.tsx';
import EditorNotices, { usePageNotices } from './EditorNotices.tsx';
import EventPanel, { useEventPanelOpen } from './events/EventPanel.tsx';
import NewEventButton from './events/NewEventButton.tsx';
import { SectionActionsProvider } from './section-actions.tsx';
import { CalendarExportProvider } from './export/CalendarExportProvider.tsx';
import { confirmAction } from '../../components/confirmation.ts';
import { editorSections } from '#src/app/routes.ts';
import {
  editorPages,
  editorSteps,
  editorNavigation,
  unappliedFormSection,
  continueLabel,
  criterionDestination,
  stepIssueCounts,
} from './editor-steps.ts';
import { offerIds } from '#src/domain/calendar/offers.ts';
import { groupPendencies } from '#src/domain/calendar/pendencies.ts';
import { contentIssues } from '#src/domain/calendar/readiness.ts';
import EditorSteps from './EditorSteps.tsx';
import TeachingDaySummary from './TeachingDaySummary.tsx';
import BaseChangesNotice from './BaseChangesNotice.tsx';
import { useCalendarSummaryTool } from '../../shared/integrations/webmcp.ts';
import './calendar-editor.css';
import { useAppSession, useSessionState } from '../../app/session.tsx';
import { usePortalUpdate } from '../../app/updates/UpdateProvider.tsx';
import { scrollIntoView, trackScrollInset } from '../../scroll.ts';
import { useFormDrafts } from '../../shared/forms/drafts.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { IdentityPanelProvider, IdentitySummary } from './identity/CalendarIdentity.tsx';
import { NamePanelProvider, RenameAction } from './identity/CalendarName.tsx';
import { AppBar } from '../../app/AppBar.tsx';
import { SeiProcess } from '../lifecycle/SeiProcess.tsx';
import { missingCoursesIssue } from '#src/domain/calendar/identity.ts';
import { missingLabelIssue } from '#src/domain/calendar/label.ts';

function EditorFrame() {
  const {
    record,
    state,
    dirty,
    unapplied,
    unappliedForms,
    status,
    error,
    errorCode,
    remote,
    connected,
    baseEvents,
    session,
    evaluation,
    readOnly,
    locked,
    foreign,
    rulesOutdated,
    role,
    notify,
    formEpoch,
    undoable,
  } = useCalendarEditor();
  const portalUpdate = usePortalUpdate();
  const { context, resume, open: eventEditorOpen } = useEventEditor();
  const { message } = useSessionState();
  const pageNotices = usePageNotices(message, undoable, useEventPanelOpen());
  const { permissions } = useAppSession();
  // Submitting, withdrawing and the other transitions belong to the calendar's own campus.
  const acts = permissions.editCalendars && !foreign;
  const currentContent = useMemo<DiffSide>(
    () => ({
      state,
      institutionalSnapshot: baseEvents,
      catalogueRevision: record.currentCatalogueRevision,
    }),
    [state, baseEvents, record.currentCatalogueRevision],
  );
  const returned = record.status === 'devolvido' ? record.lastReturn : null;
  const sinceReturn = useReturnComparison(
    record.id,
    returned?.submissionId,
    returned ? currentContent : null,
  );
  const navigate = useNavigate();
  const drafts = useFormDrafts();
  const pathname = useRouterState({ select: (router) => router.matches.at(-1)?.pathname });
  const hash = useRouterState({ select: (router) => router.location.hash });
  const feedback = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [sectionActions, setSectionActions] = useState<HTMLDivElement | null>(null);
  const previousPath = useRef(pathname);
  useCalendarSummaryTool(state, evaluation, !dirty);
  useEffect(() => {
    document.body.classList.add('calendar-editor');
    return () => document.body.classList.remove('calendar-editor');
  }, []);
  // The editor sits outside the workspace layout, which names the tab for every other page.
  useEffect(() => {
    document.title = `${record.name} · PROENS`;
  }, [record.name]);
  useEffect(() => {
    if (feedback.current) return trackScrollInset(feedback.current);
  }, []);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    // The assessment block (or its event panel) owns focus for this explicit destination.
    if (pathname?.endsWith('/periodos') && hash === 'assessment-area') {
      previousPath.current = pathname;
      return;
    }
    const originFocus = document.activeElement;
    const frame = requestAnimationFrame(() => {
      previousPath.current = pathname;
      // A step that already placed focus, as a form opened by a link does, keeps it.
      const active = document.activeElement;
      if (active !== originFocus && active !== document.body) return;
      heading.current?.focus({ preventScroll: true });
      scrollIntoView(heading.current, { block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);
  const currentSection =
    (Object.keys(editorSections) as (keyof typeof editorSections)[]).find((key) =>
      pathname?.endsWith('/' + editorSections[key]),
    ) || 'edit';
  const {
    current,
    active: activeStep,
    stepIndex,
    previous,
    next,
  } = editorNavigation(currentSection);
  const unappliedPages = [
    ...new Set(
      unappliedForms.flatMap((formId) => {
        const section = unappliedFormSection(formId);
        return section ? [editorNavigation(section).current] : [];
      }),
    ),
  ];
  const needsAttention =
    !connected ||
    Boolean(error || remote || unapplied) ||
    status === 'error' ||
    status === 'blocked';
  const editorClean =
    !dirty && !unapplied && (status === 'idle' || status === 'saved') && !error && !remote;
  const canRefreshNow = editorClean && portalUpdate.canUpdate;
  // A change from another session or a lost connection needs attention even in read-only mode.
  const autosaveTone =
    !readOnly && (error || status === 'error' || status === 'blocked')
      ? 'danger'
      : !connected || remote
        ? 'warning'
        : 'info';
  const pendencies = useMemo(
    () => groupPendencies(contentIssues(state, baseEvents), state),
    [state, baseEvents],
  );
  const stepCounts = useMemo(() => stepIssueCounts(pendencies), [pendencies]);
  // The criteria of a return are resolved here, where the form in progress stays with the session.
  const criterionLink = (
    criterionId: string,
    title: string,
    kind: 'adjustment' | 'clarification' = 'adjustment',
  ) => {
    const destination = criterionDestination(activityPlan(state), criterionId);
    const label = kind === 'adjustment' ? 'Corrigir' : 'Conferir';
    return destination ? (
      <Link
        className="ui-button ui-button--secondary"
        to={destination.to}
        params={{ calendarId: record.id }}
        search={(previous: Record<string, unknown>) => ({ ...previous, ...destination.search })}
        hashScrollIntoView={false}
      >
        {label}
        <span className="visually-hidden"> {title}</span>
      </Link>
    ) : null;
  };
  // A missing label or missing courses count as more pending items, in the header as in the steps.
  const identityIssues = [
    ...(record.label?.trim() ? [] : [missingLabelIssue]),
    ...(record.courses ? [] : [missingCoursesIssue]),
  ];
  const issueCount = pendencies.length + identityIssues.length;
  // The backend refuses these submissions too; saying why beats an error after confirming.
  const submitUnavailable = !connected
    ? 'Sem conexão. O envio volta a ficar disponível quando a conexão for restabelecida.'
    : remote
      ? 'O calendário mudou em outra sessão. Reabra-o antes de enviar.'
      : status === 'error' || status === 'blocked'
        ? 'Resolva o salvamento das alterações antes de enviar.'
        : identityIssues.length && !pendencies.length
          ? identityIssues.join(' ')
          : issueCount
            ? // The same total as the steps; the label and the courses, when missing, are named.
              [
                `Corrija ${issueCount === 1 ? 'a pendência' : `as ${issueCount} pendências`} antes de enviar.`,
                ...identityIssues,
              ].join(' ')
            : undefined;
  // Shared by the header and by the review step's footer, which repeats only the submission.
  const lifecycle = {
    calendar: record,
    role,
    notify,
    submitSummary: returned ? diffSummary(sinceReturn) : undefined,
    unavailable: submitUnavailable ? { submit: submitUnavailable } : undefined,
    prepare: async () => {
      if (session.getSnapshot().unapplied)
        throw new Error('Aplique ou descarte os campos em edição antes de enviar.');
      return session.prepareSubmission();
    },
  };
  // The bar says how the save goes; what goes wrong with it is the notice's to say, and so is
  // what waits to be included, once there is nothing left to save.
  const saveFailing =
    readOnly || !connected || Boolean(error) || status === 'error' || status === 'blocked';
  const saveLabel =
    saveFailing || ((unapplied || remote) && (status === 'idle' || status === 'saved'))
      ? ''
      : {
          idle: '',
          scheduled: 'Alterações ainda não salvas',
          saving: 'Salvando…',
          pending: 'Alterações ainda não salvas',
          saved: 'Alterações salvas',
          blocked: '',
          error: '',
        }[status];
  return (
    <div className="calendar-editor-content">
      <AppBar region="skip">
        <a className="skip-navigation" href="#editor-section-title">
          Ir para o conteúdo
        </a>
      </AppBar>
      <AppBar region="title">
        {permissions.editCalendars ? (
          <BackLink
            to="/calendarios"
            // Another campus's calendar returns to that campus's list.
            search={foreign ? { campus: record.campusId } : {}}
          >
            Calendários
          </BackLink>
        ) : (
          <BackLink to="/revisoes/$calendarId" params={{ calendarId: record.id }}>
            Revisões e pareceres
          </BackLink>
        )}
      </AppBar>
      {/*
       * The bar of the window is the bar of the calendar: which one, in which situation and how
       * its save goes, in reach wherever the step has scrolled to.
       */}
      <AppBar>
        <div className="bar-identity">
          <p id="record-name" className="bar-identity__name" title={record.name}>
            {record.name}
          </p>
          <CalendarStatusBadge status={record.status} />
        </div>
        <p
          id="autosave-status"
          className="editor-save-state"
          role="status"
          aria-live="polite"
          data-state={status}
        >
          {saveLabel === 'Alterações salvas' && <Check aria-hidden="true" size={14} />}
          {saveLabel}
        </p>
      </AppBar>
      <AppBar region="actions">
        <Link
          className="ui-button ui-button--secondary"
          to={editorPages.calendar.path}
          params={{ calendarId: record.id }}
          search={(previous) => previous}
          data-view="calendar"
          title={editorPages.calendar.title}
        >
          <Eye aria-hidden="true" size={18} /> Visualizar
        </Link>
        {acts ? (
          <LifecycleActions
            className="editor-lifecycle"
            visibleReasons={false}
            formsIn="dialog"
            {...lifecycle}
          />
        ) : null}
      </AppBar>
      {/* The title of the page, for who arrives and for who cannot see the bar. */}
      <h1 id="record-title" className="visually-hidden" tabIndex={-1}>
        {record.name}
      </h1>
      <div id="record-heading" className="editor-meta">
        <RenameAction />
        <SeiProcess
          calendarId={record.id}
          status={record.status}
          seiProcess={record.seiProcess}
          foreign={foreign}
        />
        {record.supersededByName ? <span>Substituído por {record.supersededByName}</span> : null}
        <ul
          id="selected-modalities"
          className="editor-offer-list"
          aria-label="Formas de oferta e níveis"
        >
          {offerIds(state).map((item) => (
            <li key={item}>
              <OfferName state={state} id={item} />
            </li>
          ))}
        </ul>
        <IdentitySummary />
        {/* Rarely needed, so it sits with the record's data; it stays with the own campus. */}
        {foreign ? null : (
          <Link
            className="editor-inline-action"
            to={editorPages.operations.path}
            params={{ calendarId: record.id }}
            search={(previous) => previous}
            aria-label="Histórico do calendário"
            title="Consulte as operações registradas neste calendário e quem as fez."
          >
            <History aria-hidden="true" size={14} /> Histórico
          </Link>
        )}
      </div>
      {locked && acts ? (
        <p className="help" id="editor-locked">
          {record.status === 'vigente'
            ? 'Calendário publicado. Para alterá-lo, crie uma nova versão na lista de calendários.'
            : record.status === 'enviado'
              ? 'Calendário enviado para análise. Recolha o envio para voltar a editar.'
              : 'Calendário em análise ou concluído: a edição volta após uma devolução.'}
        </p>
      ) : null}
      {returned ? (
        <>
          <ReturnNote lastReturn={returned} criterionLink={criterionLink} />
          <ReturnComparison
            calendarId={record.id}
            returnedSubmissionId={returned.submissionId}
            diff={sinceReturn}
          />
        </>
      ) : record.status === 'rascunho' && record.lastReturn ? (
        <ReturnNote lastReturn={record.lastReturn} criterionLink={criterionLink} />
      ) : null}
      <div className="editor-feedback" ref={feedback}>
        <div id="message" role="status" aria-live="polite">
          <EditorNotices
            message={pageNotices.message}
            undoable={pageNotices.undoable}
            // The step's title keeps the place.
            onUndone={() => heading.current?.focus({ preventScroll: true })}
          />
        </div>
        <Notice
          className="autosave-panel"
          tone={autosaveTone}
          aria-label="Salvamento do calendário"
          hidden={!needsAttention && !readOnly}
        >
          <p
            id="autosave-notice"
            role="status"
            aria-live="polite"
            hidden={!readOnly && connected && !error && status !== 'error' && status !== 'blocked'}
          >
            {foreign
              ? `Calendário de outro campus (${record.campusName}), aberto somente para consulta.`
              : readOnly
                ? 'Consulta em modo somente leitura.'
                : !connected
                  ? 'Conexão interrompida. Mantenha a página aberta até confirmar o salvamento.'
                  : error ||
                    (status === 'blocked'
                      ? 'Salvamento bloqueado. Confira o conflito.'
                      : 'Não foi possível salvar.')}
          </p>
          {!readOnly && (status === 'error' || status === 'blocked') && (
            <div className="actions">
              {status === 'error' && (
                <button
                  id="server-save"
                  type="button"
                  className="secondary"
                  onClick={() => {
                    void session.retry();
                  }}
                >
                  Tentar novamente
                </button>
              )}
              {status === 'blocked' &&
                !remote &&
                (errorCode === 'VERSION_CONFLICT' || errorCode === 'STATUS_LOCKED') && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      void confirmAction({
                        title: 'Recarregar calendário atualizado?',
                        description:
                          'As alterações aplicadas nesta aba não puderam ser salvas por causa do conflito acima.',
                        consequence:
                          'Os campos não aplicados e as alterações feitas depois do último salvamento confirmado serão descartados. O que já foi salvo anteriormente permanece no calendário.',
                        confirmLabel: 'Recarregar calendário',
                        intent: 'warning',
                        onConfirm: async () => {
                          session.abandon();
                          drafts?.clearScope(`calendar:${record.id}:`);
                        },
                      }).then((confirmed) => {
                        if (confirmed) window.location.reload();
                      });
                    }}
                  >
                    Recarregar calendário
                  </button>
                )}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void confirmAction({
                    title: 'Sair sem salvar as alterações locais?',
                    description:
                      'As alterações aplicadas nesta aba ainda não foram salvas no servidor.',
                    consequence:
                      'Os campos não aplicados e as alterações feitas depois do último salvamento confirmado serão descartados. O que já foi salvo anteriormente permanece no calendário.',
                    confirmLabel: 'Sair sem salvar',
                    intent: 'warning',
                    onConfirm: async () => {
                      session.abandon();
                      drafts?.clearScope(`calendar:${record.id}:`);
                      await navigate({ to: '/calendarios' });
                    },
                  });
                }}
              >
                Sair sem salvar
              </button>
            </div>
          )}
          <p id="unapplied-status" className="help" role="status" hidden={!unapplied}>
            {unappliedPages.length
              ? `Há alterações ainda não incluídas em ${unappliedPages.map((page) => page.title).join(', ')}.`
              : 'Há alterações ainda não incluídas no calendário.'}{' '}
            Conclua o formulário ou descarte as alterações.{' '}
            {unappliedPages
              .filter((page) => page.section !== currentSection)
              .map((page) => (
                <Link
                  key={page.section}
                  to={page.path}
                  params={{ calendarId: record.id }}
                  search={(previous) => previous}
                >
                  Ir para {page.title}
                </Link>
              ))}
          </p>
          {remote && (
            <p id="editor-remote-change">
              O calendário ou a base mudou em outra sessão. Suas alterações foram preservadas.
              Confira os campos antes de reabrir.
            </p>
          )}
          {remote && (
            <button
              type="button"
              onClick={() => {
                void confirmAction({
                  title: 'Reabrir calendário atualizado?',
                  description: 'Confira as alterações aplicadas antes de continuar.',
                  consequence: 'Os campos não aplicados e as alterações locais serão descartados.',
                  confirmLabel: 'Reabrir calendário',
                  intent: 'warning',
                  onConfirm: async () => {
                    if (session.getSnapshot().status === 'saving') await session.flush();
                    drafts?.clearScope(`calendar:${record.id}:`);
                    session.reopenRemote();
                  },
                });
              }}
            >
              Reabrir calendário atualizado
            </button>
          )}
        </Notice>
        <TeachingDaySummary key={currentSection} />
      </div>
      {rulesOutdated && (
        <Notice
          id="editor-rules-outdated"
          tone="warning"
          title="As regras do calendário mudaram no servidor."
          actions={
            canRefreshNow ? (
              <Button
                type="button"
                variant="secondary"
                disabled={portalUpdate.checking}
                onClick={() => portalUpdate.requestUpdate()}
              >
                {portalUpdate.checking ? 'Verificando versão…' : 'Atualizar aplicação'}
              </Button>
            ) : undefined
          }
        >
          <p>
            {canRefreshNow
              ? 'Atualize a aplicação para conferir as regras e pendências atuais.'
              : !editorClean
                ? dirty || status === 'saving'
                  ? 'Aguarde a confirmação do salvamento e atualize a aplicação para conferir as regras e pendências atuais.'
                  : 'Conclua os preenchimentos ou conflitos pendentes e atualize a aplicação para conferir as regras e pendências atuais.'
                : portalUpdate.blockedMessage ||
                  'Conclua os preenchimentos pendentes para atualizar a aplicação.'}
          </p>
        </Notice>
      )}
      <BaseChangesNotice />
      {context && !eventEditorOpen && (
        <button
          id="resume-event"
          type="button"
          className="secondary"
          onClick={() => {
            void resume();
          }}
        >
          Continuar preenchimento
        </button>
      )}
      <div
        className={`editor-sections-layout ${currentSection === 'calendar' ? 'editor-preview-layout' : ''}`}
      >
        <EditorSteps
          calendarId={record.id}
          current={currentSection}
          // Courses are a content issue too: the backend refuses the submission without them.
          issueCount={issueCount}
          stepCounts={stepCounts}
        />
        <div className="editor-section-content">
          <div className="editor-section-heading">
            <h2 id="editor-section-title" ref={heading} tabIndex={-1}>
              {activeStep && (
                <>
                  <span className="visually-hidden">Passo </span>
                  <span className="editor-title-step">{stepIndex + 1}</span>
                  <span className="visually-hidden"> de {editorSteps.length}: </span>
                </>
              )}
              {current.title}
            </h2>
            <div className="editor-section-actions" ref={setSectionActions}>
              {currentSection === 'events' && !readOnly && (
                <Link
                  id="copy-dates"
                  className="ui-button ui-button--secondary"
                  to={editorPages.copy.path}
                  params={{ calendarId: record.id }}
                  search={({ origem: _origem, ...search }) => search}
                >
                  <Copy aria-hidden="true" /> Copiar datas de outro calendário
                </Link>
              )}
              {currentSection === 'events' && <NewEventButton />}
            </div>
          </div>
          <SectionActionsProvider value={sectionActions}>
            <Outlet key={formEpoch} />
          </SectionActionsProvider>
          <EditorErrorBoundary>
            <EventPanel key={`panel-${formEpoch}`} />
          </EditorErrorBoundary>
          <div className="editor-step-footer">
            <div className="editor-footer-leading">
              {previous && (
                <Link
                  className="editor-previous"
                  to={previous.path}
                  params={{ calendarId: record.id }}
                  search={(previous) => previous}
                >
                  <ArrowLeft aria-hidden="true" /> Voltar
                </Link>
              )}
            </div>
            {currentSection === 'vacations' &&
            !readOnly &&
            unappliedForms.includes('vacations') &&
            next ? (
              // Moving on must not leave typed vacations behind: they are applied first.
              <button id="editor-continue" type="submit" form="vacation-form">
                {continueLabel(next)} <ArrowRight aria-hidden="true" />
              </button>
            ) : (currentSection === 'edit' || currentSection === 'periods') && !readOnly && next ? (
              <button
                id="editor-continue"
                type="submit"
                form={currentSection === 'periods' ? 'organization-continue' : 'week-form'}
              >
                {continueLabel(next)} <ArrowRight aria-hidden="true" />
              </button>
            ) : next ? (
              <Link
                id="editor-continue"
                className="editor-action"
                to={next.path}
                params={{ calendarId: record.id }}
                search={(previous) => previous}
              >
                {continueLabel(next)}
                <ArrowRight aria-hidden="true" />
              </Link>
            ) : currentSection === 'issues' ? (
              <div className="editor-footer-conclusion">
                <Link
                  className="editor-action secondary"
                  to={editorPages.calendar.path}
                  params={{ calendarId: record.id }}
                  search={(previous) => previous}
                >
                  <Eye aria-hidden="true" /> Visualizar calendário
                </Link>
                {acts ? (
                  <LifecycleActions
                    className="editor-footer-lifecycle"
                    placement="footer"
                    {...lifecycle}
                  />
                ) : null}
              </div>
            ) : currentSection === 'calendar' ? (
              <Link
                className="editor-action secondary"
                to={editorPages.issues.path}
                params={{ calendarId: record.id }}
                search={(previous) => previous}
              >
                <ArrowLeft aria-hidden="true" /> Voltar
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CalendarEditorLayout({ calendarId }: { calendarId: string }) {
  return (
    <CalendarEditorProvider calendarId={calendarId}>
      <CalendarExportProvider>
        <EventEditorProvider>
          <IdentityPanelProvider>
            <NamePanelProvider>
              <EditorErrorBoundary>
                <EditorFrame />
              </EditorErrorBoundary>
            </NamePanelProvider>
          </IdentityPanelProvider>
        </EventEditorProvider>
      </CalendarExportProvider>
    </CalendarEditorProvider>
  );
}
