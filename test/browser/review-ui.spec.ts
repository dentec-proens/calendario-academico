import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import type {} from '../fixtures/review-ui-client.ts';
import {
  blockToggle,
  criterionItem,
  fillNote,
  firstNote,
  openAllBlocks,
  openCriterion,
  openFirstCriterion,
  openItem,
  openReviewTab,
} from './review-tabs.ts';

/**
 * Stops the page's timers, the autosave's among them: from here on only `page.clock.runFor` moves
 * them, so a test acts inside the autosave's wait, or lets it go by, without depending on speed.
 */
async function holdTimers(page: Page) {
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
}

const saves = (page: Page) => page.evaluate(() => window.reviewUiTest.calls.saves);

test('the queue tells how long a submission has waited, only while it waits', async ({
  page,
  fixtureServer,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-26T15:00:00Z'));
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-waiting]').first()).toHaveText('Aguardando há 3 dias');
  await page.evaluate(() => window.reviewUiTest.publishLegacy2027Review());
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await expect(page.locator('[data-waiting]')).toHaveCount(0);
});

test('2027 rules send legacy assessments back to the reviewer and show them beside each criterion', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishLegacy2027Review());
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review]').first().click();
  const ethics = await openCriterion(page, 'XXV');
  await expect(ethics).toContainText('Ética e da Cidadania');
  await expect(ethics.locator('[data-origin]')).toHaveText('A avaliar');
  await expect(ethics.locator('[data-choice="PENDENTE"]')).toHaveAttribute('aria-checked', 'true');
  await expect(ethics.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras sem versão registrada): Atendido — Semana cultural conforme a regra anterior.',
  );
  // The new assessment starts with its own observation; the previous one stays beside it.
  await expect(ethics.locator('textarea')).toHaveValue('');
  await expect(page.locator('#review-stale-notice')).toContainText(
    'todos os critérios voltaram a “A avaliar”',
  );
  await expect(page.locator('[data-review-filter="PENDENTE"]')).toHaveText(
    `A avaliar ${await page.locator('#review-items .review-item').count()}`,
  );
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(0);
});

test('tightened rules reopen only their criteria, keep the others and save as they are assessed', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishTightenedReview());
  await page.getByRole('tab', { name: 'Em análise' }).click();
  const row = page.locator('#review-calendars > li').first();
  await expect(row.locator('[data-review-label]')).toHaveText(
    'Regras alteradas depois da rev. 1 · 1 critério a reavaliar',
  );
  const action = page.locator('[data-open-review="synthetic-review"]');
  await expect(action).toHaveText('Reavaliar parecer');
  await action.click();

  const transfer = await openCriterion(page, 'VIII');
  await expect(transfer.locator('[data-origin]')).toHaveText('A avaliar');
  await expect(transfer.locator('[data-reopened]')).toHaveText('Regra alterada');
  await expect(transfer.locator('[data-choice="PENDENTE"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(transfer.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras v16): Não aplicável — Edital a critério do campus.',
  );
  const annual = await openCriterion(page, 'annual');
  await expect(annual.locator('[data-origin]')).toHaveText('Salvo');
  await expect(annual.locator('[data-choice="ATENDIDO"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-reopened]')).toHaveCount(1);
  await expect(page.locator('[data-review-filter="PENDENTE"]')).toHaveText('A avaliar 1');
  await expect(page.locator('#review-stale-notice')).toHaveText(
    'Revisão desatualizada: as regras mudaram depois do último registro (v17): o critério “Editais de transferência e reingresso” voltou a “A avaliar”, e os demais foram mantidos. A avaliação anterior aparece no critério como referência. Avalie o critério reaberto: o parecer é salvo sozinho.',
  );
  // New rules are assessed criterion by criterion, never confirmed as a whole.
  await expect(page.locator('#review-confirm-reassessment')).toHaveCount(0);
  // Opening is not an edit: nothing waits to be saved, and nothing is.
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');

  // Until the reassessment is saved, the return has no criteria from the parecer.
  await page.locator('[data-lifecycle-action="return"]').click();
  await expect(page.locator('#lifecycle-fill-unavailable')).toHaveText(
    'As regras mudaram depois do parecer salvo: os apontamentos do parecer só entram depois de o parecer ser salvo com os critérios reabertos avaliados.',
  );
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await holdTimers(page);
  await openCriterion(page, 'VIII');
  await transfer.locator('[data-choice="NAO_ATENDIDO"]').click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações por salvar');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(page)).toBe(1);
  const saved = await page.evaluate(() => window.reviewUiTest.calls.lastSave);
  expect(saved?.entries.find((entry) => entry.id === 'VIII')).toEqual({
    id: 'VIII',
    status: 'NAO_ATENDIDO',
    reviewed: true,
    notes: '',
  });
  expect(saved?.entries.find((entry) => entry.id === 'annual')).toEqual({
    id: 'annual',
    status: 'ATENDIDO',
    reviewed: true,
    notes: 'Conferência anterior.',
  });
  expect(saved?.conclusion).toMatch(/^Conclusão anterior do parecerista\./);
  // Saved under the new rules, the parecer is current and keeps the reassessment's context.
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('#review-stale-notice')).toHaveCount(0);
  await expect(transfer.locator('[data-reopened]')).toHaveText('Regra alterada');
  await expect(transfer.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras v16): Não aplicável — Edital a critério do campus.',
  );
  await expect(page.locator('#review-reassessment-notice')).toHaveText(
    'As regras mudaram depois da avaliação anterior, feita com regras v16: o critério “Editais de transferência e reingresso” voltou a “A avaliar”. A avaliação anterior aparece no critério como referência.',
  );
});

test('a reassessment in progress keeps its reopened criteria when the parecer is opened again', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishTightenedReview());
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  const transfer = await openCriterion(page, 'VIII');
  // Any other edit saves the parecer under the new rules, with the transfer still to assess.
  await fillNote(page, 'Observação 21 completa');
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(
    await page.evaluate(() =>
      window.reviewUiTest.calls.lastSave?.entries.find((entry) => entry.id === 'VIII'),
    ),
  ).toMatchObject({ status: 'PENDENTE', reviewed: false });
  // Opened again midway, the saved parecer still tells what was reopened and what it said before.
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await expect(
    page.locator('#review-calendars > li').first().locator('[data-review-label]'),
  ).toHaveText('1 critério reaberto a reavaliar');
  await page.locator('[data-open-review="synthetic-review"]').click();
  await openFirstCriterion(page);
  await expect(firstNote(page)).toHaveValue('Observação 21 completa');
  await openCriterion(page, 'VIII');
  await expect(transfer.locator('[data-reopened]')).toHaveText('Regra alterada');
  await expect(transfer.locator('[data-choice="PENDENTE"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(transfer.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras v16): Não aplicável — Edital a critério do campus.',
  );
  await expect(page.locator('#review-reassessment-notice')).toBeVisible();
  await expect(page.locator('#review-stale-notice')).toHaveCount(0);
  // Reassessing the last criterion keeps the reference beside it.
  await transfer.locator('[data-choice="ATENDIDO"]').click();
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(transfer.locator('[data-reopened]')).toHaveText('Regra alterada');
  await expect(transfer.locator('[data-previous]')).toContainText(
    'Avaliação anterior (regras v16)',
  );
});

test('a new calendar version is confirmed in the notice, never typed again', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => {
    window.reviewUiTest.publishAssessedReview();
    window.reviewUiTest.publishCalendarChange();
  });
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  await expect(page.locator('#review-stale-notice')).toContainText(
    'o calendário ou a base institucional mudou depois do último registro',
  );
  // An edit is saved at once, and the parecer stays outdated until confirmed.
  await fillNote(page, 'Observação 31 completa');
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('#review-stale-notice')).toBeVisible();
  await page.locator('#review-confirm-reassessment').click();
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.confirmations)).toBe(1);
  await expect(page.locator('#review-stale-notice')).toHaveCount(0);
  await expect(page.locator('#review-message')).toContainText('Reavaliação confirmada');
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  await expect(firstNote(page)).toHaveValue('Observação 31 completa');
  expect(await saves(page)).toBe(1);
});

test('concluding an outdated parecer states the reassessment with the decision', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => {
    window.reviewUiTest.publishAssessedReview();
    window.reviewUiTest.publishCalendarChange();
  });
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  const conclude = page.locator('[data-lifecycle-action="conclude"]');
  await expect(conclude).toBeEnabled();
  await conclude.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(
    'O calendário mudou desde a sua avaliação. Confirmo que reavaliei os critérios.',
  );
  await dialog.getByRole('button', { name: 'Concluir revisão' }).click();
  await expect
    .poll(() => page.evaluate(() => window.reviewUiTest.calls.lastTransition))
    .toMatchObject({ action: 'conclude', reassessed: true, reviewRevision: 1 });
  await expect(page.locator('#review-section-tab-exportar')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#review-message')).toContainText('Revisão concluída.');
});

