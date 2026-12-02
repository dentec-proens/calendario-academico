import type { Page } from '@playwright/test';

/** Opens one of the parts of the parecer: the review, the history or what goes to the SEI. */
export const openReviewTab = (page: Page, tab: 'revisao' | 'historico' | 'exportar') =>
  page.locator(`#review-section-tab-${tab}`).click();

/** The process number is with the document it identifies: fills it and comes back to the review. */
export async function fillProcess(page: Page, value: string) {
  await openReviewTab(page, 'exportar');
  await page.locator('#review-process').fill(value);
  await openReviewTab(page, 'revisao');
}
