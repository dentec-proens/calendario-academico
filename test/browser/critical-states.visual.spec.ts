import { test, expect } from './test.ts';
import { fullPageScreenshot } from './full-page-screenshot.ts';
import type { Page } from '@playwright/test';
import {
  addPeriod,
  savedState,
  selectEditorSection,
  editCampusEvent,
} from './editor-navigation.ts';
import { openCriterion } from './review-tabs.ts';

// Each case runs in the desktop and mobile projects. Fixtures import production
// components and CSS, and keep all content, timestamps and backend data local.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-23T12:00:00-03:00'));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
});

async function assertNoOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

test('portal calendar dashboard', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('portal'));
  await expect(page.locator('#calendar-list')).toContainText('Calendário de teste');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('portal-dashboard.png', { fullPage: true });
});

test('sections of the portal open from the bar', async ({ page, fixtureServer }) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/eventos-institucionais');
  await expect(page.locator('#catalogue-list')).toBeVisible();
  await page.locator('.sections-toggle').click();
  await expect(page.locator('#portal-sections')).toBeVisible();
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('portal-sections.png');
});

test('portal calendar gallery of a campus profile', async ({ page, fixtureServer }) => {
  await page.goto(`${await fixtureServer('portal')}?role=CAMPUS`);
  await expect(page.locator('#calendar-list')).toContainText('Calendário de teste');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('portal-gallery.png', { fullPage: true });
});

test('calendar creation form', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('portal'));
  await expect(page.locator('#calendar-list')).toBeVisible();
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  await expect(page.locator('#calendars .collection-form > h2')).toBeFocused();
  await page.locator('#calendar-create-label').fill('Cursos integrados e subsequentes');
  await page.locator('#calendar-offer-integrado').check();
  await page.locator('#calendar-offer-subsequente').check();
  await page.locator('#calendar-offer-subsequente-organization [data-choice="semestral"]').click();
  await page.locator('#calendar-offer-subsequente-organization [data-choice="semestral"]').blur();
  await expect(page.locator('#create-calendar')).toBeVisible();
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-creation.png', { fullPage: true });
});

test('the index of a review and the criteria of a return', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  const index = page.locator('#review-index');
  await index.locator('[data-review-filter="PENDENTE"]').click();
  await index.locator('[data-review-filter="PENDENTE"]').blur();
  await expect(index).toHaveScreenshot('review-index.png');
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(async () => {
    Object.assign(window.editorTest.record, {
      status: 'rascunho',
      lastReturn: {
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
        ],
      },
    });
    await window.publishReviewerCalendar();
  });
  await assertNoOverflow(page);
  await expect(page.locator('#return-note')).toHaveScreenshot('return-note-criteria.png');
});

test('review with an assessment to save', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  const item = page.locator('#review-items .review-item').first();
  await expect(item.locator('textarea')).toBeEnabled();
  await item.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect(item).toHaveScreenshot('review-criterion-collapsed.png');
  await item.locator('[data-choice="ATENDIDO"]').click();
  await item.locator('textarea').fill('Conferência documental registrada.');
  await expect(item.locator('[data-origin]')).toContainText(/por salvar/i);
  await assertNoOverflow(page);
  await expect(item).toHaveScreenshot('review-pending-save.png');
  await item.locator('[data-choice="NAO_ATENDIDO"]').click();
  await expect(item).toHaveScreenshot('review-not-attended.png');
  await item.locator('[data-choice="NAO_APLICAVEL"]').click();
  await expect(item).toHaveScreenshot('review-not-applicable.png');
});

test('review calendar with the dates of the open criterion', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('review'));
  await page.evaluate(() => window.reviewUiTest.publishDatedCalendar());
  await page.locator('[data-open-review]').first().click();
  const calendar = page.getByRole('region', { name: 'Calendário' });
  await expect(calendar).toBeVisible();
  // Narrow, the calendar opens when asked.
  const toggle = calendar.getByRole('button', { name: 'Mostrar' });
  if (await toggle.isVisible()) await toggle.click();
  await openCriterion(page, 'XII');
  const plan = calendar.getByRole('button', { name: /^19 de fevereiro de 2027: Prazo de entrega/ });
  await expect(plan).toHaveAttribute('data-emphasis', 'open');
  await plan.click();
  await expect(page.locator('.review-date-card')).toContainText('Plano de Ensino');
  await calendar.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await assertNoOverflow(page);
  await expect(calendar).toHaveScreenshot('review-calendar.png');
});

