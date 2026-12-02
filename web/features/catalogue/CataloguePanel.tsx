import { scrollIntoView } from '../../scroll.ts';
import { Button } from '../../components/ui/Button.tsx';
import type { Bootstrap, Notify } from '../../shared/convex/types.ts';
import { useEffect, useRef } from 'react';
import { Pencil } from 'lucide-react';
import { categories } from '#src/domain/calendar/activities/categories.ts';
import { CategoryMark } from '../../components/ui/CategoryMark.tsx';
import { modalityLabels, selectableModalities } from '#src/domain/calendar/modalities.ts';
import { institution } from '../../shared/convex/institution.ts';
import { confirmAction } from '../../components/confirmation.ts';
import CollectionPanel from '../../shared/forms/CollectionPanel.tsx';

import { useFeatureRoute } from '../../app/navigation.ts';
import { useNavigate } from '@tanstack/react-router';
import { useDraftForm } from '../../shared/forms/useDraftForm.ts';
import { FormFeedback } from '../../shared/forms/FormFeedback.tsx';
import { Notice } from '../../components/ui/Notice.tsx';
import { compactRange } from '#src/domain/date-labels.ts';
import { ChoiceGroup } from '../../components/ui/ChoiceGroup.tsx';
import { countEffects } from '../../shared/count-effects.ts';
import { calendarYears } from '#src/domain/policies/registry.ts';
import { ResultStatus, SearchField } from '../../shared/forms/SearchField.tsx';
import { useUrlSearchText } from '../../shared/forms/useUrlSearchText.ts';
import { matchesSearch } from '#src/shared/search-text.ts';
import { textLinkParts } from '#src/shared/text-links.ts';
import './catalogue.css';

/** The base serves only the calendars of years with a norm. */
const dateBounds = {
  min: `${Math.min(...calendarYears)}-01-01`,
  max: `${Math.max(...calendarYears)}-12-31`,
};

type CatalogueEvent = Bootstrap['catalogue']['events'][number];
const emptyEvent = (
  revision: number,
): Omit<CatalogueEvent, 'start' | 'end'> & { start: string; end: string; revision: number } => ({
  revision,
  id: '',
  name: '',
  category: categories[0][0],
  effect: 'exclude',
  start: '',
  end: '',
  evidence: '',
  modalities: ['integrado', 'subsequente', 'graduacao'],
  active: true,
});

