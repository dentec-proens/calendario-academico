import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Check,
  Circle,
  CircleDashed,
  Copy,
  FileCode2,
  FileText,
  LoaderCircle,
  Lock,
  Pencil,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '../../components/ui/Button.tsx';
import { TabList, TabPanel } from '../../components/ui/Tabs.tsx';
import { AppBar } from '../../app/AppBar.tsx';
import ReviewWorkbench from './ReviewWorkbench.tsx';
import { ReviewPreview } from './review-export.tsx';
import type { ReturnedRound, ReviewDraft, ReviewEntry } from './review-values.ts';
import type { ReviewExport, ReviewSaveState, ReviewTab } from './ReviewEditor.tsx';
import { Notice } from '../../components/ui/Notice.tsx';

interface Props {
  /** What precedes the work, below the bar: who holds the parecer and the notices about it. */
  summary: ReactNode;
  /** Which calendar and submission, and the way to the calendar: the bar shows them. */
  identity: ReactNode;
  calendarLink: ReactNode;
  draft: ReviewDraft;
  /** The return this submission answers, when it carried criteria. */
  returned?: ReturnedRound;
  tab: ReviewTab;
  onTab: (tab: ReviewTab) => void;
  /** The criterion the address asks to open; the list opens another when it has no such one. */
  criterion?: string;
  onCriterion: (id: string) => void;
  /** The comparison and history of the submissions, in a tab of its own when given. */
  rounds?: { label: string; content: ReactNode };
  /** The decisions about the calendar, at the foot of the window beside the state of the save. */
  actions?: ReactNode;
  /** A save or a confirmation in flight: the actions wait, the fields stay open while saving. */
  busy: boolean;
  saveState: ReviewSaveState;
  /** Criteria are editable only while the calendar is submitted or under review. */
  locked: boolean;
  /** Why nothing in the parecer can be changed due to status or staleness, derived from live state. */
  lockedMessage: string | null;
  /** Criteria cannot be edited: locked, or not held by this reviewer. */
  criteriaReadOnly: boolean;
  /** Conclusion cannot be edited: published/stale/returned, or not held while under review. */
  conclusionReadOnly: boolean;
  /** Nothing in the parecer can be saved now. */
  readOnly: boolean;
  /** Who holds the parecer, when it is someone else. */
  heldBy?: string;
  pending: string;
  reviewExport: ReviewExport;
  conclusionRef: RefObject<HTMLTextAreaElement | null>;
  /** Saves again after a failed save; absent when there is nothing to retry. */
  retry?: () => void;
  conclusionEditable: boolean;
  onEditConclusion: () => void;
  changeConclusion: (conclusion: string) => void;
  /** The calendar's SEI process, which identifies the document that leaves here. */
  sei: ReactNode;
  changeEntry: <K extends 'status' | 'notes'>(id: string, field: K, value: ReviewEntry[K]) => void;
  exportReview: (format: 'copy' | 'html' | 'txt') => Promise<void>;
}

const saveIcons = {
  locked: Lock,
  unsaved: CircleDashed,
  saved: Check,
  saving: LoaderCircle,
  scheduled: Circle,
  failed: TriangleAlert,
};

