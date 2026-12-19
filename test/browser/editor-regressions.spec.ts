import { test, expect } from './test.ts';
import {
  addPeriod,
  savedState,
  selectEditorSection,
  editCampusEvent,
  openCampusEvent,
} from './editor-navigation.ts';
import type {} from '../fixtures/editor-client.ts';

for (const [status, retries] of [
  [409, 0],
  [503, 1],
] as const) {
  test(`a save failing with ${status} offers a retry only when one can help`, async ({
    page,
    fixtureServer,
  }) => {
    await page.goto(await fixtureServer('editor'));
    await expect(page.locator('#weekdays')).toBeVisible();
    await page.evaluate(async (status) => {
      const modulePath = '/test/fixtures/editor-event-drafts-client.ts';
      const { convex } = (await import(modulePath)) as {
        convex: { mutation: () => Promise<unknown> };
      };
      convex.mutation = () =>
        Promise.reject(Object.assign(new Error('Recusa sintética.'), { status }));
    }, status);
    await page.locator('#weekdays input[value="5"]').uncheck();
    await expect(page.locator('#autosave-notice')).toContainText('Recusa sintética.', {
      timeout: 5000,
    });
    // What goes wrong with the save is said in one place: the bar leaves it to the notice.
    await expect(page.locator('.app-bar #autosave-status')).toHaveText('');
    await expect(page.getByRole('button', { name: 'Tentar novamente', exact: true })).toHaveCount(
      retries,
    );
    await expect(page.getByRole('button', { name: 'Sair sem salvar', exact: true })).toBeVisible();
  });
}

test('an open event form adopts a newer confirmed value only while it has no local changes', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.locator('[data-view="events"]').click();
  await editCampusEvent(page, 'local-event');
  await page.locator('#event-more-options > summary').click();
  const category = (value: string) => page.locator(`#event-category [data-choice="${value}"]`);
  await expect(category('evento')).toHaveAttribute('aria-checked', 'true');
  const publishCategory = (value: string) =>
    page.evaluate((next) => {
      const { record } = window.editorTest;
      record.state.events.find((event) => event.id === 'local-event')!.category = next;
      record.version++;
      return window.publishReviewerCalendar();
    }, value);
  await publishCategory('conselho');
  await expect(category('conselho')).toHaveAttribute('aria-checked', 'true');
  await category('feriado').click();
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await publishCategory('evento');
  await expect(category('feriado')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
});

test('a blocked save offers an explicit discard path without trapping navigation', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#weekdays')).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/test/fixtures/editor-event-drafts-client.ts';
    const { convex } = (await import(modulePath)) as {
      convex: { mutation: () => Promise<unknown> };
    };
    convex.mutation = () =>
      Promise.reject(Object.assign(new Error('Há uma versão mais recente.'), { status: 409 }));
  });

  await page.locator('#weekdays input[value="5"]').uncheck();
  await page.locator('#editor-continue').click();
  await expect(page.locator('#autosave-status')).toHaveAttribute('data-state', 'blocked');
  await page.locator('.ui-back-link').click();
  await page.locator('.confirmation-dialog__confirm').click();
  await expect(page.locator('dialog [role="alert"]')).toContainText('versão mais recente');
  await page.locator('.confirmation-dialog__cancel').click();
  await page.getByRole('button', { name: 'Sair sem salvar', exact: true }).click();
  await page.locator('.confirmation-dialog__confirm').click();
  await expect(page).toHaveURL(/\/calendarios$/);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('reverting a field clears unapplied state and annual Saturday selections survive navigation', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await selectEditorSection(page, 'periods');
  await page.locator('[data-edit-organization="integrado"]').click();
  const date = page.locator('#offer-integrado-period-0-start');
  await date.fill('2027-03-01');
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await date.fill('');
  await expect(page.locator('#unapplied-status')).toBeHidden();
  await addPeriod(page, '2027-03-01', '2027-04-30');
  const { saves } = await savedState(page);
  await page.locator('[data-view="days"]').click();
  await expect(page.locator('[data-saturday]')).toHaveCount(52);
  await expect(page.locator('#unapplied-status')).toBeHidden();
  await page.locator('#saturday-dates input[value="2027-03-06"]').check();
  await page.locator('#saturday-dates input[value="2027-04-03"]').check();
  await expect(page.locator('#saturday-summary')).toContainText('2 sábados selecionados');
  await page.locator('#saturday-name').fill('Feira de ciências');

  await expect(page.locator('#unapplied-status')).toBeVisible();
  await page.locator('[data-view="periods"]').click();
  await page.locator('[data-edit-organization="integrado"]').click();
  await page.locator('#offer-integrado-period-0-start').fill('2027-03-02');
  await page.locator('[data-view="events"]').click();
  await page.locator('[data-view="periods"]').click();
  await expect(page.locator('#offer-integrado-period-0-start')).toHaveValue('2027-03-02');
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await page.locator('#offer-integrado-period-0-start').fill('2027-03-01');
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await page.locator('[data-view="days"]').click();
  await expect(page.locator('#saturday-name')).toHaveValue('Feira de ciências');
  for (const date of ['2027-03-06', '2027-04-03']) {
    const checkbox = page.locator(`#saturday-dates input[value="${date}"]`);
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
  }
  await expect(page.locator('#unapplied-status')).toBeHidden();
  await page.locator('.ui-back-link').click();
  await expect(page).toHaveURL(/\/calendarios$/);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(saves);
});