test('returning an outdated parecer asks for the reassessment before the note', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => {
    window.reviewUiTest.publishAssessedReview();
    window.reviewUiTest.publishCalendarChange();
  });
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  await page.locator('[data-lifecycle-action="return"]').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Confirmo que reavaliei os critérios.');
  // Without the confirmation, nothing opens.
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.locator('#lifecycle-return-note')).toHaveCount(0);
  await page.locator('[data-lifecycle-action="return"]').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Confirmo que reavaliei' })
    .click();
  await page.locator('#lifecycle-return-note').fill('Ajuste a semana letiva.');
  await page.locator('.lifecycle-form button[type="submit"]').click();
  await expect
    .poll(() => page.evaluate(() => window.reviewUiTest.calls.lastTransition))
    .toMatchObject({
      action: 'return',
      note: 'Ajuste a semana letiva.',
      reassessed: true,
      reviewRevision: 1,
    });
});

test('direct review separates the rule, the record and the assessment on keyboard and mobile', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait lets the keyboard go through the choices before anything is saved.
  const fixtureUrl = await fixtureServer('review', { autosave: 'real' });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:')) requests.push(request.url());
  });
  await page.setViewportSize({ width: 1360, height: 1000 });
  await page.goto(fixtureUrl);
  await page.locator('[data-open-review]').first().click();
  const item = '#review-items .review-criteria-section:first-child .review-item:first-child';
  const notes = `${item} textarea`;
  const choice = `${item} [data-choice="ATENDIDO"]`;
  await expect(page.locator(notes)).toBeVisible();
  await expect(page.locator(notes)).toBeEnabled();
  await expect(page.locator(`${item} [data-rule]`)).toContainText('pelo menos 200 dias letivos');
  await expect(page.locator(`${item} [data-registered]`)).toContainText(
    /Contagem automática indisponível/,
  );
  await expect(page.locator(`${item} [data-check]`)).toContainText('Carga horária do PPC');
  await expect(page.locator(notes)).toHaveAccessibleName('Observações (opcional)');
  await expect(page.locator(`${item} [role="radiogroup"]`)).toHaveAccessibleName(
    'Avaliação: Dias letivos anuais',
  );
  await expect(page.locator(`${item} [role="radio"]`)).toHaveCount(4);
  await page.locator(choice).focus();
  await page.keyboard.press('Space');
  const selectedBackground = () =>
    page
      .locator(`${item} [role="radio"][aria-checked="true"]`)
      .evaluate((node) => getComputedStyle(node.closest('label')!).backgroundColor);
  const attendedBackground = await selectedBackground();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(`${item} [data-choice="NAO_ATENDIDO"]`)).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const notAttendedBackground = await selectedBackground();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(`${item} [data-choice="NAO_APLICAVEL"]`)).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const notApplicableBackground = await selectedBackground();
  expect(new Set([attendedBackground, notAttendedBackground, notApplicableBackground]).size).toBe(
    3,
  );
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator(choice)).toHaveAttribute('aria-checked', 'true');
  expect(
    await page.evaluate(() => window.reviewUiTest.calls.saves),
    'the autosave waits for the reviewer to settle on a choice',
  ).toBe(0);
  await expect(page.locator(`${item} [data-origin]`)).toContainText(/por salvar/i);
  await page.locator(notes).fill('Avaliação documental registrada.');
  await expect(page.locator(notes)).toHaveValue('Avaliação documental registrada.');
  await expect(page.locator('[data-origin="annual"]'))
    .toHaveText('Salvo')
    .catch(async (cause: unknown) => {
      throw new Error(
        JSON.stringify(
          await page.evaluate(() => ({
            calls: window.reviewUiTest.calls,
            message: document.querySelector('#review-message')?.textContent,
            status: document.querySelector('[data-origin="annual"]')?.textContent,
            invalid: Array.from(document.querySelectorAll(':invalid')).map(
              (element) => element.outerHTML,
            ),
          })),
        ),
        { cause },
      );
    });
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(1);
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review]').first().click();
  // Assessed, the first criterion is no longer where the parecer starts.
  await openFirstCriterion(page);
  await expect(page.locator('[data-origin="annual"]')).toHaveText('Salvo');
  await expect(page.locator(notes)).toHaveValue('Avaliação documental registrada.');
  await page.locator(notes).fill('Observação alterada, com a avaliação mantida.');
  await expect(page.locator(notes)).toHaveValue('Observação alterada, com a avaliação mantida.');
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('[data-origin="annual"]')).toHaveText('Salvo');
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.locator('[data-open-review]').first().click();
  await openFirstCriterion(page);
  await expect(page.locator('[data-origin="annual"]')).toHaveText('Salvo');
  await expect(page.locator(notes)).toHaveValue('Observação alterada, com a avaliação mantida.');
  await page.locator(`${item} [data-choice="PENDENTE"]`).click();
  await expect(page.locator('[data-origin="annual"]')).toHaveText('A avaliar · por salvar');
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
  });
  await page.locator(choice).click();
  await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
  // A failed save must not read as saved.
  await expect(page.locator('#review-message .ui-notice')).toHaveAttribute('data-tone', 'danger');
  expect(
    await page.locator(`${item} [data-origin]`).evaluate((node) => node.textContent ?? ''),
    'failed persistence must retain the pending-save badge',
  ).toMatch(/por salvar/i);
  await page.locator(notes).fill('Nova observação ainda por salvar.');
  await expect(page.locator(notes)).toHaveValue('Nova observação ainda por salvar.');
  await page.locator(notes).focus();
  await page.waitForFunction((notes) => {
    const control = document.querySelector(notes)!;
    const label = control.closest('.ui-field')!.querySelector('.ui-field__label')!;
    return getComputedStyle(label).color === getComputedStyle(control).borderTopColor;
  }, notes);
  expect(await page.locator(notes).evaluate((node) => getComputedStyle(node).boxShadow)).not.toBe(
    'none',
  );
  await openReviewTab(page, 'exportar');
  await page.locator('#edit-conclusion').click();
  await page.locator('#review-conclusion').hover();
  await page.waitForFunction(() => {
    const control = document.querySelector('#review-conclusion')!;
    return (
      getComputedStyle(control.closest('label')!).color === getComputedStyle(control).borderTopColor
    );
  });
  expect(
    await page.locator('#review-conclusion').evaluate((node) => getComputedStyle(node).boxShadow),
  ).not.toBe('none');
  await openReviewTab(page, 'revisao');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await page
      .locator(choice)
      .evaluate((node) => getComputedStyle(node.parentElement!).transitionDuration),
  ).toBe('0s');
  for (const width of [1100, 768, 560, 375, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `no horizontal overflow at ${width}px`,
    ).toBe(false);
    await expect(page.locator(notes)).toHaveValue('Nova observação ainda por salvar.');
  }
  expect(requests, 'isolated UI test cannot contact a real backend').toEqual([]);
  expect(errors).toEqual([]);
});

test('an autosave in flight stays attached to its form while navigating away and back', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await fillNote(page, 'Observação 04 completa');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await expect(page.locator('#review-content')).toHaveCount(0);
  await page.locator('[data-open-review]').first().click();
  await expect(firstNote(page)).toHaveValue('Observação 04 completa');
  await expect(page.locator('.review-save-status')).toHaveText('Salvando…');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(1);
  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(firstNote(page)).toHaveValue('Observação 04 completa');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(1);
});

test('a failure after a review remount retains values and permits an explicit retry', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await fillNote(page, 'Observação 05 completa');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('.review-save-status')).toHaveText('Salvando…');
  await holdTimers(page);
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
    window.reviewUiTest.resolvePendingSave();
  });
  await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
  await expect(firstNote(page)).toHaveValue('Observação 05 completa');
  await expect(page.locator('.review-save-status')).toHaveText('Falha ao salvar');
  // A failure waits for the reviewer: nothing is tried again by itself.
  await page.clock.runFor(2000);
  expect(await saves(page)).toBe(1);
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = false;
  });
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(2);
});

test('an assessment saves by itself, without a notice, and opening a parecer saves nothing', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('#review-items .review-item').first()).toBeVisible();
  await expect(page.locator('.review-save-status')).toHaveText('Ainda não salvo');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(0);
  await page
    .locator('#review-items .review-item')
    .first()
    .locator('[data-choice="ATENDIDO"]')
    .click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(1);
  await expect(page.locator('#review-message')).toBeEmpty();
});

test('what is typed while an autosave is in flight stays and goes in the next save', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await fillNote(page, 'Observação 07');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await expect(page.locator('.review-save-status')).toHaveText('Salvando…');
  await expect(firstNote(page)).toBeEnabled();
  await fillNote(page, 'Observação 07 completa');
  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(firstNote(page)).toHaveValue('Observação 07 completa');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(2);
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação 07 completa',
  );
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.revision)).toBe(1);
});

test('typing after leaving and coming back during a save goes in the next save, without a conflict', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await fillNote(page, 'Observação 08');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('.review-save-status')).toHaveText('Salvando…');
  await fillNote(page, 'Observação 08 completa');
  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  // The save started before leaving is this draft's own: the next one goes against its revision.
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave)).toMatchObject({
    revision: 1,
  });
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação 08 completa',
  );
});

