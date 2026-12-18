import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import type {} from '../fixtures/review-ui-client.ts';
import { fillNote, firstNote, openReviewTab } from './review-tabs.ts';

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
  const ethics = page.locator('#criterion-title-XXV').locator('xpath=ancestor::li');
  await expect(ethics).toContainText('Ética e da Cidadania');
  await expect(ethics.locator('[data-origin]')).toHaveText('A avaliar');
  await expect(ethics.locator('[data-choice="PENDENTE"]')).toHaveAttribute('aria-checked', 'true');
  await expect(ethics.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras sem versão registrada): Atendido — Semana cultural conforme a regra anterior.',
  );
  // The new assessment starts with its own observation; the previous one stays beside it.
  await ethics.locator('.review-item__notes summary').click();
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

  const transfer = page.locator('#review-items .review-item:has([data-fields="VIII"])');
  await expect(transfer.locator('[data-origin]')).toHaveText('A avaliar');
  await expect(transfer.locator('[data-reopened]')).toHaveText('Regra alterada');
  await expect(transfer.locator('[data-choice="PENDENTE"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(transfer.locator('[data-previous]')).toHaveText(
    'Avaliação anterior (regras v16): Não aplicável — Edital a critério do campus.',
  );
  const annual = page.locator('#review-items .review-item:has([data-fields="annual"])');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');

  // Until the reassessment is saved, the return has no criteria from the parecer.
  await page.locator('[data-lifecycle-action="return"]').click();
  await expect(page.locator('#lifecycle-fill-unavailable')).toHaveText(
    'As regras mudaram depois do parecer salvo: os apontamentos do parecer só entram depois de o parecer ser salvo com os critérios reabertos avaliados.',
  );
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await holdTimers(page);
  await transfer.locator('[data-choice="NAO_ATENDIDO"]').click();
  await expect(page.locator('.review-save-status')).toHaveText('Alterações ainda não salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  const transfer = page.locator('#review-items .review-item:has([data-fields="VIII"])');
  // Any other edit saves the parecer under the new rules, with the transfer still to assess.
  await fillNote(page, 'Observação 21 completa');
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(firstNote(page)).toHaveValue('Observação 21 completa');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await dialog.getByRole('button', { name: 'Encaminhar para publicação' }).click();
  await expect
    .poll(() => page.evaluate(() => window.reviewUiTest.calls.lastTransition))
    .toMatchObject({ action: 'conclude', reassessed: true, reviewRevision: 1 });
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
  const notesToggle = page.locator(`${item} .review-item__notes summary`);
  const choice = `${item} [data-choice="ATENDIDO"]`;
  await expect(page.locator(notes)).toBeHidden();
  await expect(page.locator(notes)).toBeEnabled();
  await expect(page.locator(`${item} [data-rule]`)).toContainText('pelo menos 200 dias letivos');
  await expect(page.locator(`${item} [data-registered]`)).toContainText(
    /Contagem automática indisponível/,
  );
  await expect(page.locator(`${item} [data-check]`)).toContainText('Carga horária do PPC');
  await notesToggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(notes)).toBeVisible();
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
  await notesToggle.click();
  await expect(page.locator(notes)).toBeHidden();
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.getByRole('tab', { name: 'Em análise' }).click();
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('[data-origin="annual"]')).toHaveText('Salvo');
  await expect(notesToggle).toContainText('observação registrada');
  await expect(page.locator(notes)).toBeHidden();
  await expect(page.locator(notes)).toHaveValue('Avaliação documental registrada.');
  await notesToggle.click();
  await page.locator(notes).fill('Observação alterada, com a avaliação mantida.');
  await expect(page.locator(notes)).toHaveValue('Observação alterada, com a avaliação mantida.');
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  await expect(page.locator('[data-origin="annual"]')).toHaveText('Salvo');
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
  await page.locator('[data-open-review]').first().click();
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
  // Reopening from the list remounts the analysis with its notes collapsed.
  await notesToggle.click();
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
    expect(
      await page
        .locator(choice)
        .evaluate((node) => node.closest('label')!.getBoundingClientRect().height >= 44),
    ).toBeTruthy();
    await notesToggle.click();
    await expect(page.locator(notes)).toBeHidden();
    await expect(notesToggle).toContainText('observação registrada');
    await notesToggle.click();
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Alterações não salvas.');
  // A failure waits for the reviewer: nothing is tried again by itself.
  await page.clock.runFor(2000);
  expect(await saves(page)).toBe(1);
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = false;
  });
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(2);
});