test('selecting a Saturday by keyboard keeps focus on its checkbox', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await addPeriod(page, '2027-03-01', '2027-04-30');
  await selectEditorSection(page, 'days');
  const first = page.locator('#saturday-dates input[value="2027-03-06"]');
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  // The panel renders its fields after the selection; no later frame may move focus there.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(first).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#saturday-dates input[value="2027-03-13"]')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#saturday-summary')).toContainText('2 sábados selecionados');
  await expect(page.locator('#saturday-name')).toHaveValue('');
});

test('printing suggests the calendar file name and restores the page title afterwards', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.locator('[data-view="calendar"]').click();
  const title = await page.title();
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-print-title', document.title);
  });
  await page.locator('#print').click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-print-title',
    /^(rascunho-|enviado-|em-revisao-|devolvido-|revisado-|arquivado-)?calendario-\d{4}-[a-z0-9-]+-v\d+$/,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page).toHaveTitle(title);
});

test('metadata rejects an activity for another modality before applying or saving', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(() => {
    const { record } = window.editorTest;
    record.state.offers = (['integrado', 'graduacao'] as const).map((kind) => ({
      id: kind,
      kind,
      delivery: 'a-conferir' as const,
      organization: 'anual' as const,
    }));
    record.offerKinds = ['integrado', 'graduacao'];
    record.state.offers = record.state.offers.map((offer) => ({
      ...offer,
      stages:
        offer.id === 'graduacao'
          ? {
              status: 'defined',
              perTerm: offer.organization === 'semestral' ? (1 as const) : (2 as const),
            }
          : undefined,
    }));
    record.version++;
    return window.publishReviewerCalendar();
  });
  await page.locator('[data-view="events"]').click();
  await editCampusEvent(page, 'local-event');
  // A campus date has no activity selector, so it cannot be bound to a stage here.
  await expect(page.locator('#event-requirement')).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        window.editorTest.record.state.events.find((event) => event.id === 'local-event')?.activity,
    ),
  ).toBeUndefined();
  expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
});

test('event removal clears its open draft and grouped teacher vacations', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.locator('[data-view="events"]').click();
  await editCampusEvent(page, 'local-event');
  await page.locator('#event-more-options > summary').click();
  await page.locator('#event-category [data-choice="feriado"]').click();
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await page.locator('#close-event-panel').click();
  await openCampusEvent(page, 'local-event');
  await page.locator('[data-remove-event="local-event"]').click();
  await expect(page.locator('#unapplied-status')).toBeHidden();
  await expect(page.locator('#event-form')).toBeHidden();
  await page.locator('[data-view="vacations"]').click();
  for (const [start, end] of [
    ['2027-01-04', '2027-01-20'],
    ['2027-07-01', '2027-07-15'],
  ]) {
    await page.locator('#vacation-add-teacher').click();
    await page.locator('#vacation-start').fill(start!);
    await page.locator('#vacation-end').fill(end!);
    await page.locator('#vacation-apply').click();
  }
  const vacationCount = () =>
    page.evaluate(
      () =>
        window.editorTest.record.state.events.filter((event) => event.category === 'ferias').length,
    );
  await expect.poll(vacationCount).toBe(2);
  // Each period is removed on its own, and Activities leads back to this step.
  await page.locator('[data-remove-vacation]').first().click();
  await expect.poll(vacationCount).toBe(1);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect.poll(vacationCount).toBe(2);
});