test('typing during a save, leaving and coming back after it ended goes in the next save, without a conflict', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await fillNote(page, 'Observação 12');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await fillNote(page, 'Observação 12 completa');
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await expect(page.locator('#review-content')).toHaveCount(0);
  // The save ends with no form of the parecer on the page: it is read back and left for the next.
  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(1);
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  await expect(firstNote(page)).toHaveValue('Observação 12 completa');
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave)).toMatchObject({
    revision: 1,
  });
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação 12 completa',
  );
});

test('a save never shows itself as a change from another session', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await expect(firstNote(page)).toBeEnabled();
  // Any appearance counts, even one gone before the next check.
  await page.evaluate(() => {
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (
            node instanceof Element &&
            (node.id === 'review-remote-notice' || node.querySelector('#review-remote-notice'))
          )
            document.documentElement.dataset.remoteNotice = 'shown';
    }).observe(document.body, { childList: true, subtree: true });
  });
  for (const [index, value] of ['Observação 14', 'Observação 14 completa'].entries()) {
    await fillNote(page, value);
    await expect.poll(() => saves(page)).toBe(index + 1);
    await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  }
  // The live query showed each save before it returned: nothing was read back.
  expect(await page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(0);
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.revision)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.dataset.remoteNotice)).toBeUndefined();
});

test('a save neither read back nor shown live goes on from the revision it created', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await fillNote(page, 'Observação 10');
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  // The read fails before the live query shows the save: what was sent stands for the parecer.
  await page.evaluate(() => {
    window.reviewUiTest.calls.failReads = 1;
    window.reviewUiTest.calls.deferLiveAfterSave = true;
  });
  await fillNote(page, '23354.000010/2027');
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(1);
  await fillNote(page, 'Observação 10 completa');
  await expect.poll(() => saves(page)).toBe(3);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.revision)).toBe(2);
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  await expect(page.locator('#review-message')).toBeEmpty();
});

test('a first save not read back nor shown live is read once more', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  // A first save has no parecer to stand for: the second read brings it.
  await page.evaluate(() => {
    window.reviewUiTest.calls.failReads = 1;
    window.reviewUiTest.calls.deferLiveAfterSave = true;
  });
  await fillNote(page, 'Observação 15');
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(2);
  await fillNote(page, 'Observação 15 completa');
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.revision)).toBe(1);
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  await expect(page.locator('#review-message')).toBeEmpty();
});

test('a calendar changed while saving goes on saving and asks for the reassessment', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
    window.reviewUiTest.calls.changeAfterSave = true;
  });
  await fillNote(page, 'Observação 11');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await fillNote(page, 'Observação 11 completa');
  await holdTimers(page);
  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  await expect(page.locator('#review-message')).toContainText(
    'mudaram enquanto o parecer era salvo',
  );
  await page.clock.runFor(2000);
  await expect.poll(() => saves(page)).toBe(2);
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave)).toMatchObject({
    calendarVersion: 2,
  });
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação 11 completa',
  );
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('#review-stale-notice')).toBeVisible();
  await expect(page.locator('#review-confirm-reassessment')).toBeVisible();
});

test('a failed save of a parecer a colleague then takes waits without offering a retry', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
  });
  await fillNote(page, 'Observação do rascunho local');
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishAssignee('Fulana'));
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer com Fulana: assuma-o para salvar as alterações guardadas.',
  );
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0);
  await expect(firstNote(page)).toHaveValue('Observação do rascunho local');
});

test('after new rules, an assessment saves by itself without a confirmation', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishLegacy2027Review());
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review]').first().click();
  await holdTimers(page);
  await page
    .locator('#review-items .review-item')
    .first()
    .locator('[data-choice="ATENDIDO"]')
    .click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações por salvar');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
});

test('review refreshes a pristine snapshot and saves nothing over a remote change to a draft', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait leaves room for the remote change to arrive before the autosave.
  await page.goto(await fixtureServer('review', { autosave: 'real' }));
  await page.locator('[data-open-review]').first().click();
  await fillNote(page, 'Observação inicial');
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(1);
  await page.evaluate(() =>
    window.reviewUiTest.publishReview('Observação atualizado na revisão 2'),
  );
  await expect(firstNote(page)).toHaveValue('Observação atualizado na revisão 2');
  // The remote change arrives inside the autosave's wait.
  await holdTimers(page);
  await fillNote(page, 'Observação do rascunho local');
  await page.evaluate(() =>
    window.reviewUiTest.publishReview('Observação atualizado na revisão 3'),
  );
  await expect(firstNote(page)).toHaveValue('Observação do rascunho local');
  await expect(page.locator('#review-remote-notice')).toContainText('mudou em outra sessão');
  await expect(page.locator('.review-save-status')).toHaveText('Falha ao salvar');
  // More than the autosave's wait goes by: the draft is never written over the newer revision.
  await page.clock.runFor(3000);
  expect(await saves(page)).toBe(1);
  await expect(firstNote(page)).toHaveValue('Observação do rascunho local');
  // Changing the calendar's situation points to the way out.
  await page.locator('[data-lifecycle-action="return"]').click();
  await expect(page.locator('#review-message')).toHaveText(
    'O parecer mudou em outra sessão: use “Descartar e usar a versão atual”, no aviso acima, antes de mudar a situação do calendário.',
  );
  // Discarding, once confirmed, takes the current version and saves nothing.
  await page.locator('#review-discard-remote').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Descartar e usar a versão atual' })
    .click();
  await expect(firstNote(page)).toHaveValue('Observação atualizado na revisão 3');
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await page.clock.runFor(3000);
  expect(await saves(page)).toBe(1);
  // The discarded draft does not come back when the parecer is opened again.
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review="synthetic-review"]').click();
  await expect(firstNote(page)).toHaveValue('Observação atualizado na revisão 3');
});

test('the review list states each parecer and names the next step', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishRelease());
  const row = page.locator('#review-calendars > li').first();
  const action = page.locator('[data-open-review="synthetic-review"]');
  await expect(row.locator('[data-review-label]')).toHaveText('Parecer não iniciado');
  await expect(row.locator('[data-review-assignee]')).toHaveText('Sem parecerista');
  await expect(action).toHaveText('Ver parecer');
  await page.locator('[data-assume-review="synthetic-review"]').click();
  await expect(page.locator('#review-assignee')).toHaveText('você');
  const item = page.locator('#review-items .review-item').first();
  await item.locator('[data-choice="ATENDIDO"]').click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  // Saving started the review, so the calendar left the first tab.
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await expect(row.locator('[data-review-label]')).toHaveText(
    /^Em andamento · 1 de \d+ critérios avaliados$/,
  );
  await expect(row).toContainText('Rev. 1');
  await expect(row.locator('[data-review-assignee]')).toContainText('(você)');
  await expect(action).toHaveText('Continuar parecer');
  await page.locator('[data-release-review="synthetic-review"]').click();
  await expect(row.locator('[data-review-assignee]')).toHaveText('Sem parecerista');
});

test('the quick "Somente meus pareceres" filter narrows the funnel and survives opening a parecer', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishRelease());
  // Without a choice in the address, the list opens on what awaits review.
  await expect(page.locator('#review-tab-enviado')).toHaveAttribute('aria-selected', 'true');
  const mineChip = page.locator('[data-quick-filter="meus"]');
  await mineChip.click();
  await expect(mineChip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#review-message')).toContainText('para este parecerista');
  await mineChip.click();
  await expect(mineChip).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-assume-review="synthetic-review"]').click();
  await expect(page.locator('#review-assignee')).toHaveText('você');
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await mineChip.click();
  await expect(page.locator('[data-open-review="synthetic-review"]')).toBeVisible();
  // The trail of a parecer opened here returns with the reviewer filter preserved.
  await page.locator('[data-open-review="synthetic-review"]').click();
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await expect(mineChip).toHaveAttribute('aria-pressed', 'true');
});

test('a parecer nobody holds is read only until the reviewer assumes it', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => window.reviewUiTest.publishRelease());
  await expect(page.locator('#review-unassigned-notice')).toContainText(
    'Assuma o parecer para avaliá-lo.',
  );
  const choice = page
    .locator('#review-items .review-item')
    .first()
    .locator('[data-choice="ATENDIDO"]');
  await expect(choice).toBeDisabled();
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer sem responsável: assuma-o para alterar.',
  );
  // Assuming is the one action in evidence, and what opens the parecer for assessing.
  await page.locator('#review-unassigned-notice').getByRole('button').click();
  await expect(page.locator('#review-assignee')).toHaveText('você');
  await choice.click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
});

test('a parecer held by a colleague is read only until assumed, and keeps the draft', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait leaves the draft unsaved when the colleague takes the parecer.
  const origin = new URL(await fixtureServer('review', { autosave: 'real' })).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const note = firstNote(page);
  await expect(note).toBeEnabled();
  // The colleague takes the parecer inside the autosave's wait.
  await holdTimers(page);
  await fillNote(page, 'Observação do rascunho local');
  await page.evaluate(() => window.reviewUiTest.publishAssignee('Fulana'));
  await expect(page.locator('#review-assignee')).toHaveText('Fulana');
  await expect(note).toBeDisabled();
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer com Fulana: assuma-o para salvar as alterações guardadas.',
  );
  // More than the autosave's wait goes by: someone else's parecer is never written.
  await page.clock.runFor(3000);
  expect(await saves(page)).toBe(0);
  await page.locator('#assume-review').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Assumir parecer' }).click();
  await expect(page.locator('#review-assignee')).toHaveText('você');
  await expect(note).toBeEnabled();
  await expect(note).toHaveValue('Observação do rascunho local');
  await page.clock.runFor(2000);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação do rascunho local',
  );
});

