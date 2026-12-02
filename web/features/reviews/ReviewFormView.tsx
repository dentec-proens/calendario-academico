import { useState, type ReactNode, type RefObject } from 'react';
import { Copy, FileCode2, FileText, Pencil } from 'lucide-react';
import { Button } from '../../components/ui/Button.tsx';
import { assessmentCounts, assessmentSituation } from '#src/domain/reviews/criteria.ts';
import { TextField } from '../../components/ui/Field.tsx';
import { Tabs } from '../../components/ui/Tabs.tsx';
import ReviewCriterion from './ReviewCriterion.tsx';
import ReviewIndex, { reviewFilterLabel, type ReviewFilter } from './ReviewIndex.tsx';
import { ReviewPreview } from './review-export.tsx';
import { FormFeedback } from '../../shared/forms/FormFeedback.tsx';
import {
  reassessmentNotice,
  rulesLabel,
  type ReturnedRound,
  type ReviewDraft,
  type ReviewEntry,
} from './review-values.ts';
import type { ReviewExport, ReviewSaveState, ReviewTab } from './ReviewEditor.tsx';
import { Notice } from '../../components/ui/Notice.tsx';

interface Props {
  /** What precedes the card of work: the band and the card of context. */
  summary: ReactNode;
  draft: ReviewDraft;
  /** The return this submission answers, when it carried criteria. */
  returned?: ReturnedRound;
  tab: ReviewTab;
  onTab: (tab: ReviewTab) => void;
  /** The comparison and history of the submissions, in a tab of its own when given. */
  rounds?: { label: string; content: ReactNode };
  /** The decisions about the calendar, in the bar beside the state of the save. */
  actions?: ReactNode;
  /** A save or a confirmation in flight: the actions wait, the fields stay open while saving. */
  busy: boolean;
  saveState: ReviewSaveState;
  /** The review is saved only while the calendar is submitted or under review. */
  locked: boolean;
  /** Locked, or not held by the reviewer: without a holder or with someone else. */
  readOnly: boolean;
  /** Who holds the parecer, when it is someone else. */
  heldBy?: string;
  pending: string;
  error: string;
  reviewExport: ReviewExport;
  conclusionRef: RefObject<HTMLTextAreaElement | null>;
  /** Enter in a text field: saves at once what the autosave would save. */
  saveNow: () => void;
  /** Saves again after a failed save; absent when there is nothing to retry. */
  retry?: () => void;
  conclusionEditable: boolean;
  onEditConclusion: () => void;
  changeField: <K extends 'conclusion' | 'processNumber'>(field: K, value: ReviewDraft[K]) => void;
  changeEntry: <K extends 'status' | 'notes'>(id: string, field: K, value: ReviewEntry[K]) => void;
  exportReview: (format: 'copy' | 'html' | 'txt') => Promise<void>;
}