test('an assessment saves by itself, without a notice, and opening a parecer saves nothing', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await expect(page.locator('#review-items .review-item').first()).toBeVisible();
  await expect(page.locator('.review-save-status')).toHaveText('O parecer ainda não foi salvo.');
  expect(await page.evaluate(() => window.reviewUiTest.calls.saves)).toBe(0);
  await page
    .locator('#review-items .review-item')
    .first()
    .locator('[data-choice="ATENDIDO"]')
    .click();
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
    await expect(page.locator('.review-save-status')).toHaveText(
      'Todas as alterações foram salvas.',
    );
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  // The read fails before the live query shows the save: what was sent stands for the parecer.
  await page.evaluate(() => {
    window.reviewUiTest.calls.failReads = 1;
    window.reviewUiTest.calls.deferLiveAfterSave = true;
  });
  await fillNote(page, '23354.000010/2027');
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  expect(await page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(1);
  await fillNote(page, 'Observação 10 completa');
  await expect.poll(() => saves(page)).toBe(3);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  expect(await page.evaluate(() => window.reviewUiTest.calls.reads)).toBe(2);
  await fillNote(page, 'Observação 15 completa');
  await expect.poll(() => saves(page)).toBe(2);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Alterações ainda não salvas.');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(page)).toBe(1);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
});