test('stage editing and activity changes always reveal the same draft in its destination', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.evaluate(() => {
    const { record } = window.editorTest;
    record.state.offers = record.state.offers.map((offer) => ({
      ...offer,
      stages:
        offer.id === 'integrado'
          ? {
              status: 'defined',
              perTerm: offer.organization === 'semestral' ? (1 as const) : (2 as const),
            }
          : undefined,
    }));
    // A stage inside its cycle; one out of it would be under “Vínculo a conferir”.
    record.state.periods = [
      {
        id: 'year',
        name: 'Ano letivo',
        start: '2027-02-01',
        end: '2027-12-17',
        association: { status: 'defined', offers: ['integrado'], term: 'annual' },
      },
    ];
    record.state.events.push({
      id: 'stage-existing',
      name: 'Primeira etapa salva',
      activity: {
        activityId: 'stage',
        offerId: 'integrado',
        position: { status: 'defined', term: 'annual', number: 1 },
      },
      start: '2027-03-01',
      end: '2027-03-12',
      effect: 'note',
      category: 'limite',
      offers: ['integrado'],
    });
    record.version++;
    return window.publishReviewerCalendar();
  });
  // In the by-date view, an assessment interval leads to the assessment area.
  await selectEditorSection(page, 'events');
  await page.locator('#activity-mode-data').check();
  await page.locator('[data-open-event="stage-existing"]').click();
  await expect(page).toHaveURL(/\/periodos\?.*atividade=stage:stage:annual:1:integrado/);
  await expect(page.locator('#offer-integrado-form')).toBeVisible();
  await page.locator('#offer-integrado-stage-0-end').fill('2027-03-11');
  await selectEditorSection(page, 'events');
  await selectEditorSection(page, 'periods');
  await expect(page.locator('#offer-integrado-stage-0-end')).toHaveValue('2027-03-11');
  await page.locator('#offer-integrado-cancel').click();
  await selectEditorSection(page, 'events');
  await page.locator('#new-event').click();
  await page.locator('#event-name').fill('Novo preenchimento');
  // A new campus date has no activity selector.
  await expect(page.locator('#event-requirement')).toHaveCount(0);
  // The new form stays in the step it was opened from.
  await expect(page).toHaveURL(/\/atividades(\?[^#]*)?$/);
  await expect(page.locator('#event-form')).toBeVisible();
  await expect(page.locator('#event-name')).toHaveValue('Novo preenchimento');
});

test('a newer server ruleset warns before editing, lets local edits save, and offers refresh once clean', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor', { autosave: 'real' }));
  await expect(page.locator('#weekdays')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { versionChecks?: number }).versionChecks = 0;
    window.addEventListener('portal:version-check', () => {
      const target = window as unknown as { versionChecks: number };
      target.versionChecks += 1;
    });
    window.editorTest.record.state.rulesetVersion = 'consup-292-2027-v99';
    return window.publishReviewerCalendar();
  });
  const notice = page.locator('#editor-rules-outdated');
  const refreshButton = notice.getByRole('button', { name: 'Atualizar aplicação' });
  await expect(notice).toBeVisible();
  await expect(refreshButton).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { versionChecks: number }).versionChecks),
  ).toBeGreaterThan(0);

  // While an edit is pending confirmation, the refresh action stays hidden and guidance updates.
  await page.locator('#weekdays input[value="5"]').uncheck();
  await expect(refreshButton).toHaveCount(0);
  await expect(notice).toContainText('Aguarde a confirmação do salvamento');

  // Once autosave confirms, the refresh button returns and reloads the page cleanly.
  await expect
    .poll(() => page.evaluate(() => window.editorTest.calls.saves), { timeout: 5000 })
    .toBe(1);
  await expect(refreshButton).toBeVisible();
  const reloaded = page.waitForEvent('load');
  await refreshButton.click();
  await reloaded;
  await expect(page.locator('#weekdays')).toBeVisible();
});

test('a structured version conflict offers reloading the calendar directly', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#weekdays')).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/test/fixtures/editor-event-drafts-client.ts';
    const { convex } = (await import(modulePath)) as {
      convex: { mutation: () => Promise<unknown> };
    };
    convex.mutation = () =>
      Promise.reject(
        Object.assign(new Error('Há versão mais recente. Reabra o calendário.'), {
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      );
  });

  await page.locator('#weekdays input[value="5"]').uncheck();
  await expect(page.locator('#autosave-status')).toHaveAttribute('data-state', 'blocked');
  const reloadButton = page.getByRole('button', { name: 'Recarregar calendário', exact: true });
  await expect(reloadButton).toBeVisible();
  await reloadButton.click();
  await expect(page.locator('dialog[open]')).toContainText(
    'O que já foi salvo anteriormente permanece no calendário.',
  );
  const reloaded = page.waitForEvent('load');
  await page.locator('.confirmation-dialog__confirm').click();
  await reloaded;
  await expect(page.locator('#weekdays')).toBeVisible();
});
