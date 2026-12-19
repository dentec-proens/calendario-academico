import { test, expect } from './test.ts';

for (const width of [1440, 390, 320]) {
  test(`page actions are in the bar, in reach of the keyboard and of a finger, at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    for (const [path, name] of [
      ['/calendarios', 'Novo calendário'],
      ['/eventos-institucionais', 'Novo evento institucional'],
      ['/contas', 'Nova conta'],
    ]) {
      await page.goto(origin + path);
      const action = page
        .locator('.app-bar')
        .getByRole('group', { name: 'Ações da página' })
        .getByRole('button', { name });
      await expect(action).toBeVisible();
      await expect(action).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(action).toHaveCSS('color', 'rgb(12, 80, 58)');
      // With room for one line the action ends it, before who is signed in; narrow, it has a
      // line of its own under the name of the page.
      const place = await action.evaluate((button) => {
        const bounds = button.getBoundingClientRect();
        const account = document.querySelector('.app-bar .header-actions')!.getBoundingClientRect();
        const title = document.querySelector('.app-bar__title')!.getBoundingClientRect();
        return {
          beside: bounds.right <= account.left && bounds.top < account.bottom,
          under: bounds.top >= title.bottom,
        };
      });
      expect(width === 1440 ? place.beside : place.under, path).toBe(true);
      // It comes before the content, after the way to the other sections.
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeFocused();
      for (let tab = 0; tab < 6; tab++) {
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
      // The keyboard opens the form, as a click does.
      await page.keyboard.press('Enter');
      await expect(page.locator('.collection-form h2')).toBeFocused();
      await expect(action).toHaveCount(0);
    }
  });
  test(`page actions have the size a finger needs at ${width}px`, async ({
    browser,
    fixtureServer,
  }) => {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/calendarios');
    const actions = page.locator('.app-bar').getByRole('group', { name: 'Ações da página' });
    await expect(actions.getByRole('button', { name: 'Novo calendário' })).toBeVisible();
    for (const action of await actions.locator('a, button').all())
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await context.close();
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
