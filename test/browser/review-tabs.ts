import type { Page } from '@playwright/test';

/** Opens one of the parts of the parecer: the review, the submissions or what goes to the SEI. */
export const openReviewTab = (page: Page, tab: 'revisao' | 'envios' | 'exportar') =>
  page.locator(`#review-section-tab-${tab}`).click();

/** The process number is with the document it identifies: fills it and comes back to the review. */
export async function fillProcess(page: Page, value: string) {
  await openReviewTab(page, 'exportar');
  await page.locator('#review-process').fill(value);
  await openReviewTab(page, 'revisao');
}