test('changes kept while a colleague held the parecer wait, once released, to be assumed', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait leaves the draft unsaved when the colleague takes the parecer.
  const origin = new URL(await fixtureServer('review', { autosave: 'real' })).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const note = firstNote(page);
  await expect(note).toBeEnabled();
  await holdTimers(page);
  await fillNote(page, 'Observação guardado durante a consulta');
  await page.evaluate(() => window.reviewUiTest.publishAssignee('Fulana'));
  await expect(note).toBeDisabled();
  await page.clock.runFor(3000);
  // Released, the parecer is nobody's: still read only, with what was typed kept for assuming it.
  await page.evaluate(() => window.reviewUiTest.publishRelease());
  await expect(page.locator('#review-assignee')).toHaveText('Sem responsável');
  await expect(note).toBeDisabled();
  await expect(note).toHaveValue('Observação guardado durante a consulta');
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer sem responsável: assuma-o para salvar as alterações guardadas.',
  );
  await page.clock.runFor(3000);
  expect(await saves(page)).toBe(0);
  await page.locator('#assume-review').click();
  await expect(page.locator('#review-assignee')).toHaveText('você');
  await expect(note).toBeEnabled();
  await page.clock.runFor(2000);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSave?.entries[0]?.notes)).toBe(
    'Observação guardado durante a consulta',
  );
});

test('a suggestion waits for the reviewer, who may filter what is left to assess', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishCountedCalendar());
  await page.locator('[data-open-review]').first().click();
  const items = page.locator('#review-items .review-item');
  await expect(items.first()).toBeVisible();
  const total = await items.count();
  const criterion = await openCriterion(page, 'semester');
  await expect(criterion.locator('[data-suggestion]')).toContainText('Sugestão do sistema');
  await expect(criterion.locator('[data-choice="PENDENTE"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const index = page.locator('#review-index');
  await index.locator('[data-review-filter="PENDENTE"]').click();
  await expect(index.locator('[data-review-filter="PENDENTE"]')).toHaveText(`A avaliar ${total}`);
  // Assessing keeps the criterion in the list, with the observation at hand for what is missing.
  await criterion.locator('[data-choice="NAO_ATENDIDO"]').click();
  await expect(criterion).toBeVisible();
  await expect(criterion.locator('textarea')).toBeVisible();
  await expect(index.locator('[data-review-filter="PENDENTE"]')).toHaveText(
    `A avaliar ${total - 1}`,
  );
  await expect(index.locator('[data-review-filter="PENDENTE"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Saving keeps the list still; choosing the filter again renews it.
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(criterion.locator('[data-origin]')).toHaveText('Salvo');
  await expect(criterion).toBeVisible();
  await index.locator('[data-review-filter="PENDENTE"]').click();
  await expect(criterion).toBeHidden();
  await index.locator('[data-review-filter="all"]').click();
  await expect(criterion).toBeVisible();
});

test('the list says what the review does not assess, and warns of an unconfirmed scope', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('#review-scope-warning')).toContainText('Escopo da norma a confirmar');
  await page.locator('.review-not-evaluated summary').click();
  await expect(page.locator('.review-not-evaluated')).toContainText('Art. 15');
});

test('coverage reads by activity, without optional activities that have nothing to assess', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishCountedCalendar());
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('#review-scope-warning')).toHaveCount(0);
  await openCriterion(page, 'XVI');
  const family = page.locator('[data-registered="XVI"]');
  await expect(family.locator('.review-line')).toHaveCount(1);
  // What the norm asks reads with the rule; the records say only what was registered.
  await expect(page.locator('[data-rule="XVI"] .review-item__scope')).toContainText(
    /^Obrigatória para /,
  );
  await expect(family).not.toContainText('Obrigatória');
  // Many activities keep open what has no date or a warning, as the partial results of each stage
  // (Art. 11, IX), none registered yet; the rest, all dated, read behind a count.
  await openCriterion(page, 'IX');
  const results = page.locator('[data-registered="IX"]');
  await expect(results.locator('.review-line__dates')).toHaveText(Array(13).fill('sem data'));
  await openCriterion(page, 'I');
  const stages = page.locator('[data-registered="I"] .review-item__coverage-all');
  await expect(stages.locator('summary')).toHaveText('Ver os 13 itens, todos com data registrada');
  await stages.locator('summary').click();
  await expect(stages.locator('.review-line__dates').first()).toBeVisible();
});

test('a long list keeps open the line without date, under the name of its offer', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishStagesMissingOne());
  await page.locator('[data-open-review]').first().click();
  await openCriterion(page, 'IX');
  const results = page.locator('[data-registered="IX"]');
  // Open, only the stage without date; its offer is named, as the other offers are in the list.
  const open = results.locator(':scope > .review-item__offer-group');
  await expect(open.locator('.review-item__offer-label')).toHaveText(['Licenciatura em Química']);
  await expect(open.locator('.review-line__label')).toHaveText([
    /de cada etapa — trimestral — 3ª etapa$/,
  ]);
  await expect(open.locator('.review-line__dates')).toHaveText(['sem data']);
  const rest = results.locator('.review-item__coverage-all');
  await expect(rest.locator('summary')).toHaveText('Ver os outros 12 itens, com data registrada');
  await rest.locator('summary').click();
  await expect(rest.locator('.review-item__offer-label')).toHaveText([
    'Técnico integrado',
    'Licenciatura em Química',
    'Engenharia Elétrica',
    'Tecnologia em Análise de Sistemas',
  ]);
});

test('a closed parecer shows a suggestion saved long ago as a proposal, not as an assessment', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-items')).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishSavedSuggestion());
  await page.reload();
  await page.evaluate(() => window.reviewUiTest.publishSavedSuggestion());
  const first = page.locator('#review-items .review-item').first();
  await expect(first.locator('[data-origin]')).toHaveText('Proposta automática, não confirmada');
  await expect(first.locator('[data-choice="ATENDIDO"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-review-filter="PENDENTE"]')).toHaveText(
    `A avaliar ${await page.locator('#review-items .review-item').count()}`,
  );
});

