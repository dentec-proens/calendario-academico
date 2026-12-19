import type { Page } from '@playwright/test';

/**
 * A section of the portal, in the menu that the name of the page opens in the bar: its links are
 * out of sight until then, so the menu is opened first, as a person does.
 */
export async function sectionLink(page: Page, id: string) {
  const toggle = page.locator('.sections-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  return page.locator(`#portal-navigation [data-page="${id}"]`);
}