test('review refreshes a pristine snapshot and saves nothing over a remote change to a draft', async ({
  page,
  fixtureServer,
}) => {
  // The application's wait leaves room for the remote change to arrive before the autosave.
  await page.goto(await fixtureServer('review', { autosave: 'real' }));
  await page.locator('[data-open-review]').first().click();
  await fillNote(page, 'Observação inicial');
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Alterações não salvas.');
  // More than the autosave's wait goes by: the draft is never written over the newer revision.
  await page.clock.runFor(3000);
  expect(await saves(page)).toBe(1);
  await expect(firstNote(page)).toHaveValue('Observação do rascunho local');
  // Changing the calendar's situation points to the way out.
  await page.locator('[data-lifecycle-action="return"]').click();
  await expect(page.locator('#review-message')).toHaveText(
    'O parecer mudou em outra sessão: use “Descartar e usar a versão atual”, acima dos critérios, antes de mudar a situação do calendário.',
  );
  // Discarding, once confirmed, takes the current version and saves nothing.
  await page.locator('#review-discard-remote').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Descartar e usar a versão atual' })
    .click();
  await expect(firstNote(page)).toHaveValue('Observação atualizado na revisão 3');
  await expect(page.locator('#review-remote-notice')).toHaveCount(0);
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  const suggested = page.locator('[data-suggestion]').first();
  await expect(suggested).toContainText('Sugestão do sistema');
  const id = await suggested.getAttribute('data-suggestion');
  const criterion = page.locator(`#review-items .review-item:has([data-fields="${id}"])`);
  await expect(criterion.locator('[data-choice="PENDENTE"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const index = page.locator('#review-index');
  await index.locator('[data-review-filter="PENDENTE"]').click();
  await expect(index.locator('[data-review-filter="PENDENTE"]')).toHaveText(`A avaliar ${total}`);
  // Assessing keeps the criterion in the list, with the observation open for what is missing.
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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
  const family = page.locator('[data-registered="XVI"]');
  await expect(family.locator('.review-line')).toHaveCount(1);
  // What the norm asks reads with the rule; the records say only what was registered.
  await expect(page.locator('[data-rule="XVI"] .review-item__scope')).toContainText(
    /^Obrigatória para /,
  );
  await expect(family).not.toContainText('Obrigatória');
  // Many activities keep open what has no date or a warning, as the partial results of each stage
  // (Art. 11, IX), none registered yet; the rest, all dated, read behind a count.
  const results = page.locator('[data-registered="IX"]');
  await expect(results.locator('.review-line__dates')).toHaveText(Array(13).fill('sem data'));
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
    const item = page.locator('#criterion-title-XXVI').locator('xpath=ancestor::li');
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

for (const width of [1360, 390]) {
  test(`holidays read by date, each tagged with who set or moved it, at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(await fixtureServer('review'));
    await page.evaluate(() => window.reviewUiTest.publishHolidays());
    await page.locator('[data-open-review]').first().click();
    const item = page.locator('#criterion-title-II').locator('xpath=ancestor::li');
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
  const criterion = page.locator('#review-items .review-item:has([data-fields="VI"])');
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
  await item.scrollIntoViewIfNeeded();
  await item.locator('[data-choice="ATENDIDO"]').click();
  await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
  await expect(page.locator('#review-message')).toBeInViewport();
  const retry = page.getByRole('button', { name: 'Tentar novamente' });
  await expect(retry).toBeInViewport();
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = false;
  });
  await retry.click();
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  await expect(page.locator('.review-save-status')).toBeInViewport();
});

test('the calendar and the assessment stay in view at the top along the criteria', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  const band = page.locator('#review-band');
  const heading = await page.locator('#review-heading').textContent();
  const total = await page.locator('#review-items .review-item').count();
  const reviewed =
    total - Number((await page.locator('[data-review-filter="PENDENTE"] strong').textContent())!);
  // While the summary is in view, the band would only repeat it.
  await expect(band.locator('.review-band__bar')).toBeHidden();
  await page.locator('#review-items .review-item').nth(10).scrollIntoViewIfNeeded();
  await expect(band.locator('.review-band__bar')).toBeVisible();
  await expect(band).toContainText(heading!);
  await expect(band).toContainText(`${reviewed} de ${total} critérios avaliados`);
  await expect(band).toContainText('Primeiro envio');
  // The count follows the assessment before it is saved; the outcome shows below the band.
  await page
    .locator('#review-items .review-item')
    .nth(10)
    .locator('[data-choice="ATENDIDO"]')
    .click();
  await expect(band).toContainText(`${reviewed + 1} de ${total} critérios avaliados`);
  await page.evaluate(() => {
    window.reviewUiTest.calls.failSave = true;
  });
  await page
    .locator('#review-items .review-item')
    .nth(10)
    .locator('[data-choice="NAO_ATENDIDO"]')
    .click();
  await expect(page.locator('#review-message')).toContainText('Falha sintética ao salvar');
  await expect(band.locator('.review-band__bar')).toBeVisible();
  const [bar, message] = await Promise.all([
    band.locator('.review-band__bar').boundingBox(),
    page.locator('#review-message').boundingBox(),
  ]);
  expect(message!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(band.locator('.review-band__bar')).toBeHidden();
});

test('the band keeps the calendar in sight beside the sidebar and states what changed', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 800, height: 800 });
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await page.evaluate(() => window.reviewUiTest.publishResubmission());
  await expect(page.locator('#review-section-tab-envios')).toContainText('1 alteração');
  await page.locator('#review-items .review-item').nth(10).scrollIntoViewIfNeeded();
  const band = page.locator('#review-band');
  await expect(band.locator('.review-band__bar')).toBeVisible();
  // The fixture's resubmission is the second, compared with the returned first.
  await expect(band.locator('.review-band__round')).toHaveText('Envio 2 · 1 alteração');
  // Beside the sidebar the panel is narrow: what changed gives way to the calendar and the count.
  await expect(band.locator('.review-band__round')).toBeHidden();
  await expect(band.locator('.review-band__count')).toHaveText(/^\d+ de \d+ avaliados$/, {
    useInnerText: true,
  });
  const title = await band.locator('.review-band__title').boundingBox();
  expect(title!.width).toBeGreaterThanOrEqual(100);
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
  await expect(reason).toContainText(
    'Aguarde o parecer ser salvo antes de encaminhar para publicação.',
  );
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  await expect(reason).toContainText(/^Faltam \d+ critérios:/);
  await expect(conclude).toBeDisabled();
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
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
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

test('a parecer that can no longer change is still exported, with its text closed', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('review')).origin;
  await page.goto(origin + '/revisoes/synthetic-review');
  await fillNote(page, 'Observação 08 completa');
  await expect(page.locator('.review-save-status')).toHaveText('Todas as alterações foram salvas.');
  await page.evaluate(() => window.reviewUiTest.publishStatus('revisado'));
  await expect(page.locator('.review-bar [data-lifecycle-action="reopen"]')).toHaveClass(
    /ui-button--secondary/,
  );
  await openReviewTab(page, 'exportar');
  await expect(page.locator('#edit-conclusion')).toBeDisabled();
  await expect(page.locator('#copy-review')).toBeEnabled();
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
  test(`the fixed bar never covers a control reached by keyboard at ${width}px`, async ({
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
    await page.locator('#review-section-tab-revisao').focus();
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press('Tab');
      const covered = await page.evaluate(() => {
        const focused = document.activeElement as HTMLElement;
        if (focused.closest('.review-bar') || !focused.closest('#review-form')) return false;
        const { left, width, bottom } = focused.getBoundingClientRect();
        const bar = document.querySelector('.review-bar')!.getBoundingClientRect();
        return left + width / 2 > bar.left && bottom > bar.top;
      });
      expect(covered, `focused control ${step} is under the bar`).toBe(false);
    }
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

  const saturdays = page.locator('#review-items .review-item:has([data-fields="saturdays"])');
  await expect(saturdays.locator('h5')).toHaveText('Sábados letivos');
  await expect(saturdays.locator('[data-registered="saturdays"]')).toContainText(
    'Nenhum sábado letivo cadastrado.',
  );

  await page.locator('#review-tab').click();
  await page.evaluate(() => window.reviewUiTest.publishSaturdays());
  await page.locator('[data-open-review]').first().click();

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
    .locator('[data-review-section="assessment"] [data-fields]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-fields')));
  expect(assessmentIds).toEqual(['IX', 'XIII', 'X', 'XIV', 'XV', 'XI']);

  const assessmentCount = page.locator('[data-review-section="assessment"] [data-section-count]');
  await expect(assessmentCount).toContainText('6 critérios');
  await expect(assessmentCount).toContainText('6 a avaliar');

  // Marking one criterion in `assessment` as attended updates the pending count and, when filtered by ATENDIDO, leaves only that section visible.
  await page
    .locator(
      '[data-review-section="assessment"] .review-item:has([data-fields="XI"]) [data-choice="ATENDIDO"]',
    )
    .click();
  await expect(assessmentCount).toContainText('6 critérios');
  await expect(assessmentCount).toContainText('5 a avaliar');

  await page.locator('[data-review-filter="ATENDIDO"]').click();
  await expect(page.locator('#review-items .review-criteria-section:visible')).toHaveCount(1);
  await expect(
    page.locator('#review-items .review-criteria-section:visible .review-criteria-section__title'),
  ).toHaveText('Avaliação e resultados');
  await expect(assessmentCount).toHaveText('1 critério');
});