for (const width of [1360, 390]) {
  test(`an internal date is listed apart, with the Interna badge, never as a related record at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(await fixtureServer('review'));
    await page.evaluate(() => window.reviewUiTest.publishInternalDates());
    await page.locator('[data-open-review]').first().click();
    const item = await openCriterion(page, 'XXVI');
    const related = item.locator('.review-item__records:not([data-internal-dates])');
    await expect(related.locator('.review-line__label')).toHaveText([
      'Semana Cultural Interescolar',
    ]);
    await expect(related.locator('.review-line__dates')).toHaveText(['5 out']);
    const internal = item.locator('[data-internal-dates="XXVI"]');
    await expect(internal.locator('summary')).toHaveText(
      'Datas internas do campus, só para consulta (1)',
    );
    await internal.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(internal.locator('li')).toHaveCount(1);
    await expect(internal.locator('li')).toContainText('Ensaio da Semana Cultural');
    await expect(internal.locator('li [data-internal-badge]')).toHaveText('Interna');
    await expect(internal).toContainText('não comprovam o critério');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('a date written in a criterion leads to itself, not to another date of the same day', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1360, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishInternalDates());
  await page.locator('[data-open-review]').first().click();
  const item = await openCriterion(page, 'XXVI');
  const card = page.locator('#review-date-card');
  // The official date and the internal one fall on the same day.
  await item
    .locator('.review-item__records:not([data-internal-dates])')
    .getByRole('button', { name: 'Ver 5 out no calendário' })
    .click();
  await expect(card).toHaveAccessibleName('Semana Cultural Interescolar');
  const internal = item.locator('[data-internal-dates="XXVI"]');
  await internal.locator('summary').click();
  await internal.getByRole('button', { name: 'Ver 5 out no calendário' }).click();
  await expect(card).toHaveAccessibleName('Ensaio da Semana Cultural');
});

for (const width of [1360, 390]) {
  test(`holidays read by date, each tagged with who set or moved it, at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(await fixtureServer('review'));
    await page.evaluate(() => window.reviewUiTest.publishHolidays());
    await page.locator('[data-open-review]').first().click();
    const item = await openCriterion(page, 'II');
    // Without links, the dates found by name are what the calendar shows: open, by date.
    const related = item.locator('[data-records="related"]');
    await expect(related.locator('.review-line__label')).toHaveText([
      'Confraternização Universal',
      'Recesso acadêmico e administrativo',
      'Carnaval',
      'Feriado - Padroeira do município',
      'Dia do Professor',
      'Natal',
    ]);
    await expect(related.locator('.review-line__dates')).toHaveText([
      '1 jan',
      '8 fev',
      '9 fev',
      '8 set',
      '13 out',
      '25 dez',
    ]);
    await expect(related.locator('[data-category-tag]')).toHaveText([
      'Feriado',
      'Recesso acadêmico e administrativo',
      'Feriado',
      'Feriado',
      'Feriado',
    ]);
    await expect(related.locator('[data-origin-tag]')).toHaveText([
      'institucional',
      'institucional',
      'institucional',
      'do campus',
      'Ajustada pelo campus; institucional: 15 out',
      'institucional',
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

for (const width of [1360, 390]) {
  test(`activities read with their dates by offer, a repeated deadline in one line at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(await fixtureServer('review'));
    await page.evaluate(() => window.reviewUiTest.publishResultsPerOffer());
    await page.locator('[data-open-review]').first().click();
    const registered = (id: string) => page.locator(`[data-registered="${id}"]`);
    // Each offer reads its own stages, under the activity's title, with the date on each stage.
    await openCriterion(page, 'IX');
    const partial = registered('IX');
    await expect(
      partial.locator(':scope > .review-item__offer-group > .review-item__offer-label'),
    ).toHaveText(['Técnico integrado', 'Licenciatura em Química']);
    await expect(partial.locator('.review-lines__title')).toHaveText([
      /de cada etapa — bimestral$/,
      /de cada etapa — trimestral$/,
    ]);
    const integrated = partial.locator('.review-item__offer-group').first();
    await expect(integrated.locator('.review-line__label')).toHaveText([
      '1ª etapa',
      '2ª etapa',
      '3ª etapa',
      '4ª etapa',
    ]);
    await expect(integrated.locator('.review-line__dates')).toHaveText([
      '11 mai',
      '3 set',
      'sem data',
      'sem data',
    ]);
    // A date named otherwise than its activity keeps its name under the line.
    await expect(integrated.locator('.review-line__name').first()).toHaveText(
      'Prazo de lançamento dos resultados da 1ª etapa',
    );
    // An unlinked deadline repeated in three dates reads as one line; with a required activity
    // still without date, the other dates open by themselves.
    await openCriterion(page, 'X');
    const final = registered('X');
    await expect(final.locator('.review-line__dates').first()).toHaveText('sem data');
    const other = final.locator('[data-records="other"]');
    await expect(other).toHaveAttribute('open', '');
    await expect(other.locator('summary')).toHaveText('Outras datas que podem atender (3)');
    // Nothing else says which offers a date found by name reaches: its offers are named.
    await expect(other.locator('.review-item__offer-label')).toHaveText([
      'Técnico integrado e Licenciatura em Química',
    ]);
    await expect(other.locator('.review-line__label')).toHaveText([
      'Prazo de lançamento do resultado final — ano letivo',
    ]);
    await expect(other.locator('.review-line__dates')).toHaveText(['2 jun, 27 set e 17 dez']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('the funnel cards show live counts for every active review stage', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await expect(page.locator('[data-queue-count="enviado"]')).toHaveText('1');
  await expect(page.locator('[data-queue-count="em_revisao"]')).toHaveText('0');
  await expect(page.locator('[data-queue-count="devolvido"]')).toHaveText('0');
  await expect(page.locator('[data-queue-count="revisado"]')).toHaveText('0');
});

test('the parecer opens with its state and offers exporting once a review is saved', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('[data-review-filter="PENDENTE"]')).toHaveText(/^A avaliar \d+$/);
  // The synthetic calendar has no periods, so the count is unavailable and the notice says why.
  await expect(page.locator('#review-conflicts-notice')).toContainText('Contagem indisponível');
  await expect(page.locator('#review-status')).toContainText('Envio 1');
  // Exporting has a tab of its own, with the document always in view once there is one.
  await openReviewTab(page, 'exportar');
  const panel = page.getByRole('region', { name: 'Parecer salvo' });
  await expect(panel.locator('#review-export-empty')).toContainText('ainda não foi salvo');
  await expect(panel.getByRole('button', { name: 'Copiar', exact: true })).toHaveCount(0);
  await openReviewTab(page, 'revisao');
  await fillNote(page, 'Observação 06 completa');
  await openReviewTab(page, 'exportar');
  await expect(panel.locator('#review-preview')).toBeVisible();
  for (const name of ['Copiar', 'Baixar HTML', 'Baixar TXT'])
    await expect(panel.getByRole('button', { name, exact: true })).toBeEnabled();
  // The tab is in the address: a reload opens the same part of the parecer.
  await expect(page).toHaveURL(/aba=exportar/);
  await page.reload();
  await expect(page.locator('#review-section-tab-exportar')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#review-process')).toBeVisible();
  await openReviewTab(page, 'revisao');
  await expect(page).not.toHaveURL(/aba=/);
  await expect(page.locator('#review-items')).toBeVisible();
});

test('a resubmission says what changed and opens the comparison on request', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const panel = page.locator('#review-comparison-panel');
  const tab = page.locator('#review-section-tab-envios');
  await expect(panel).toBeHidden();
  await page.evaluate(() => window.reviewUiTest.publishResubmission());
  // The changes have a tab of their own, which says how many they are.
  await expect(tab).toHaveText('Envios · 1 alteração');
  await expect(panel).toBeHidden();
  await tab.click();
  await expect(page).toHaveURL(/aba=envios/);
  await expect(panel).toBeVisible();
  const title = page.locator('#submission-comparison-title');
  await expect(title).toHaveText('Alterações desde o envio 1');
  // The return is told in the submission it was decided on.
  const returned = panel.locator('[data-submission="1"]');
  await expect(returned).toContainText('Devolvido');
  await expect(returned).toContainText('Ajustar a semana letiva.');
  await expect(panel.locator('[data-submission="2"]')).toContainText('Este envio');
  // The base is chosen in the list; without one, the tab no longer states a count.
  const compare = panel.getByRole('button', { name: 'Comparar com o envio 1' });
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  await compare.click();
  await expect(title).toHaveText('Sem comparação');
  await expect(title).toBeFocused();
  await expect(tab).toHaveText('Envios');
  await compare.click();
  await expect(title).toHaveText('Alterações desde o envio 1');
  await expect(tab).toHaveText('Envios · 1 alteração');
  await openReviewTab(page, 'revisao');
  await expect(panel).toBeHidden();
});

test('a submission after withdrawn ones says why there is nothing to compare', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => window.reviewUiTest.publishAfterWithdrawals());
  await openReviewTab(page, 'envios');
  const panel = page.locator('#review-comparison-panel');
  await expect(page.locator('#submission-comparison-title')).toHaveText('Sem base para comparar');
  await expect(panel).toContainText('Os envios anteriores foram recolhidos pelo campus');
  // The withdrawn submissions are gathered, and none is offered as a base.
  await expect(panel.locator('.submission-run summary')).toHaveText(
    'Envios 1–2 · recolhidos pelo campus',
  );
  await expect(panel.getByRole('button', { name: /^Comparar com/ })).toHaveCount(0);
});

test('a resubmission marks the criteria of the return it answers and filters by them', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  // A first submission has no return behind it.
  await expect(page.locator('#review-items .review-item').first()).toBeVisible();
  await expect(page.locator('[data-review-filter="returned"]')).toHaveCount(0);
  await page.evaluate(() => window.reviewUiTest.publishAnsweredReturn());
  await expect(page.locator('#review-section-tab-envios')).toHaveText('Envios · 1 alteração');
  const returned = page.locator('[data-review-filter="returned"]');
  await expect(returned).toHaveText('Devolvidos 2');
  const criterion = await openCriterion(page, 'VI');
  await expect(criterion.locator('[data-returned="VI"]')).toHaveText('Devolvido no envio 1');
  await expect(criterion.locator('[data-returned-note="VI"]')).toHaveText(
    'Na devolução do envio 1: Falta o prazo.',
  );
  await returned.click();
  await expect(page.locator('#review-items .review-item:visible')).toHaveCount(2);
  // The submission that was returned names the criteria of that return beside its note.
  await openReviewTab(page, 'envios');
  await expect(page.locator('#submission-history [data-submission="1"]')).toContainText(
    'Atas do CGPC e do Codic',
  );
});

test('a failed save can be tried again from the fixed bar along the long list of criteria', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
  });
  const item = page.locator('#review-items .review-item').nth(10);
  await openItem(item);
  await item.locator('[data-choice="ATENDIDO"]').click();
  await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
  await expect(page.locator('#review-message')).toBeInViewport();
  const retry = page.getByRole('button', { name: 'Tentar novamente' });
  await expect(retry).toBeInViewport();
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = false;
  });
  await retry.click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('.review-save-status')).toBeInViewport();
});

test('the calendar, the progress, the outcome and the save stay in view along the criteria', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const bar = page.getByRole('banner');
  const progress = bar.locator('#review-section-tab-revisao');
  await expect(page.locator('#review-index')).toBeVisible();
  const total = await page.locator('#review-items .review-item').count();
  const reviewed =
    total - Number((await page.locator('[data-review-filter="PENDENTE"] strong').textContent())!);
  await openAllBlocks(page);
  const item = page.locator('#review-items .review-item').nth(10);
  await item.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(bar.locator('#review-heading')).toBeInViewport();
  await expect(bar.locator('#review-status')).toContainText('Envio 1');
  await expect(progress).toHaveText(`Revisão ${reviewed}/${total}`);
  // The count follows the assessment before it is saved; the outcome shows under the bar.
  await openItem(item);
  await item.locator('[data-choice="ATENDIDO"]').click();
  await expect(progress).toHaveText(`Revisão ${reviewed + 1}/${total}`);
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
  });
  await item.locator('[data-choice="NAO_ATENDIDO"]').click();
  const message = page.locator('#review-message');
  await expect(message).toContainText('Falha sintética ao salvar');
  await expect(message).toBeInViewport({ ratio: 1 });
  const [top, note] = await Promise.all([bar.boundingBox(), message.boundingBox()]);
  expect(note!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
  await expect(page.locator('.review-bar .review-save-status')).toBeInViewport();
  // Without the calendar, the outcome stays in view over the list, clear of the way back to it.
  const toggle = page.locator('.review-calendar__toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(message).toContainText('Falha sintética ao salvar');
  await expect(message).toBeInViewport({ ratio: 1 });
  const [over, corner] = await Promise.all([message.boundingBox(), toggle.boundingBox()]);
  expect(over!.x + over!.width).toBeLessThanOrEqual(corner!.x);
});

test('a resubmission says which one it is and what changed, also on a narrow screen', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 540, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => window.reviewUiTest.publishResubmission());
  // The fixture's resubmission is the second, compared with the returned first.
  await expect(page.locator('#review-status')).toContainText('Envio 2');
  await expect(page.locator('#review-section-tab-envios')).toHaveText('Envios · 1 alteração');
  // Every part of the parecer fits the width, and the decisions wait at the foot along the list.
  for (const tab of await page
    .getByRole('tablist', { name: 'Partes do parecer' })
    .getByRole('tab')
    .all())
    await expect(tab).toBeInViewport({ ratio: 1 });
  await openAllBlocks(page);
  await page.locator('#review-items .review-item').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.review-bar')).toBeInViewport({ ratio: 1 });
});

test('concluding states why it is unavailable until the review allows it', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait keeps the reason in view while the autosave is pending.
  const origin = new URL(await fixtureServer('review', { autosave: 'real' })).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishStatus('em_revisao'));
  const conclude = page.locator('[data-lifecycle-action="conclude"]');
  const reason = page.locator('#lifecycle-conclude-unavailable');
  await expect(conclude).toBeDisabled();
  await expect(reason).toContainText('Salve o parecer deste envio');
  const item = page.locator('#review-items .review-item').first();
  await item.locator('[data-choice="ATENDIDO"]').click();
  await expect(reason).toContainText('Aguarde o parecer ser salvo antes de concluir a revisão.');
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(reason).toContainText(/^Faltam \d+ critérios:/);
  await expect(conclude).toBeDisabled();
});

test('pendencies only the campus corrects are counted by the decision and listed with the criteria', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  const issues = [
    'Técnico integrado — Publicação dos editais de transferência interna e externa, reingresso e portadores de diploma: vincule um evento com datas no roteiro de atividades.',
    'Graduação — Férias docentes: informe o período.',
  ];
  await page.evaluate((list) => {
    window.reviewUiTest.publishStatus('em_revisao');
    window.reviewUiTest.publishContentIssues(list);
  }, issues);
  await expect(page.locator('.review-bar [data-lifecycle-action="conclude"]')).toBeDisabled();
  await expect(page.locator('#lifecycle-conclude-unavailable')).toHaveText(
    'Há 2 pendências que só o campus corrige: devolva o calendário.',
  );
  await expect(page.locator('#review-content-issues li')).toHaveText(issues);
  // The reason is one line under the decisions, so the bar stays as short as without it.
  const bar = page.locator('.review-bar');
  const decision = page.locator('.review-bar [data-lifecycle-action="return"]');
  const [barBox, decisionBox, reasonBox] = await Promise.all([
    bar.boundingBox(),
    decision.boundingBox(),
    page.locator('#lifecycle-conclude-unavailable').boundingBox(),
  ]);
  expect(reasonBox!.height).toBeLessThan(decisionBox!.height);
  expect(barBox!.height).toBeLessThan(decisionBox!.height * 2.5);
});

test('the foot leads to the next criterion to assess, past a closed block and a filter', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  const items = page.locator('#review-items .review-item');
  const next = page.locator('.review-bar #review-next');
  const openTitle = () =>
    page.locator('#review-items .review-item__toggle[aria-expanded="true"]').textContent();
  // The list opens on the first to assess, so the step goes to the second and takes the focus.
  await expect(items.nth(0).locator('.review-item__toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await next.click();
  const second = items.nth(1).locator('.review-item__toggle');
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await expect(second).toBeFocused();
  // An assessed criterion is stepped over, whatever the filter shows and with its block closed.
  await items.nth(1).locator('[data-choice="ATENDIDO"]').click();
  await page.locator('[data-review-filter="ATENDIDO"]').click();
  const before = await openTitle();
  await next.click();
  const third = items.nth(2).locator('.review-item__toggle');
  await expect(third).toHaveAttribute('aria-expanded', 'true');
  await expect(third).toBeFocused();
  await expect(third).toBeInViewport({ ratio: 1 });
  expect(await openTitle()).not.toBe(before);
  // The step belongs to the list: another part of the parecer has no next criterion to show.
  await page.getByRole('tab', { name: 'Parecer para o SEI' }).click();
  await expect(page.locator('.review-bar [data-lifecycle-action]').first()).toBeVisible();
  await expect(next).toHaveCount(0);
});

test('an unmet criterion moves the emphasis to returning, with the buttons in place', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishAssessedReview());
  const actions = page.locator('.review-bar [data-lifecycle-action]');
  const conclude = page.locator('.review-bar [data-lifecycle-action="conclude"]');
  const giveBack = page.locator('.review-bar [data-lifecycle-action="return"]');
  await expect(conclude).toBeEnabled();
  await expect(conclude).toHaveClass(/ui-button--primary/);
  await expect(giveBack).toHaveClass(/ui-button--secondary/);
  const order = await actions.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute('data-lifecycle-action')),
  );
  await page
    .locator('#review-items .review-item')
    .first()
    .locator('[data-choice="NAO_ATENDIDO"]')
    .click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(conclude).toBeDisabled();
  await expect(page.locator('#lifecycle-conclude-unavailable')).toHaveText(
    'Há critério não atendido: o calendário só pode ser devolvido ao campus.',
  );
  await expect(giveBack).toHaveClass(/ui-button--primary/);
  await expect(conclude).toHaveClass(/ui-button--secondary/);
  expect(
    await actions.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('data-lifecycle-action')),
    ),
  ).toEqual(order);
});

test('concluding moves to Parecer para o SEI, keeps the conclusion editable in revisado and locks it on publication', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishAssessedReview());
  await page.locator('.review-bar [data-lifecycle-action="conclude"]').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('critérios são fechados');
  await dialog.getByRole('button', { name: 'Concluir revisão' }).click();

  // Switches straight to "Parecer para o SEI" with guidance for the SEI step.
  await expect(page.locator('#review-section-tab-exportar')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#review-message')).toContainText(
    'Revisão concluída. Ajuste a conclusão e o processo SEI abaixo',
  );
  await expect(page.locator('.review-bar [data-lifecycle-action="reopen"]')).toHaveClass(
    /ui-button--secondary/,
  );

  // Even without being the holder, a reviewer can refine the conclusion in `revisado`.
  await page.evaluate(() => window.reviewUiTest.publishRelease());
  await expect(page.locator('#edit-conclusion')).toBeEnabled();
  await page.locator('#edit-conclusion').click();
  await expect(page.locator('#review-conclusion')).toBeEnabled();
  await page.locator('#review-conclusion').fill('Conclusão ajustada para o processo SEI.');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.conclusionSaves)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('.review-save-status')).toHaveAttribute('data-save', 'saved');
  await expect(page.locator('#review-preview')).toContainText(
    'Conclusão ajustada para o processo SEI.',
  );
  await expect(page.locator('#copy-review')).toBeEnabled();

  // Criteria remain locked in `revisado`, and the top notice offers a shortcut back to the SEI tab.
  await openReviewTab(page, 'revisao');
  await expect(firstNote(page)).toBeDisabled();
  await expect(page.locator('#review-locked-notice')).toContainText('os critérios estão fechados');
  await page.locator('#review-go-export').click();
  await expect(page.locator('#review-section-tab-exportar')).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Once published (`vigente`), conclusion editing locks while export remains available.
  await page.evaluate(() => window.reviewUiTest.publishStatus('vigente'));
  await expect(page.locator('#review-conclusion')).toBeDisabled();
  await expect(page.locator('#review-conclusion-help')).toHaveText('Conclusão em consulta.');
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer em consulta: o calendário já foi publicado.',
  );
  await expect(page.locator('#copy-review')).toBeEnabled();
  await openReviewTab(page, 'revisao');
  await expect(page.locator('#review-go-export')).toBeVisible();
});

test('a stale revisado parecer locks conclusion editing and hides the export shortcut until reopened', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-index')).toBeVisible();
  await page.evaluate(() => {
    window.reviewUiTest.publishAssessedReview();
    window.reviewUiTest.publishStatus('revisado');
    window.reviewUiTest.publishCalendarChange();
  });
  await expect(page.locator('#review-locked-notice')).toContainText('o parecer está desatualizado');
  await expect(page.locator('#review-go-export')).toHaveCount(0);
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer desatualizado: reabra a revisão.',
  );
  await openReviewTab(page, 'exportar');
  await expect(page.locator('#edit-conclusion')).toBeDisabled();
  await expect(page.locator('#review-conclusion')).toBeDisabled();
  await expect(page.locator('#review-export-problem')).toContainText(
    'Reabra a revisão e reavalie os critérios antes de exportar.',
  );
  await expect(page.locator('#copy-review')).toHaveCount(0);
});

test('in revisado, lifecycle actions wait for conclusion autosave and remote status changes never loop on 409', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review?role=ADMIN');
  await expect(page.locator('#review-index')).toBeVisible();
  await page.evaluate(() => {
    window.reviewUiTest.publishAssessedReview();
    window.reviewUiTest.publishStatus('revisado');
  });
  await openReviewTab(page, 'exportar');
  await page.locator('#edit-conclusion').click();
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await page.locator('#review-conclusion').fill('Ajuste em voo na conclusão.');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await expect(page.locator('.review-save-status')).toHaveText('Salvando…');

  // Lifecycle actions must wait for the pending conclusion save instead of discarding it.
  await page.locator('.review-bar [data-lifecycle-action="publish"]').click();
  await expect(page.locator('#review-message')).toContainText(
    'Aguarde o parecer ser salvo antes de mudar a situação do calendário.',
  );
  await expect(page.locator('#review-conclusion')).toHaveValue(/Ajuste em voo na conclusão\./);

  await page.evaluate(() => window.reviewUiTest.resolvePendingSave());
  await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
  await expect(page.locator('.review-save-status')).toHaveAttribute('data-save', 'saved');

  // If another session reopens the review (`revisado` -> `em_revisao`) while a conclusion edit is
  // pending, the editor preserves the text, shows the remote notice and never loops on 409.
  await page.evaluate(() => {
    window.reviewUiTest.calls.deferNextSave = true;
  });
  await page.locator('#review-conclusion').fill('Texto digitado antes de reabertura remota.');
  await expect.poll(() => page.evaluate(() => window.reviewUiTest.calls.pendingSave)).toBe(true);
  await page.evaluate(() => {
    window.reviewUiTest.publishStatus('em_revisao');
    window.reviewUiTest.resolvePendingSave();
  });
  await expect(page.locator('#review-remote-notice')).toBeVisible();
  const savesAfterReopen = await page.evaluate(() => window.reviewUiTest.calls.conclusionSaves);
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.reviewUiTest.calls.conclusionSaves)).toBe(
    savesAfterReopen,
  );

  // If another session then publishes (`vigente`), the bar reflects publication cleanly.
  await page.evaluate(() => {
    window.reviewUiTest.publishStatus('vigente');
  });
  await expect(page.locator('.review-save-status')).toHaveText(
    'Parecer em consulta: o calendário já foi publicado.',
  );
  await expect(page.locator('.review-save-status')).toHaveAttribute('data-save', 'locked');
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.reviewUiTest.calls.conclusionSaves)).toBe(
    savesAfterReopen,
  );
});

test('the review bar never offers campus actions to an administrator, keeping only review and admin transitions', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review?role=ADMIN');
  const actions = page.locator('.review-bar [data-lifecycle-action]');
  const listed = () =>
    actions.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('data-lifecycle-action')),
    );
  const matrix = [
    ['enviado', ['return']],
    ['em_revisao', ['conclude', 'return']],
    ['devolvido', []],
    ['rascunho', []],
    ['revisado', ['reopen', 'return', 'publish']],
    ['vigente', ['unpublish', 'archive']],
    ['arquivado', ['reinstate']],
  ] as const;
  for (const [status, expected] of matrix) {
    await page.evaluate((next) => window.reviewUiTest.publishStatus(next), status);
    await expect.poll(listed).toEqual([...expected]);
  }
});

for (const [width, height] of [
  [1360, 800],
  [390, 844],
]) {
  test(`the bar never covers a control reached by keyboard at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height });
    const origin = new URL(await fixtureServer('review')).origin;
    await page.goto(origin + '/revisoes/synthetic-review');
    // Saved and then failing, the bar has all its buttons and is at its tallest.
    await fillNote(page, 'Observação 09 completa');
    await expect(page.locator('.review-bar [data-lifecycle-action="return"]')).toBeVisible();
    await page.evaluate(() => {
      window.reviewUiTest.calls.failSave = true;
    });
    await fillNote(page, 'Observação 10 completa');
    await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
    // With every block open the list is longer than the window, and the focus scrolls the page.
    await openAllBlocks(page);
    await page.locator('[data-review-filter]').first().focus();
    let scrolled = false;
    for (let step = 0; step < 70; step++) {
      await page.keyboard.press('Tab');
      const { covered, moved } = await page.evaluate(() => {
        const focused = document.activeElement as HTMLElement;
        const moved = scrollY > 0;
        if (!focused.closest('#review-form')) return { covered: false, moved };
        const { top, bottom } = focused.getBoundingClientRect();
        // Wide, the bar of the page stays at the top; narrow, the decisions stay at the foot.
        const head = document.querySelector('header')!;
        const foot = document.querySelector('.review-bar')!;
        const ceiling =
          getComputedStyle(head).position === 'sticky' ? head.getBoundingClientRect().bottom : 0;
        const floor =
          getComputedStyle(foot).position === 'fixed'
            ? foot.getBoundingClientRect().top
            : innerHeight;
        return { covered: top < ceiling || bottom > floor, moved };
      });
      scrolled ||= moved;
      expect(covered, `focused control ${step} is under the bar`).toBe(false);
    }
    expect(scrolled).toBe(true);
  });
}

test('the reviewer informs the calendar SEI process beside the document, without saving the parecer', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await openReviewTab(page, 'exportar');
  await page
    .locator('#review-process')
    .getByRole('button', { name: 'Informar processo SEI' })
    .click();
  const panel = page.getByRole('dialog', { name: 'Processo SEI' });
  await panel.getByLabel('Processo SEI nº (opcional)').fill('23411.000001/2027-11');
  await panel.getByRole('button', { name: 'Salvar processo' }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator('#review-process')).toContainText(
    'Processo SEI nº 23411.000001/2027-11',
  );
  expect(await page.evaluate(() => window.reviewUiTest.calls.lastSei)).toBe('23411.000001/2027-11');
  expect(await saves(page)).toBe(0);
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
});