export default function ReviewFormView({
  summary,
  draft,
  returned,
  tab,
  onTab,
  rounds,
  actions,
  busy,
  saveState,
  locked,
  readOnly,
  heldBy,
  pending,
  error,
  reviewExport,
  conclusionRef,
  saveNow,
  retry,
  conclusionEditable,
  onEditConclusion,
  changeField,
  changeEntry,
  exportReview,
}: Props) {
  const opened = draft.opened;
  // Saving leaves the fields open, so typing never stops while an autosave is in flight.
  // A confirmation takes in a new revision, so nothing is typed over it meanwhile.
  const fieldsDisabled = pending === 'confirm' || readOnly;
  const returnedNotes = new Map(
    returned?.criteria.map((criterion) => [criterion.criterionId, criterion.note]),
  );
  const idsIn = (situation: ReviewFilter) =>
    new Set(
      situation === 'returned'
        ? returnedNotes.keys()
        : draft.entries
            .filter((entry) => assessmentSituation(entry) === situation)
            .map((entry) => entry.id),
    );
  const [filter, setFilter] = useState<ReviewFilter>('all');
  // The filtered list holds still until the filter changes or the form adopts what another session
  // changed, so choosing an assessment never takes a criterion away before its observation is
  // written.
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set());
  // Adopting a change from another session starts a new round; a save does not.
  const [listedFor, setListedFor] = useState(draft.round);
  if (listedFor !== draft.round) {
    setListedFor(draft.round);
    setListed(idsIn(filter));
  }
  // The draft keeps what the rules reopened through its saves; a parecer that can no longer
  // change shows what was saved.
  const reassessment = locked ? null : draft.reassessment;
  // Every criterion reopened is told once, above them; only some are marked one by one.
  const reopened = reassessment?.reopened ?? null;
  const previousOf = (id: string) => {
    const entry = reassessment?.previous.find((item) => item.id === id);
    return entry ? { entry, rules: rulesLabel(entry.rulesetVersion) } : undefined;
  };
  return (
    <div id="review-content">
      {summary}
      {/* The bar stays outside the form: its decisions open forms of their own. */}
      <div className="panel review-work">
        <form
          id="review-form"
          onSubmit={(event) => event.preventDefault()}
          // With two text fields and no submit button, the browser submits nothing on Enter; nor is
          // the form submitted.
          onKeyDown={(event) => {
            const field = event.target;
            if (
              event.key === 'Enter' &&
              !event.nativeEvent.isComposing &&
              field instanceof HTMLInputElement &&
              field.type === 'text'
            ) {
              event.preventDefault();
              saveNow();
            }
          }}
        >
          <Tabs
            id="review-section"
            label="Partes do parecer"
            tabs={[
              {
                value: 'revisao',
                label: `Revisão ${draft.entries.filter((entry) => entry.reviewed).length}/${opened.criteria.length}`,
              },
              ...(rounds ? [{ value: 'envios' as const, label: rounds.label }] : []),
              { value: 'exportar', label: 'Parecer para o SEI' },
            ]}
            selected={tab}
            onSelect={onTab}
          >
            {/* Every part stays mounted: changing tabs never loses a filter or what is being typed. */}
            <div id="review-criteria" hidden={tab !== 'revisao'}>
              <div className="review-criteria-heading">
                <div className="review-criteria-heading__title">
                  <h3>Critérios</h3>
                  <p className="help" data-ruleset>
                    {opened.rulesetVersion
                      ? opened.source.norm
                      : `${opened.source.norm} · nenhuma oferta abrangida`}
                  </p>
                </div>
                <ReviewIndex
                  total={opened.criteria.length}
                  counts={assessmentCounts(draft.entries)}
                  returned={returned?.criteria.length}
                  filter={filter}
                  onChange={(value) => {
                    setFilter(value);
                    setListed(idsIn(value));
                  }}
                />
                <p className="visually-hidden" role="status">
                  {filter === 'all'
                    ? `Mostrando ${opened.criteria.length} critérios.`
                    : `Mostrando ${listed.size} de ${opened.criteria.length} critérios: ${reviewFilterLabel(filter)}.`}
                </p>
              </div>
              {/* While the rules are not yet current, the summary tells why the parecer is outdated. */}
              {reassessment && opened.reopenedCriteria === null ? (
                <Notice tone="info" id="review-reassessment-notice">
                  {reassessmentNotice(opened.criteria, reassessment)}
                </Notice>
              ) : null}
              {!opened.scopeConfirmed ? (
                <Notice tone="warning" id="review-scope-warning" announce="polite">
                  Escopo da norma a confirmar: EaD, qualificação e pós-graduação dependem de
                  calendário próprio. Confirme o escopo antes de avaliar pelas regras abaixo.
                </Notice>
              ) : null}
              <ul id="review-items" className="records">
                {opened.criteria.map((criterion, index) => (
                  <ReviewCriterion
                    key={criterion.id}
                    calendarYear={opened.calendar.year}
                    criterion={criterion}
                    number={index + 1}
                    entry={
                      draft.entries.find((entry) => entry.id === criterion.id) || criterion.initial
                    }
                    changed={Boolean(draft.changed[criterion.id])}
                    busy={fieldsDisabled}
                    hidden={filter !== 'all' && !listed.has(criterion.id)}
                    reopened={Array.isArray(reopened) && reopened.includes(criterion.id)}
                    returned={
                      returned && returnedNotes.has(criterion.id)
                        ? { sequence: returned.sequence, note: returnedNotes.get(criterion.id) }
                        : undefined
                    }
                    previous={previousOf(criterion.id)}
                    onChange={(field, value) => changeEntry(criterion.id, field, value)}
                  />
                ))}
              </ul>
              {filter !== 'all' && listed.size === 0 ? (
                <p className="help" data-review-empty>
                  Nenhum critério nesta situação: {reviewFilterLabel(filter)}.
                </p>
              ) : null}
              {opened.notEvaluated.length ? (
                <details className="review-not-evaluated">
                  <summary>O que a revisão não avalia</summary>
                  <ul>
                    {opened.notEvaluated.map((device) => (
                      <li key={device}>{device}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
            {rounds ? (
              <div id="review-comparison-panel" hidden={tab !== 'envios'}>
                {rounds.content}
              </div>
            ) : null}
            <div id="review-export" hidden={tab !== 'exportar'}>
              <section className="review-conclusion" aria-labelledby="review-conclusion-title">
                <div className="review-conclusion__heading">
                  <div>
                    <h3 id="review-conclusion-title">Conclusão</h3>
                    <p className="help" id="review-conclusion-help">
                      {conclusionEditable
                        ? 'Edite o texto; o encaminhamento ao fim continua acompanhando as avaliações.'
                        : 'Texto proposto; o encaminhamento ao fim acompanha cada avaliação.'}
                    </p>
                  </div>
                  {conclusionEditable ? null : (
                    <Button
                      type="button"
                      id="edit-conclusion"
                      variant="secondary"
                      disabled={fieldsDisabled}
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
                    disabled={!conclusionEditable || fieldsDisabled}
                    maxLength={8000}
                    rows={5}
                    value={draft.conclusion}
                    onChange={(event) => changeField('conclusion', event.target.value)}
                  />
                </label>
                {/* The process identifies the document that leaves here, so it sits with its text. */}
                <TextField
                  label="Processo SEI nº"
                  id="review-process"
                  maxLength={100}
                  placeholder="Informe o número do processo"
                  disabled={fieldsDisabled}
                  value={draft.processNumber}
                  onValueChange={(value) => changeField('processNumber', value)}
                />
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
          </Tabs>
        </form>
        <FormFeedback error={error} />
        <div className="review-bar">
          <div className="review-save-status" role="status">
            {locked
              ? 'Parecer em consulta: só pode ser alterado com o calendário enviado ou em revisão.'
              : readOnly
                ? // What was typed before a colleague assumed the parecer is kept, and saved on assuming.
                  `${heldBy ? `Parecer com ${heldBy}` : 'Parecer sem responsável'}: assuma-o para ${
                    draft.dirty ? 'salvar as alterações guardadas' : 'alterar'
                  }.`
                : saveState === 'saved'
                  ? opened.review
                    ? 'Todas as alterações foram salvas.'
                    : 'O parecer ainda não foi salvo.'
                  : {
                      saving: 'Salvando…',
                      scheduled: 'Alterações ainda não salvas.',
                      failed: 'Alterações não salvas.',
                    }[saveState]}
          </div>
          {retry && !readOnly ? (
            <div className="actions">
              <Button
                type="button"
                id="review-retry"
                variant="secondary"
                disabled={busy}
                onClick={retry}
              >
                Tentar novamente
              </Button>
            </div>
          ) : null}
          {actions}
        </div>
      </div>
    </div>
  );
}
