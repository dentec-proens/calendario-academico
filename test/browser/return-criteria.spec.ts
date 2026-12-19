import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import type {} from '../fixtures/review-ui-client.ts';
import type {} from '../fixtures/editor-client.ts';
import { openCriterion } from './review-tabs.ts';

const viewports = [
  ['desktop', 1440, 900],
  ['mobile', 390, 844],
] as const;

async function assertNoOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

async function openReview(page: Page, origin: string) {
  await page.goto(origin + '/revisoes/synthetic-review');
  await expect(page.locator('#review-items .review-item').first()).toBeVisible();
}

async function assess(page: Page, id: string, status: string, notes?: string) {
  const criterion = await openCriterion(page, id);
  await criterion.locator(`[data-choice="${status}"]`).click();
  if (notes) await criterion.locator('textarea').fill(notes);
}

const returnedLastReturn = {
  submissionId: 'synthetic-round-1',
  sequence: 1,
  at: '2026-10-22T15:00:00Z',
  note: 'Ajustar as datas apontadas.',
  returnedCriteria: [
    {
      criterionId: 'VI',
      title: 'Aproveitamento e certificação',
      status: 'NAO_ATENDIDO',
      note: 'Falta o prazo.',
    },
    {
      criterionId: 'annual',
      title: 'Dias letivos anuais',
      status: 'PENDENTE',
      note: 'Confirmar atividades nos sábados.',
    },
    {
      criterionId: 'minutes',
      title: 'Atas do CGPC e do Codic',
      status: 'ATENDIDO',
      note: 'Ata aprovada com ressalvas.',
    },
  ],
};

for (const [name, width, height] of viewports) {
  test(`the return shows the unmet criteria of the saved parecer and asks no note at ${name}`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height });
    await openReview(page, new URL(await fixtureServer('review')).origin);
    await assess(page, 'VI', 'NAO_ATENDIDO', 'Falta o prazo de aproveitamento.');
    await assess(page, 'minutes', 'NAO_ATENDIDO');
    await assess(page, 'annual', 'ATENDIDO');
    await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');

    await page.locator('[data-lifecycle-action="return"]').click();
    // Each criterion is said once, as the campus will read it; the note is only what is added.
    const criteria = page.locator('#lifecycle-return-criteria');
    await expect(criteria.getByRole('listitem')).toHaveCount(2);
    await expect(criteria.locator('[data-returned-criterion="VI"]')).toContainText(
      'Falta o prazo de aproveitamento.',
    );
    const note = page.locator('#lifecycle-return-note');
    await expect(note).toHaveValue('');
    await expect(note).not.toHaveAttribute('required');
    await assertNoOverflow(page);
    await page.locator('.lifecycle-form button[type="submit"]').click();
    await expect(page.locator('#review-locked-notice')).toBeVisible();
    // The client sends only the note; the server reads the criteria from the saved parecer.
    const transition = await page.evaluate(() => window.reviewUiTest.calls.lastTransition);
    expect(transition).toMatchObject({ action: 'return', note: '' });
    expect(Object.keys(transition!)).not.toContain('returnedCriteria');
  });
}

test('with nothing unmet in the saved parecer the note is what the campus receives', async ({
  page,
  fixtureServer,
}) => {
  await openReview(page, new URL(await fixtureServer('review')).origin);
  await page.locator('[data-lifecycle-action="return"]').click();
  const note = page.locator('#lifecycle-return-note');
  await expect(note).toHaveValue('');
  await expect(note).toHaveAttribute('required');
  await expect(page.locator('.lifecycle-form')).toContainText('Nenhum critério');
});