test('the parecer header shows the calendar courses and clamps long lists with a toggle', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const courses = page.locator('#review-courses');
  const toggle = page.locator('.review-courses__toggle');

  await expect(courses).toHaveText('Curso de teste');
  await expect(toggle).toHaveCount(0);

  const many = Array.from(
    { length: 18 },
    (_, i) => `Técnico em Área ${i + 1} Integrado ao Ensino Médio`,
  ).join(', ');
  await page.evaluate((value) => window.reviewUiTest.publishCourses(value), many);
  await expect(courses).toHaveText(many);
  await expect(courses).toHaveAttribute('data-clamped', 'true');
  await expect(toggle).toHaveText('Ver todos os cursos');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await expect(courses).not.toHaveAttribute('data-clamped', 'true');
  await expect(toggle).toHaveText('Recolher');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await toggle.click();
  await expect(courses).toHaveAttribute('data-clamped', 'true');
  await expect(toggle).toHaveText('Ver todos os cursos');

  await page.evaluate(() => window.reviewUiTest.publishCourses(''));
  await expect(courses).toHaveCount(0);
});

test('the parecer lists teaching Saturdays so the reviewer can assess their descriptions and add notes', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();

  const saturdays = await openCriterion(page, 'saturdays');
  await expect(saturdays.locator('h5')).toHaveText('Sábados letivos');
  await expect(saturdays.locator('[data-registered="saturdays"]')).toContainText(
    'Nenhum sábado letivo cadastrado.',
  );

  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.evaluate(() => window.reviewUiTest.publishSaturdays());
  await page.locator('[data-open-review]').first().click();
  await openCriterion(page, 'saturdays');

  const registered = saturdays.locator('[data-registered="saturdays"]');
  await expect(registered).toContainText('Reposição de aulas (sexta-feira)');
  await expect(registered).toContainText('13 mar');
  await expect(registered).toContainText('Conselho de classe');
  await expect(registered).toContainText('15 mai');
  await expect(registered).toContainText('Técnico integrado e Licenciatura em Química');
  await expect(saturdays.locator('[data-check="saturdays"]')).toContainText(
    'efetiva participação de professores e estudantes',
  );
  await expect(saturdays.locator('[data-suggestion="saturdays"]')).toHaveCount(0);

  await holdTimers(page);
  await saturdays.locator('[data-choice="NAO_ATENDIDO"]').click();
  await saturdays
    .locator('[data-notes="saturdays"]')
    .fill('O sábado de 15/05 (Conselho de classe) não prevê participação de estudantes.');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(page)).toBe(1);
  const saved = await page.evaluate(() => window.reviewUiTest.calls.lastSave);
  expect(saved?.entries.find((entry) => entry.id === 'saturdays')).toEqual({
    id: 'saturdays',
    status: 'NAO_ATENDIDO',
    reviewed: true,
    notes: 'O sábado de 15/05 (Conselho de classe) não prevê participação de estudantes.',
  });
});