/** A source may be a norm, a SEI process or an address; only web addresses become links. */
function SourceText({ text }: { text: string }) {
  return textLinkParts(text).map((part, index) =>
    part.href ? (
      <a key={index} href={part.href} target="_blank" rel="noreferrer">
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}

export default function CataloguePanel({
  catalogue,
  canManage,
  notify,
}: {
  catalogue: Bootstrap['catalogue'];
  canManage: boolean;
  notify: Notify;
}) {
  const route = useFeatureRoute();
  const navigate = useNavigate();
  const routeId = route.eventId;
  const creating = route.creating;
  const missingEvent = Boolean(routeId && !catalogue.events.some((item) => item.id === routeId));
  const item = catalogue.events.find((entry) => entry.id === routeId);
  const activeCount = catalogue.events.filter((entry) => entry.active).length;
  const { text: search, setText: setSearch } = useUrlSearchText();
  const searchInput = useRef<HTMLInputElement>(null);
  const searching = Boolean(search.trim());
  const events = catalogue.events
    .filter((entry) => matchesSearch(search, entry.name, entry.evidence))
    .sort((a, b) => a.start.localeCompare(b.start));
  const {
    form,
    values: event,
    submit,
    pending,
    dirty,
    error,
    clearDraft,
  } = useDraftForm({
    draftKey: `catalogue:${routeId || 'new'}`,
    defaultValues: item
      ? { ...item, modalities: [...item.modalities], revision: catalogue.revision }
      : emptyEvent(catalogue.revision),
    onSubmit: async (value, { isCurrent }) => {
      if (!value.name.trim() || !value.evidence.trim())
        throw new Error('Informe o evento e sua fonte.');
      if (!value.modalities.length) throw new Error('Selecione ao menos uma oferta.');
      if (!value.start || !value.end || value.end < value.start)
        throw new Error('Confira o intervalo do evento.');
      const body = { ...value, id: value.id || undefined, revision: value.revision };
      const impact = await institution.catalogueImpact(body);
      if (impact.reached || impact.underReview.reached || impact.partial) {
        const confirmed = await confirmAction({
          ...impactMessage(impact),
          consequence: 'Eles passam a seguir a base assim que ela for salva, sem nova confirmação.',
          confirmLabel: 'Salvar mudança',
          intent: 'warning',
          onConfirm: () => institution.saveCatalogue(body).then(() => undefined),
        });
        if (!confirmed) return;
      } else await institution.saveCatalogue(body);
      if (!isCurrent()) return;
      clearDraft();
      form.reset(emptyEvent(catalogue.revision));
      await navigate({ to: '/eventos-institucionais', search: (previous) => previous });
      notify('Base atualizada. Os calendários ainda não publicados já seguem esta mudança.');
    },
  });
  const remoteChanged = event.revision !== catalogue.revision;
  useEffect(() => {
    if (!remoteChanged || dirty || pending) return;
    form.reset(
      item
        ? { ...item, modalities: [...item.modalities], revision: catalogue.revision }
        : emptyEvent(catalogue.revision),
    );
  }, [catalogue.revision, dirty, form, item, pending, remoteChanged]);
  const hasDraft = Boolean(event.name || event.evidence || event.start || event.end);
  const nameRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLParagraphElement>(null);
  function setCreating(open: boolean) {
    if (!open) void navigate({ to: '/eventos-institucionais', search: (previous) => previous });
    else if (event.id)
      void navigate({
        to: '/eventos-institucionais/$eventId/editar',
        params: { eventId: event.id },
        search: (previous) => previous,
      });
    else void navigate({ to: '/eventos-institucionais/novo', search: (previous) => previous });
  }
  async function closeForm() {
    clearDraft();
    form.reset(emptyEvent(catalogue.revision));
    await navigate({ to: '/eventos-institucionais', search: (previous) => previous });
    requestAnimationFrame(() => {
      listRef.current?.focus({ preventScroll: true });
      scrollIntoView(listRef.current, { block: 'start' });
    });
  }
  function edit(entry: CatalogueEvent) {
    void navigate({
      to: '/eventos-institucionais/$eventId/editar',
      params: { eventId: entry.id },
      search: (previous) => previous,
    });
    requestAnimationFrame(() => nameRef.current?.focus());
  }

  return (
    <CollectionPanel
      actionLabel={
        event.id
          ? 'Continuar edição do evento'
          : hasDraft
            ? 'Continuar cadastro do evento'
            : 'Novo evento institucional'
      }
      formTitle={event.id ? 'Editar evento institucional' : 'Novo evento institucional'}
      formOpen={creating && !missingEvent}
      onFormOpen={setCreating}
      canCreate={canManage}
      busy={pending}
      toolbar={
        <div className="list-tools">
          <SearchField
            id="catalogue-search"
            hint="Nome ou fonte"
            value={search}
            inputRef={searchInput}
            onChange={setSearch}
          />
        </div>
      }
      feedback={
        missingEvent ? <p role="status">Evento institucional não encontrado.</p> : undefined
      }
      form={
        <form id="catalogue-form" onSubmit={submit}>
          <fieldset className="form-fields" disabled={pending}>
            <input type="hidden" id="catalogue-id" value={event.id} />
            <button
              type="button"
              id="catalogue-active"
              className="catalogue-status"
              role="switch"
              aria-checked={event.active}
              aria-labelledby="catalogue-active-label"
              onClick={() => form.setFieldValue('active', !event.active)}
            >
              <span id="catalogue-active-label">Evento ativo</span>
              <span className="catalogue-status__control" aria-hidden="true">
                {event.active ? 'Ativo' : 'Inativo'}
                <span className="catalogue-status__track">
                  <span className="catalogue-status__thumb" />
                </span>
              </span>
            </button>
            <div className="row-form catalogue-identity">
              <label>
                Evento
                <input
                  id="catalogue-name"
                  ref={nameRef}
                  maxLength={160}
                  required
                  value={event.name}
                  onChange={(e) => form.setFieldValue('name', e.target.value)}
                />
              </label>
              <label>
                Categoria e cor
                <select
                  id="catalogue-category"
                  value={event.category}
                  onChange={(e) => form.setFieldValue('category', e.target.value)}
                >
                  {categories.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row-form">
              <label>
                Início
                <input
                  id="catalogue-start"
                  type="date"
                  required
                  {...dateBounds}
                  value={event.start}
                  onChange={(e) => form.setFieldValue('start', e.target.value)}
                />
              </label>
              <label>
                Término
                <input
                  id="catalogue-end"
                  type="date"
                  required
                  {...dateBounds}
                  value={event.end}
                  onChange={(e) => form.setFieldValue('end', e.target.value)}
                />
              </label>
            </div>
            <ChoiceGroup<CatalogueEvent['effect']>
              id="catalogue-effect"
              className="ui-choice-described"
              label="Efeito na contagem de dias letivos"
              value={event.effect}
              disabled={pending}
              options={countEffects.map(({ value, title, description }) => ({
                value,
                label: (
                  <>
                    <strong>{title}</strong>
                    <small>{description}</small>
                  </>
                ),
              }))}
              onValueChange={(effect) => form.setFieldValue('effect', effect)}
            />
            <fieldset>
              <legend>Ofertas abrangidas</legend>
              {selectableModalities.map((m) => (
                <label className="check" key={m}>
                  <input
                    type="checkbox"
                    name="catalogue-offer"
                    value={m}
                    checked={event.modalities.includes(m)}
                    onChange={(e) =>
                      form.setFieldValue(
                        'modalities',
                        e.target.checked
                          ? [...event.modalities, m]
                          : event.modalities.filter((value) => value !== m),
                      )
                    }
                  />
                  {modalityLabels[m]}
                </label>
              ))}
            </fieldset>
            <label className="catalogue-evidence">
              Fonte e justificativa
              <textarea
                id="catalogue-evidence"
                maxLength={240}
                required
                rows={2}
                aria-describedby="catalogue-evidence-hint"
                value={event.evidence}
                onChange={(e) => form.setFieldValue('evidence', e.target.value)}
              />
              <small id="catalogue-evidence-hint">
                Norma, processo SEI ou endereço que comprova a data.
              </small>
            </label>
            <div className="actions">
              <Button type="submit">Salvar</Button>
              <Button
                type="button"
                variant="secondary"
                id="cancel-catalogue"
                onClick={() => {
                  void closeForm();
                }}
              >
                Cancelar
              </Button>
            </div>
          </fieldset>
          {remoteChanged && dirty ? (
            <Notice tone="warning" announce="polite">
              A base mudou em outra sessão. Suas alterações foram preservadas e não substituirão a
              versão atual. Copie os campos necessários, cancele a edição e abra o evento novamente
              para conferir os dados atualizados.
            </Notice>
          ) : null}
          <FormFeedback error={error} />
        </form>
      }
    >
      <p id="catalogue-description" ref={listRef} tabIndex={-1}>
        {activeCount} {activeCount === 1 ? 'evento ativo' : 'eventos ativos'} · Versão{' '}
        {catalogue.revision}
      </p>
      <ResultStatus id="catalogue-results" quiet={searching && !events.length}>
        {!searching
          ? null
          : events.length
            ? `${events.length} de ${catalogue.events.length} ${catalogue.events.length === 1 ? 'evento' : 'eventos'}`
            : 'Nenhum evento corresponde à busca.'}
      </ResultStatus>
      <ul id="catalogue-list" className="records">
        {events.map((item) => (
          <li key={item.id}>
            <div>
              <strong>
                {item.name}
                {!item.active ? ' · Inativo' : ''}
              </strong>
              <span className="catalogue-date">{compactRange(item)}</span>
              <small>
                <CategoryMark event={item} withLabel /> ·{' '}
                {item.modalities.map((m) => modalityLabels[m]).join(', ')}
              </small>
              <small className="catalogue-source">
                Fonte: <SourceText text={item.evidence} />
              </small>
            </div>
            {canManage ? (
              <Button
                type="button"
                variant="secondary"
                data-edit={item.id}
                disabled={pending}
                onClick={() => edit(item)}
              >
                <Pencil aria-hidden="true" size={18} />
                Editar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {searching && !events.length ? (
        <div className="list-empty">
          <p>Nenhum evento corresponde à busca.</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSearch('');
              // The button leaves with the empty state, so the focus goes back to the search.
              searchInput.current?.focus();
            }}
          >
            Limpar busca
          </Button>
        </div>
      ) : null}
    </CollectionPanel>
  );
}

/**
 * What a change reaches, in editing and under review. Under review, the parecer is reassessed,
 * and only a new pendency, which the campus corrects, sends the calendar back.
 */
function impactMessage({
  reached,
  withNewIssues,
  underReview,
  partial,
}: Awaited<ReturnType<typeof institution.catalogueImpact>>) {
  const atLeast = partial ? 'ao menos ' : '';
  const calendars = (count: number) => `${count} ${count === 1 ? 'calendário' : 'calendários'}`;
  const reach =
    reached && underReview.reached
      ? `${calendars(reached)} em edição e ${underReview.reached} em revisão`
      : underReview.reached
        ? `${calendars(underReview.reached)} em revisão`
        : `${calendars(reached)} em edição`;
  const editing = !reached
    ? []
    : withNewIssues
      ? [`${withNewIssues} em edição ${withNewIssues === 1 ? 'ganha' : 'ganham'} novas pendências.`]
      : ['Nenhum dos em edição conferidos ganha novas pendências.'];
  const review = !underReview.reached
    ? []
    : [
        `${underReview.reached === 1 ? 'O calendário em revisão terá o parecer reavaliado' : 'Os calendários em revisão terão o parecer reavaliado'}${
          underReview.withNewIssues
            ? `; ${underReview.withNewIssues} ${underReview.withNewIssues === 1 ? 'ganha pendência e precisará' : 'ganham pendências e precisarão'} voltar ao campus.`
            : '.'
        }`,
      ];
  return {
    title: `Esta mudança alcança ${atLeast}${reach}`,
    description: [...editing, ...review].join(' '),
  };
}
