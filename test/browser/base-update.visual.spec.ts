import { test, expect } from './test.ts';

test('newer rules leave only an informative notice', async ({ page, fixtureServer }) => {
  await page.clock.setFixedTime(new Date('2026-10-23T12:00:00-03:00'));
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(() => {
    const { record } = window.editorTest;
    record.updatedAt = '2026-11-03T12:00:00Z';
    record.version++;
    return window.publishReviewerCalendar();
  });
  const notice = page.locator('#base-changes-notice');
  await expect(notice).toContainText('As novas regras não alteraram suas datas.');
  await expect(notice).toHaveScreenshot('rules-notice.png');
});