test('the parecer groups criteria into semantic sections and hides empty sections when filtered', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();

  await expect(page.locator('#review-items .review-criteria-section__title')).toHaveText([
    'Estrutura, dias letivos e férias',
    'Ingresso, matrículas e vida acadêmica',
    'Avaliação e resultados',
    'Docentes: documentos e formação',
    'Eventos, semanas e comunidade',
    'Instrução processual',
  ]);

  const assessmentIds = await page
    .locator('[data-review-section="assessment"] .review-item')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-criterion')));
  expect(assessmentIds).toEqual(['IX', 'XIII', 'X', 'XIV', 'XV', 'XI']);

  const assessmentCount = page.locator('[data-review-section="assessment"] [data-section-count]');
  await expect(assessmentCount).toContainText('6 critérios');
  await expect(assessmentCount).toContainText('6 a avaliar');

  // Marking one criterion in `assessment` as attended updates the pending count and, when filtered by ATENDIDO, leaves only that section visible.
  await (await openCriterion(page, 'XI')).locator('[data-choice="ATENDIDO"]').click();
  await expect(assessmentCount).toContainText('6 critérios');
  await expect(assessmentCount).toContainText('5 a avaliar');

  await page.locator('[data-review-filter="ATENDIDO"]').click();
  await expect(page.locator('#review-items .review-criteria-section:visible')).toHaveCount(1);
  await expect(
    page.locator('#review-items .review-criteria-section:visible .review-criteria-section__title'),
  ).toHaveText('Avaliação e resultados');
  await expect(assessmentCount).toHaveText('1 critério');
});