test('calendar editor and its event form', async ({ page, fixtureServer }) => {
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await expect(page.locator('#record-title')).toHaveText('2027 — Campus de teste');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-editor.png', { fullPage: true });
  await selectEditorSection(page, 'events');
  await editCampusEvent(page, 'local-event');
  await expect(page.locator('#event-form')).toBeVisible();
  await assertNoOverflow(page);
  const eventHeading = page.locator('#event-name');
  await expect(eventHeading).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      eventHeading.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const header = document.querySelector('.ui-panel-header')!.getBoundingClientRect();
        const hit = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        return (
          bounds.top >= header.bottom && (hit === element || Boolean(hit && element.contains(hit)))
        );
      }),
    )
    .toBe(true);
  // Capture the actual viewport after Edit; element screenshots of a taller form
  // scroll it again and can crop away the heading or reposition sticky feedback.
  await expect(page).toHaveScreenshot('calendar-editor-event.png');
  await expect(eventHeading).toBeInViewport({ ratio: 1 });
});

test('missing courses in the header and the identity panel', async ({ page, fixtureServer }) => {
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await page.evaluate(() => {
    window.editorTest.record.courses = '';
    return window.publishReviewerCalendar();
  });
  await expect(page.locator('#calendar-identity')).toContainText('Cursos não informados');
  await assertNoOverflow(page);
  await expect(page.locator('#record-heading')).toHaveScreenshot('identity-missing.png');
  await page.locator('#calendar-identity-edit').click();
  await page.locator('#calendar-courses').fill('Técnico em Informática');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('identity-panel.png');
});

test('the name panel keeps campus and year fixed', async ({ page, fixtureServer }) => {
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await page.locator('#calendar-rename').click();
  await page.locator('#calendar-label').fill('Proposta com recesso em julho');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('name-panel.png');
});

test('step 6 lists activities and opens one in the side panel', async ({ page, fixtureServer }) => {
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await expect(page.locator('#record-title')).toBeVisible();
  await selectEditorSection(page, 'events');
  await expect(page.locator('#activity-checklist')).toBeVisible();
  await assertNoOverflow(page);
  // Opening a step scrolls to its heading, sooner or later, and the sticky summary is drawn where
  // that scroll stands: the capture starts from the top of the page, where it sits in the flow.
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  // Keep the full list and persistent count, without moving the emulated viewport.
  expect(await fullPageScreenshot(page)).toMatchSnapshot('activity-list.png');
  await page.locator('[data-activity-open="recognition:cycle:annual"]').click();
  await expect(page.locator('#event-form-title')).toBeFocused();
  await expect(page).toHaveScreenshot('activity-panel.png');
});

test('event creation explains the pending draft beside the visible action', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
  await expect(page.locator('#record-title')).toBeVisible();
  await selectEditorSection(page, 'events');
  await page.locator('#new-event').click();
  await page.locator('#event-name').fill('Encontro com as famílias');
  await page.locator('#close-event-panel').click();
  await page.locator('#new-event').click();
  await expect(page.locator('#pending-event-title')).toBeFocused();
  await expect(page.locator('#new-event')).toBeVisible();
  await assertNoOverflow(page);
  await expect(page.locator('#pending-event')).toHaveScreenshot('event-pending-draft.png');
});

test('destructive confirmation with preserved data explained', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('confirmation'));
  await page.locator('#trigger').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Seus dados serão preservados');
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('confirmation.png', { fullPage: true });
});

test('annual Saturdays keep the selection panel next to the year grid', async ({
  page,
  fixtureServer,
}, testInfo) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await addPeriod(page, '2027-03-01', '2027-04-30');
  await savedState(page);
  await selectEditorSection(page, 'days');
  await page.locator('#saturday-dates input[value="2027-03-06"]').check();
  await page.locator('#saturday-dates input[value="2027-04-03"]').check();
  // On a phone the panel opens as a dialog from the sticky bar.
  if (testInfo.project.name === 'chromium-mobile') {
    await page.locator('#saturday-open-panel').click();
    await expect(page.locator('dialog#saturday-panel')).toHaveJSProperty('open', true);
  }
  await page.locator('#saturday-name').fill('Reposição de aulas');

  // Mobile full-page captures shift an intermediate scroll position a few pixels per capture;
  // the end of the page is stable and still shows the panel fields in both layouts.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.locator('#saturday-name').focus();
  await expect
    .poll(() =>
      page.locator('#saturday-name').evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const feedback = document.querySelector('.editor-feedback')!.getBoundingClientRect();
        return (
          bounds.top >= feedback.bottom &&
          document.elementFromPoint(
            bounds.left + bounds.width / 2,
            bounds.top + bounds.height / 2,
          ) === element
        );
      }),
    )
    .toBe(true);
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-saturdays.png', { fullPage: true });
});

test('notice tones keep their colors, icons and slots readable', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('notice'));
  await expect(page.locator('#notice-danger')).toBeVisible();
  await assertNoOverflow(page);
  await expect(page).toHaveScreenshot('notice-gallery.png', { fullPage: true });
});
