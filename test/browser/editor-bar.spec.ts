import { test, expect } from './test.ts';
import { selectEditorSection } from './editor-navigation.ts';
import type {} from '../fixtures/editor-client.ts';
import type {} from '../fixtures/editor-session-client.ts';

for (const width of [1440, 390])
  test(`the bar of the window says which calendar is open and how its save goes at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`${await fixtureServer('editor')}?id=synthetic-calendar`);
    const bar = page.locator('.app-bar');
    await expect(bar.locator('#record-name')).toHaveText('2027 — Campus de teste');
    await expect(bar.locator('.status-badge')).toHaveText('Rascunho');
    // The title of the page stays in the content, for who arrives and for assistive technology.
    await expect(page.locator('main h1')).toHaveText('2027 — Campus de teste');

    // The way past the bar comes before it, and lands on the title of the step.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#editor-section-title')).toBeFocused();

    const actions = bar.getByRole('group', { name: 'Ações da página' });
    await expect(actions.getByRole('link', { name: 'Visualizar' })).toBeVisible();
    await expect(actions.locator('[data-lifecycle-action="submit"]')).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Calendários', exact: true })).toHaveAttribute(
      'href',
      /\/calendarios$/,
    );

    // While the save goes well, the bar alone says it.
    const save = bar.locator('#autosave-status');
    await expect(save).toHaveText('');
    await page.locator('#weekdays input[value="5"]').uncheck();
    await expect(save).toHaveText('Alterações salvas');
    await expect(page.locator('.autosave-panel')).toBeHidden();

    await selectEditorSection(page, 'events');
    await expect(page.locator('#editor-section-title')).toContainText('Atividades');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
    if (width === 1440) {
      // With the page scrolled, the calendar and what one does with it stay in reach.
      await expect(bar.locator('#record-name')).toBeInViewport({ ratio: 1 });
      await expect(save).toBeInViewport({ ratio: 1 });
      await expect(actions.locator('[data-lifecycle-action="submit"]')).toBeInViewport({
        ratio: 1,
      });
      expect(
        await page.evaluate(
          () =>
            document.querySelector('.editor-feedback')!.getBoundingClientRect().top >=
            document.querySelector('.app-bar')!.getBoundingClientRect().bottom,
        ),
      ).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

for (const width of [900, 1024])
  test(`the name of the calendar keeps its room beside every decision at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(await fixtureServer('editor'));
    await expect(page.locator('#record-title')).toBeVisible();
    // Reviewed, the administration has the most to decide: reopen, return and publish.
    await page.evaluate(() => {
      window.editorTest.record.status = 'revisado';
      return window.publishReviewerCalendar();
    });
    const bar = page.locator('.app-bar');
    const actions = bar.getByRole('group', { name: 'Ações da página' });
    await expect(actions.locator('[data-lifecycle-action="publish"]')).toBeVisible();
    await expect(bar).toHaveCSS('position', 'sticky');
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const name = box('#record-name');
      const controls = [
        ...document.querySelectorAll('.app-bar__actions :is(a, button), .app-bar #account-menu'),
      ].map((element) => element.getBoundingClientRect());
      return {
        name: name.width,
        clear: controls.every(
          (control) =>
            control.left >= name.right || control.top >= name.bottom || control.right <= name.left,
        ),
        within: controls.every((control) => control.right <= innerWidth && control.left >= 0),
      };
    });
    expect(boxes.name).toBeGreaterThanOrEqual(120);
    expect(boxes.clear).toBe(true);
    expect(boxes.within).toBe(true);
    await expect(bar.locator('#record-name')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

test('what the calendar shows in the bar is held back with the page', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor-session'));
  const bar = page.locator('.app-bar');
  await expect(bar.locator('#record-name')).toBeVisible();
  const view = bar.getByRole('link', { name: 'Visualizar' });
  await expect(view).toBeVisible();

  // In maintenance the page cannot be worked with, and neither can what it put in the bar.
  await page.evaluate(() => window.editorSessionTest.maintenance(true));
  await expect(page.locator('#editor-access-notice')).toBeVisible();
  for (const region of ['title', 'page', 'actions'])
    await expect(bar.locator(`.app-bar__${region}`)).toHaveAttribute('inert', '');
  await page.evaluate(() => window.editorSessionTest.maintenance(false));
  await expect(bar.locator('.app-bar__actions')).not.toHaveAttribute('inert');

  // Until who signs in is known to be who had the calendar open, nothing of it is shown.
  await page.evaluate(() => window.editorSessionTest.bootstrapLoading(true));
  await expect(page.locator('#editor-access-notice')).toBeVisible();
  await expect(bar.locator('#record-name')).toBeHidden();
});