for (const [name, width, height] of viewports) {
  test(`the index counts each situation and filters the list by keyboard at ${name}`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height });
    await openReview(page, new URL(await fixtureServer('review')).origin);
    const items = page.locator('#review-items .review-item');
    const total = await items.count();
    const blocks = page.locator('#review-items .review-criteria-section');
    const blockCount = await blocks.count();
    const index = page.getByRole('group', { name: 'Critérios por situação' });
    await expect(index.getByRole('button', { name: `Todos ${total}` })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await assess(page, 'VI', 'NAO_ATENDIDO');
    await assess(page, 'minutes', 'NAO_APLICAVEL');
    await assess(page, 'annual', 'ATENDIDO');
    await expect(index.getByRole('button', { name: `A avaliar ${total - 3}` })).toBeVisible();
    await expect(index.getByRole('button', { name: 'Atendido 1', exact: true })).toBeVisible();
    await expect(index.getByRole('button', { name: 'Não aplicável 1' })).toBeVisible();
    await assertNoOverflow(page);

    const unmet = index.getByRole('button', { name: 'Não atendido 1' });
    await unmet.focus();
    // Focus is visible on the control that a keyboard reaches.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(unmet).toBeFocused();
    await expect(unmet).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(unmet).toHaveAttribute('aria-pressed', 'true');
    await expect(unmet).toBeFocused();
    await expect(page.locator('#review-items .review-item:visible')).toHaveCount(1);
    await expect(page.locator('#review-items .review-item:visible')).toContainText(
      'Aproveitamento e certificação',
    );
    await expect(page.locator('.review-criteria-heading [role="status"]')).toContainText(
      `Mostrando 1 de ${total} critérios: Não atendido.`,
    );
    // Assessing does not take the criterion away before its observation is written.
    await assess(page, 'VI', 'ATENDIDO');
    await expect(page.locator('#review-items .review-item:visible')).toHaveCount(1);
    await expect(index.getByRole('button', { name: 'Não atendido 0' })).toBeVisible();
    // The bar stays fixed under the shorter list, which holds still through the save; choosing the
    // filter again refreshes what it shows.
    await expect(page.locator('.review-bar')).toBeInViewport();
    await expect(page.locator('.review-save-status')).toHaveText('Alterações salvas');
    await expect(page.locator('#review-items .review-item:visible')).toHaveCount(1);
    await index.getByRole('button', { name: 'Não atendido 0' }).click();
    await expect(page.locator('[data-review-empty]')).toContainText('Não atendido');
    // Back to all, every block is listed again, closed but the one of the open criterion.
    await index.getByRole('button', { name: `Todos ${total}` }).click();
    await expect(blocks.locator('visible=true')).toHaveCount(blockCount);
  });
}

async function openEditorReturned(
  page: Page,
  fixtureUrl: string,
  status: 'devolvido' | 'rascunho',
) {
  await page.goto(`${fixtureUrl}?id=synthetic-calendar`);
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(
    async ({ lastReturn, status }) => {
      Object.assign(window.editorTest.record, { status, lastReturn });
      await window.publishReviewerCalendar();
    },
    { lastReturn: returnedLastReturn, status },
  );
  await expect(page.locator('#return-note')).toBeVisible();
}

for (const [name, width, height] of viewports)
  for (const status of ['devolvido', 'rascunho'] as const)
    test(`the campus sees both groups of the return parecer, collapses sections and tracks checked items in a calendar ${status} at ${name}`, async ({
      page,
      fixtureServer,
    }) => {
      await page.setViewportSize({ width, height });
      await openEditorReturned(page, await fixtureServer('editor'), status);
      const note = page.locator('#return-note');
      await expect(note).toContainText('Ajustar as datas apontadas.');
      await expect(note).toContainText('1 adequação necessária');
      await expect(note).toContainText('2 solicitações de esclarecimento');

      const adjustments = note.getByRole('list', { name: 'Adequações necessárias' });
      await expect(adjustments.getByRole('listitem')).toHaveCount(1);
      await expect(note.locator('[data-returned-criterion="VI"]')).toContainText('Falta o prazo.');

      const clarifications = note.getByRole('list', { name: 'Solicitações de esclarecimento' });
      await expect(clarifications.getByRole('listitem')).toHaveCount(2);
      // Even a criterion marked "Atendido" is shown when it carries an observation.
      await expect(note.locator('[data-returned-criterion="minutes"]')).toContainText('Atendido');
      await expect(note.locator('[data-returned-criterion="minutes"]')).toContainText(
        'Ata aprovada com ressalvas.',
      );
      // The day count has no one step that decides it, so it has no link.
      await expect(note.locator('[data-returned-criterion="annual"]')).toContainText(
        'Confirmar atividades nos sábados.',
      );
      await expect(note.locator('[data-returned-criterion="annual"] a')).toHaveCount(0);

      // Personal checklist marks an item as checked and updates the header pill.
      await note.locator('[data-returned-criterion="minutes"] input[type="checkbox"]').check();
      await expect(note).toContainText('1 de 3 conferido');

      // Collapsing the whole panel tucks it into the compact summary bar; expanding restores it.
      await note.locator('.return-panel__toggle').click();
      await expect(note).toHaveAttribute('data-expanded', 'false');
      await expect(note.locator('#return-panel-body')).toHaveCount(0);
      await note.locator('.return-panel__toggle').click();
      await expect(note).toHaveAttribute('data-expanded', 'true');

      await assertNoOverflow(page);
      await note.getByRole('link', { name: 'Corrigir Aproveitamento e certificação' }).click();
      await expect(page).toHaveURL(/\/atividades\?.*atividade=recognition/);
      await expect(page.locator('[data-activity-details], #event-form').first()).toBeVisible();
    });