export default function ReviewFormView({
  summary,
  draft,
  returned,
  tab,
  onTab,
  criterion: asked,
  onCriterion,
  rounds,
  identity,
  calendarLink,
  actions,
  busy,
  saveState,
  locked,
  lockedMessage,
  criteriaReadOnly,
  conclusionReadOnly,
  readOnly,
  heldBy,
  pending,
  reviewExport,
  conclusionRef,
  retry,
  conclusionEditable,
  onEditConclusion,
  changeConclusion,
  sei,
  changeEntry,
  exportReview,
}: Props) {
  const opened = draft.opened;
  // Saving leaves the fields open, so typing never stops while an autosave is in flight.
  // A confirmation takes in a new revision, so nothing is typed over it meanwhile.
  const criteriaDisabled = pending === 'confirm' || criteriaReadOnly;
  const conclusionDisabled = pending === 'confirm' || conclusionReadOnly;
  const reviewed = draft.entries.filter((entry) => entry.reviewed).length;
  const total = opened.criteria.length;
  const tabs = [
    { value: 'revisao' as const, label: `Revisão ${reviewed}/${total}` },
    ...(rounds ? [{ value: 'envios' as const, label: rounds.label }] : []),
    { value: 'exportar' as const, label: 'Parecer para o SEI' },
  ];
  // The decisions stay at the foot of the window: the page and the calendar beside the criteria
  // keep their height free, whatever the state of the save and the reason beside them give it.
  const decisions = useRef<HTMLDivElement>(null);
  // The bench knows which criterion comes next; the foot lends it the place for the way there.
  const [shortcut, setShortcut] = useState<HTMLElement | null>(null);
  const save =
    lockedMessage || readOnly
      ? 'locked'
      : saveState === 'saved' && !opened.review
        ? 'unsaved'
        : saveState;
  const SaveIcon = saveIcons[save];
  useLayoutEffect(() => {
    const element = decisions.current;
    if (!element) return;
    const root = document.documentElement;
    const measure = () =>
      root.style.setProperty('--review-bar-height', `${element.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
      root.style.removeProperty('--review-bar-height');
    };
  }, []);
  return (
    <div id="review-content">
      {/*
       * The bar of the window is the bar of the parecer: which calendar, its parts and the way to
       * the calendar itself, in reach wherever the criteria have scrolled to.
       */}
      <AppBar>
        {identity}
        <TabList
          id="review-section"
          label="Partes do parecer"
          tabs={tabs}
          selected={tab}
          onSelect={onTab}
        />
        {calendarLink}
        {/* How far the assessment has gone, along the foot of the bar; the tab says it in figures. */}
        <div className="review-meter" aria-hidden="true">
          <span style={{ inlineSize: `${total ? (reviewed / total) * 100 : 0}%` }} />
        </div>
      </AppBar>
      {/*
       * Not a form: the parecer saves by itself and has no text field to submit, while the bar and
       * the SEI process open forms of their own.
       */}
      <div className="review-work">
        <div id="review-form">
          <TabPanel id="review-section" selected={tab}>
            {/* Every part stays mounted: changing tabs never loses a filter or what is being typed. */}
            <ReviewWorkbench
              context={summary}
              shortcut={shortcut}
              draft={draft}
              returned={returned}
              hidden={tab !== 'revisao'}
              criterion={asked}
              onCriterion={onCriterion}
              locked={locked}
              fieldsDisabled={criteriaDisabled}
              changeEntry={changeEntry}
            />
            {rounds ? (
              <div id="review-comparison-panel" className="panel" hidden={tab !== 'envios'}>
                {rounds.content}
              </div>
            ) : null}
            <div id="review-export" className="panel" hidden={tab !== 'exportar'}>
              <section className="review-conclusion" aria-labelledby="review-conclusion-title">
                <div className="review-conclusion__heading">
                  <div>
                    <h3 id="review-conclusion-title">Conclusão</h3>
                    <p className="help" id="review-conclusion-help">
                      {conclusionDisabled
                        ? 'Conclusão em consulta.'
                        : conclusionEditable
                          ? 'Edite o texto; o encaminhamento ao fim continua acompanhando as avaliações.'
                          : 'Texto proposto; o encaminhamento ao fim acompanha cada avaliação.'}
                    </p>
                  </div>
                  {conclusionEditable ? null : (
                    <Button
                      type="button"
                      id="edit-conclusion"
                      variant="secondary"
                      disabled={conclusionDisabled}
                      onClick={onEditConclusion}
                    >
                      <Pencil size={16} aria-hidden="true" /> Editar texto
                    </Button>
                  )}
                </div>
                <label>
                  <span className="visually-hidden">Conclusão do parecer</span>
                  <textarea
                    id="review-conclusion"
                    ref={conclusionRef}
                    aria-describedby="review-conclusion-help"
                    disabled={!conclusionEditable || conclusionDisabled}
                    maxLength={8000}
                    rows={5}
                    value={draft.conclusion}
                    onChange={(event) => changeConclusion(event.target.value)}
                  />
                </label>
                {/* The process identifies the document that leaves here, so it sits with its text. */}
                <div id="review-process" className="review-process">
                  {sei}
                </div>
              </section>
              {/* What is exported is what is read: the saved parecer, never what is still being typed. */}
              <section className="review-preview-panel" aria-labelledby="review-preview-title">
                <div className="review-preview-toolbar">
                  <h3 id="review-preview-title">Parecer salvo</h3>
                  {reviewExport.document ? (
                    <div className="actions">
                      <Button
                        type="button"
                        id="copy-review"
                        disabled={reviewExport.waiting}
                        onClick={() => {
                          void exportReview('copy');
                        }}
                      >
                        <Copy size={18} aria-hidden="true" /> Copiar
                      </Button>
                      <Button
                        type="button"
                        id="download-review-html"
                        variant="secondary"
                        disabled={reviewExport.waiting}
                        onClick={() => {
                          void exportReview('html');
                        }}
                      >
                        <FileCode2 size={18} aria-hidden="true" /> Baixar HTML
                      </Button>
                      <Button
                        type="button"
                        id="download-review-txt"
                        variant="secondary"
                        disabled={reviewExport.waiting}
                        onClick={() => {
                          void exportReview('txt');
                        }}
                      >
                        <FileText size={18} aria-hidden="true" /> Baixar TXT
                      </Button>
                    </div>
                  ) : null}
                </div>
                {reviewExport.problem ? (
                  <Notice tone="warning" id="review-export-problem">
                    {reviewExport.problem}
                  </Notice>
                ) : reviewExport.document ? (
                  <div className="review-preview-document" aria-busy={reviewExport.waiting}>
                    <ReviewPreview document={reviewExport.document} />
                  </div>
                ) : (
                  <p className="help" id="review-export-empty">
                    {opened.review
                      ? 'Carregando o parecer salvo…'
                      : readOnly
                        ? 'O parecer ainda não foi salvo.'
                        : 'O parecer ainda não foi salvo: avalie um critério ou preencha um campo para gerar o documento.'}
                  </p>
                )}
                <p className="help review-disclaimer">
                  A revisão apoia o parecer; assinatura e tramitação ocorrem no SEI. Não constitui
                  aprovação institucional. Confira a formatação ao colar no SEI.
                </p>
              </section>
            </div>
          </TabPanel>
        </div>
      </div>
      {/*
       * The state of the save and the decisions that wait for it, at the foot of the window in
       * every part of the parecer: after the work in the page as in the order of focus.
       */}
      <div ref={decisions} className="review-bar">
        {/* The step to what is left comes first: it is the way through the list, not a decision. */}
        <div className="review-bar__shortcut" ref={setShortcut} />
        <div
          className="review-save-status"
          role="status"
          data-save={save}
          title={save === 'saved' ? 'Alterações salvas' : undefined}
        >
          <SaveIcon size={16} aria-hidden="true" />
          {/*
           * A saved parecer is the resting state, and its mark says it: the words stay for who
           * cannot see the mark. Every other state asks for attention and keeps them in view.
           */}
          <span className={save === 'saved' ? 'visually-hidden' : undefined}>
            {lockedMessage
              ? lockedMessage
              : readOnly
                ? // What was typed before a colleague assumed the parecer is kept, and saved on assuming.
                  `${heldBy ? `Parecer com ${heldBy}` : 'Parecer sem responsável'}: assuma-o para ${
                    draft.dirty ? 'salvar as alterações guardadas' : 'alterar'
                  }.`
                : {
                    saved: 'Alterações salvas',
                    unsaved: 'Ainda não salvo',
                    saving: 'Salvando…',
                    scheduled: 'Alterações por salvar',
                    failed: 'Falha ao salvar',
                  }[save as Exclude<typeof save, 'locked'>]}
          </span>
        </div>
        {retry && !readOnly ? (
          <Button
            type="button"
            id="review-retry"
            variant="secondary"
            disabled={busy}
            onClick={retry}
          >
            Tentar novamente
          </Button>
        ) : null}
        {actions}
      </div>
    </div>
  );
}
