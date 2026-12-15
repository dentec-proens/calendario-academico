import { test, expect } from './test.ts';

for (const width of [1440, 390, 320]) {
  test(`page actions share their appearance and right alignment at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    for (const path of [
      '/calendarios',
      '/eventos-institucionais',
      '/campi',
      '/contas',
      // The operations log shows its action only after older pages are loaded.
    ]) {
      await page.goto(origin + path);
      const action = page.locator('.page-action');
      await expect(action).toBeVisible();
      await expect(action).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(action).toHaveCSS('color', 'rgb(12, 80, 58)');
      const alignment = await action.evaluate((button) => {
        const parent = button.parentElement!;
        const style = getComputedStyle(parent);
        return Math.abs(
          button.getBoundingClientRect().right -
            (parent.getBoundingClientRect().right -
              parseFloat(style.paddingRight) -
              parseFloat(style.borderRightWidth)),
        );
      });
      expect(alignment, path).toBeLessThan(2);
      await page.locator('#panel-title').focus();
      for (let tab = 0; tab < 15; tab++) {
        await page.keyboard.press('Tab');
        if (await action.evaluate((button) => button === document.activeElement)) break;
      }
      await expect(action).toBeFocused();
      await expect(action).toBeInViewport();
      expect(
        await action.evaluate((button) => {
          const bounds = button.getBoundingClientRect();
          return button.contains(
            document.elementFromPoint(
              bounds.left + bounds.width / 2,
              bounds.top + bounds.height / 2,
            ),
          );
        }),
        path,
      ).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
  });
  test(`review row actions remain keyboard accessible and unobstructed at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/revisoes?multiple-reviews=1');
    const rows = page.locator('#review-calendars > li');
    await expect(rows).toHaveCount(2);
    await expect(page.locator('.page-action')).toHaveCount(0);
    const first = rows.nth(0).getByRole('button', { name: 'Assumir parecer' });
    const second = rows.nth(1).getByRole('button', { name: 'Assumir parecer' });
    const firstOpen = rows.nth(0).getByRole('link', { name: 'Ver parecer' });
    await expect(firstOpen).toHaveAttribute('href', '/revisoes/calendar-a');
    await expect(rows.nth(1).getByRole('link', { name: 'Ver parecer' })).toHaveAttribute(
      'href',
      '/revisoes/calendar-b',
    );
    await page.locator('#panel-title').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-review-mode="active"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-review-mode="closed"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#review-tab-enviado')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#review-holder-filter')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#campus-filter')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#review-search')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-quick-filter="meus"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-quick-filter="livres"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(firstOpen).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(rows.nth(0).getByRole('link', { name: 'Abrir calendário' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(second).toBeFocused();
    await expect(second).toBeInViewport();
    expect(
      await second.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
        );
      }),
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.keyboard.press('Tab');
    await expect(rows.nth(1).getByRole('link', { name: 'Ver parecer' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(origin + '/revisoes/calendar-b');
    await expect(page.locator('#review-heading')).toContainText('Calendário calendar-b');
  });
}
