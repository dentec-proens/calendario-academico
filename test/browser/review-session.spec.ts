import { test, expect } from './test.ts';
import type {} from '../fixtures/review-session-client.ts';
import { openFirstCriterion } from './review-tabs.ts';
import { sectionLink } from './portal-sections.ts';

for (const loading of ['bootstrap', 'authentication'] as const) {
  test(`review observations survive calendar campus filters and transient ${loading} loading`, async ({
    page,
    fixtureServer,
  }) => {
    await page.goto(await fixtureServer('review-session', { autosave: 'real' }));
    await page.locator('[data-open-review]').first().click();
    const criterion = page.locator('#review-items .review-item').first();
    await expect(criterion).toBeVisible();
    // The page's timers stop, the autosave's among them: the observation stays unsaved while the
    // person navigates, however long it takes.
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await criterion.locator('[data-choice="NAO_ATENDIDO"]').click();
    await criterion.locator('textarea').fill('Observação ainda não salva após filtrar campus.');
    // The parecer has no portal navigation beside it: the way out is the trail back to the list.
    await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link').click();
    await (await sectionLink(page, 'calendars')).click();
    await page.locator('#campus-filter').selectOption('other-campus');
    await expect(page.locator('[data-delete-calendar="synthetic-review"]')).toHaveCount(0);
    await page.evaluate((mode) => {
      if (mode === 'bootstrap') window.reviewSessionTest.bootstrapLoading(true);
      else window.reviewSessionTest.authenticationLoading(true);
    }, loading);
    await expect(page.locator('#account')).toContainText('Verificando sessão');
    await page.evaluate((mode) => {
      if (mode === 'bootstrap') window.reviewSessionTest.bootstrapLoading(false);
      else window.reviewSessionTest.authenticationLoading(false);
    }, loading);
    await expect(page.locator('#campus-filter')).toHaveValue('other-campus');
    await page.locator('#campus-filter').selectOption('');
    await (await sectionLink(page, 'review-panel')).click();
    await page.locator('[data-open-review="synthetic-review"]').click();
    // Assessed, the criterion is no longer where the parecer starts: the reviewer opens it again.
    const kept = await openFirstCriterion(page);
    await expect(kept.locator('textarea')).toHaveValue(
      'Observação ainda não salva após filtrar campus.',
    );
    await expect(kept.locator('[data-choice="NAO_ATENDIDO"]')).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
}
