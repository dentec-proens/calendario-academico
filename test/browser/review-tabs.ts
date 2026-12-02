import type { Page } from '@playwright/test';

/** Opens one of the parts of the parecer: the review, the submissions or what goes to the SEI. */
export const openReviewTab = (page: Page, tab: 'revisao' | 'envios' | 'exportar') =>
  page.locator(`#review-section-tab-${tab}`).click();

/** The observation of the first criterion: a text the parecer saves, as any edit. */
export const firstNote = (page: Page) =>
  page.locator('#review-items > li:first-child [data-notes]');

/** Fills the first criterion's observation, opening it when closed. */
export async function fillNote(page: Page, value: string) {
  const notes = page.locator('#review-items > li:first-child .review-item__notes');
  if (!(await notes.evaluate((element) => (element as HTMLDetailsElement).open)))
    await notes.locator('summary').click();
  await firstNote(page).fill(value);
}
