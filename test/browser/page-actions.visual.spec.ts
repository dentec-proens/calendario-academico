import { test, expect } from './test.ts';

for (const [path, name] of [
  ['/calendarios/lixeira', 'calendar-trash'],
  ['/eventos-institucionais', 'institutional-events'],
  ['/campi', 'campuses'],
  ['/contas', 'accounts'],
  ['/revisoes', 'reviews'],
]) {
  test(`page controls on ${name}`, async ({ page, fixtureServer }) => {
    await page.clock.setFixedTime(new Date('2026-10-23T12:00:00-03:00'));
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + path);
    if (path === '/revisoes') {
      await expect(page.getByRole('button', { name: 'Assumir parecer' })).toBeVisible();
      await expect(page.locator('[data-review-label]')).toHaveText('Parecer não iniciado');
      await expect(page.locator('.page-action')).toHaveCount(0);
    } else if (path === '/calendarios/lixeira')
      await expect(page.locator('#calendar-trash-list')).toBeVisible();
    else if (path === '/campi') {
      await expect(page.locator('#campus-list')).toBeVisible();
      await expect(page.locator('.page-action')).toHaveCount(0);
    } else await expect(page.locator('.page-action')).toBeVisible();
    await expect(page).toHaveScreenshot(`${name}.png`);
  });
}
