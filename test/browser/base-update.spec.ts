import { selectEditorSection } from './editor-navigation.ts';
import type * as EditorFixture from '../fixtures/editor-client.ts';
import { test, expect } from './test.ts';

test('newer rules are told and ask for nothing', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(() => {
    const { record } = window.editorTest;
    // Last saved before the rules of 4 November and every later version.
    record.updatedAt = '2026-11-03T12:00:00Z';
    record.version++;
    return window.publishReviewerCalendar();
  });
  const notice = page.locator('#base-changes-notice');
  await expect(notice).toContainText('As novas regras não alteraram suas datas.');
  await expect(notice).toContainText('Trancamento de curso');
  await expect(notice).not.toContainText('consup-292');
  expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
});

test('a returned calendar is warned that a review would have to be redone', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(() => {
    const { record } = window.editorTest;
    record.updatedAt = '2026-11-03T12:00:00Z';
    record.status = 'devolvido';
    record.version++;
    return window.publishReviewerCalendar();
  });
  await expect(page.locator('#base-changes-notice')).toContainText(
    'Se já houver parecer, ele precisará ser refeito sob estas regras.',
  );
});

test('an equivalent base advance stays invisible and writes nothing', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));

  await selectEditorSection(page, 'periods');
  await page.locator('[data-edit-organization="integrado"]').click();
  await page.locator('#offer-integrado-period-0-start').fill('2027-03-01');
  await page.evaluate(async () => {
    const modulePath = '/test/fixtures/editor-client.ts';
    const module = (await import(modulePath)) as typeof EditorFixture;
    module.record.currentCatalogueRevision = 3;
    module.publish();
  });
  await expect(page.locator('#offer-integrado-period-0-start')).toHaveValue('2027-03-01');
  expect(
    await page.evaluate(() => ({
      saves: window.editorTest.calls.saves,
      version: window.editorTest.record.version,
      revision: window.editorTest.record.catalogueRevision,
    })),
  ).toEqual({ saves: 0, version: 1, revision: 1 });
});