test('one criterion is open at a time, the address keeps it and the clicked line holds still', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const items = page.locator('#review-items .review-item');
  const open = page.locator('#review-items .review-item[data-open]');
  // Without an address to follow, the parecer starts at the first criterion still to assess.
  await expect(open).toHaveAttribute('data-criterion', 'annual');
  await expect(items.first().getByRole('button', { name: /Dias letivos anuais/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.locator('#review-items [data-fields]')).toHaveCount(1);
  // The block of the criterion below starts closed: its header opens it.
  await blockToggle(criterionItem(page, 'VI')).click();
  // Every closed criterion says where its assessment stands, before its title.
  await expect(
    criterionItem(page, 'VI').getByRole('button', {
      name: 'A avaliar Aproveitamento e certificação',
    }),
  ).toHaveAttribute('aria-expanded', 'false');

  // Opening a criterion below closes the one above; the page scrolls by what the line would move.
  const line = page.locator('#criterion-title-VI');
  await line.scrollIntoViewIfNeeded();
  const before = (await line.boundingBox())!.y;
  await line.getByRole('button').focus();
  await page.keyboard.press('Enter');
  await expect(open).toHaveAttribute('data-criterion', 'VI');
  await expect(page).toHaveURL(/[?&]criterio=VI$/);
  expect(Math.abs((await line.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
  await expect(line.getByRole('button')).toBeFocused();

  // The address opens the same criterion again, and a filter that leaves it out opens another.
  await page.reload();
  await expect(open).toHaveAttribute('data-criterion', 'VI');
  await open.locator('[data-choice="ATENDIDO"]').click();
  await page.locator('[data-review-filter="PENDENTE"]').click();
  await expect(open).toHaveAttribute('data-criterion', 'annual');
  await expect(page).toHaveURL(/[?&]criterio=annual$/);
  await expect(criterionItem(page, 'VI')).toBeHidden();
  // An address with a criterion the parecer does not have falls back to where it starts.
  await page.goto(origin + '/revisoes/synthetic-review?criterio=inexistente');
  await expect(open).toHaveAttribute('data-criterion', 'annual');
});

test('only the block of the open criterion starts open; the reviewer and a filter open the others', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const opened = page.locator(
    '#review-items .review-criteria-section__toggle[aria-expanded="true"]',
  );
  const structure = blockToggle(criterionItem(page, 'annual'));
  const assessment = blockToggle(criterionItem(page, 'XI'));
  // The parecer starts at the first criterion to assess, with its block the only one open.
  await expect(criterionItem(page, 'annual')).toHaveAttribute('data-open', 'true');
  await expect(opened).toHaveCount(1);
  await expect(structure).toHaveAttribute('aria-expanded', 'true');
  await expect(assessment).toHaveAttribute('aria-expanded', 'false');
  // The reviewer opens any block by its header and closes any, the open criterion's included.
  await assessment.click();
  await expect(criterionItem(page, 'XI')).toBeVisible();
  await structure.click();
  await expect(structure).toHaveAttribute('aria-expanded', 'false');
  await expect(criterionItem(page, 'annual')).toBeHidden();
  await expect(opened).toHaveCount(1);
  // A filter opens every block it leaves criteria in; back to all, only the open criterion's.
  await page.locator('[data-review-filter="PENDENTE"]').click();
  await expect(opened).toHaveCount(6);
  await page.locator('[data-review-filter="all"]').click();
  await expect(opened).toHaveCount(1);
  await expect(structure).toHaveAttribute('aria-expanded', 'true');
  // The address opens the block of the criterion it asks for.
  await page.goto(origin + '/revisoes/synthetic-review?criterio=XI');
  await expect(criterionItem(page, 'XI')).toHaveAttribute('data-open', 'true');
  await expect(opened).toHaveCount(1);
  await expect(assessment).toHaveAttribute('aria-expanded', 'true');
});

test('a date of the calendar opens the closed block of its criterion and brings it into view', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishDatedCalendar());
  await page.locator('[data-open-review]').first().click();
  const calendar = page.getByRole('region', { name: 'Calendário' });
  const week = calendar.getByRole('button', {
    name: /^13 a 17 de setembro de 2027: Semana Cultural Interescolar\./,
  });
  const block = blockToggle(criterionItem(page, 'XXVI'));
  await expect(block).toHaveAttribute('aria-expanded', 'false');
  await calendar.getByRole('button', { name: 'Ir para setembro de 2027' }).click();
  await week.click();
  await expect(criterionItem(page, 'XXVI')).toHaveAttribute('data-open', 'true');
  await expect(block).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#criterion-panel-XXVI')).toBeInViewport();
});

test('a closed criterion tells on its line the dates the calendar registers for it', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishDatedCalendar());
  await page.locator('[data-open-review]').first().click();
  const dates = (id: string) => criterionItem(page, id).locator('.review-item__dates');
  // Two dates at most, short and numeric, then how many more.
  await expect(dates('I')).toHaveText('01/02 · 01/02–16/04 +11');
  await expect(dates('saturdays')).toHaveText('17/04');
  // Open, the criterion says where its assessment stands in place of its dates.
  const open = await openCriterion(page, 'saturdays');
  await expect(open.locator('[data-origin]')).toHaveText('A avaliar');
  await expect(open.locator('.review-item__dates')).toHaveCount(0);
});

test('the observation is one line until the reviewer writes more, and grows with the text', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  const notes = (await openFirstCriterion(page)).locator('[data-notes]');
  await expect(notes).toBeVisible();
  await expect(notes).toHaveAttribute(
    'placeholder',
    'Observações (opcional): registre a evidência, o ajuste ou a orientação ao campus.',
  );
  const height = () => notes.evaluate((node) => node.getBoundingClientRect().height);
  const lineHeight = await notes.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
  const empty = await height();
  expect(empty).toBeLessThan(2 * lineHeight);
  await notes.fill('Primeira linha\nSegunda linha\nTerceira linha');
  expect(await height()).toBeGreaterThanOrEqual(empty + 2 * lineHeight - 1);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('every control of the list is at least 44px tall and nothing overflows its line', async ({
    page,
    fixtureServer,
  }) => {
    await page.goto(await fixtureServer('review'));
    await page.evaluate(() => window.reviewUiTest.publishDatedCalendar());
    await page.locator('[data-open-review]').first().click();
    // The criterion with the longest source, open, beside closed lines of its block.
    await openCriterion(page, 'II');
    const heights = await page
      .locator(
        [
          '.review-chip',
          '.review-criteria-section__toggle',
          '.review-item:not([data-open])',
          '.review-item .ui-choice',
          '.review-item [data-notes]',
        ].join(', '),
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getClientRects().length)
          .map((node) => node.getBoundingClientRect().height),
      );
    expect(heights.length).toBeGreaterThan(10);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    // The bars reduce their controls to marks, which keep the size of a finger both ways.
    const marks = await page
      .locator(
        [
          '.app-bar .ui-back-link',
          '.app-bar .header-suggestions',
          '#review-editor',
          '.review-bar .ui-button',
        ].join(', '),
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getClientRects().length)
          .map((node) => node.getBoundingClientRect())
          .map((box) => Math.min(box.width, box.height)),
      );
    expect(marks.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...marks)).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      'no horizontal overflow',
    ).toBe(false);
    const overflowing = await page
      .locator('#review-items .review-item:visible')
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.scrollWidth > node.clientWidth)
          .map((node) => node.getAttribute('data-criterion')),
      );
    expect(overflowing).toEqual([]);
  });
});
