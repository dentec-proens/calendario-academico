import { expect, type Locator, type Page } from '@playwright/test';

/** Opens one of the parts of the parecer: the review, the submissions or what goes to the SEI. */
export const openReviewTab = (page: Page, tab: 'revisao' | 'envios' | 'exportar') =>
  page.locator(`#review-section-tab-${tab}`).click();

/** A criterion of the parecer's list, by its line. */
export const criterionItem = (page: Page, id: string) =>
  page.locator(`#review-items .review-item[data-criterion="${id}"]`);

/** The header of the block a criterion belongs to, which opens and closes the block. */
export const blockToggle = (item: Locator) =>
  item.locator('xpath=ancestor::section[1]').locator('.review-criteria-section__toggle');

/**
 * Opens a criterion by its line, as the reviewer does: only the open one shows its rule, what the
 * calendar registers and the assessment. The line of the open criterion no longer answers. A line
 * in a closed block is out of sight: the reviewer opens the block first.
 */
export async function openItem(item: Locator) {
  if ((await item.getAttribute('data-open')) === null) {
    const block = blockToggle(item);
    if ((await block.getAttribute('aria-expanded')) === 'false') await block.click();
    await item.locator('.review-item__toggle').click();
  }
  await expect(item).toHaveAttribute('data-open', 'true');
  return item;
}

/** Opens every block of the list, which is then longer than the window and scrolls the page. */
export async function openAllBlocks(page: Page) {
  const closed = page.locator('.review-criteria-section__toggle[aria-expanded="false"]');
  while (await closed.count()) await closed.first().click();
}

export const openCriterion = (page: Page, id: string) => openItem(criterionItem(page, id));

/** The first criterion of the list, opened: the parecer starts at the first one still to assess. */
export const openFirstCriterion = (page: Page) =>
  openItem(page.locator('#review-items .review-item').first());

/** The observation of the first criterion: a text the parecer saves, as any edit. */
export const firstNote = (page: Page) =>
  page.locator('#review-items .review-item').first().locator('[data-notes]');

/** Fills the first criterion's observation, opening the criterion when closed. */
export async function fillNote(page: Page, value: string) {
  await openFirstCriterion(page);
  await firstNote(page).fill(value);
}
