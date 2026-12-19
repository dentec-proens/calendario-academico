import { test, expect } from './test.ts';
import { sectionLink } from './portal-sections.ts';

test('admin manages campus SEI and manual flow independently and expands multiple calendars', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/campi?campus-overview=1');

  await expect(page.locator('#campus-list')).toBeVisible();
  await expect(page.locator('[data-coverage-filter="all"] strong')).toHaveText('4');
  await expect(page.locator('[data-coverage-filter="sem-envio"] strong')).toHaveText('1');
  await expect(page.locator('[data-coverage-filter="em-tramitacao"] strong')).toHaveText('1');
  await expect(page.locator('[data-coverage-filter="vigente"] strong')).toHaveText('1');
  await expect(page.locator('[data-coverage-filter="manual"] strong')).toHaveText('1');

  // Campuses with 1 or more calendars expand uniformly via toolbar "Expandir todos" and highlight the block.
  await expect(page.locator('[data-campus-subrow="campus-a"]')).toHaveCount(0);
  await expect(page.locator('[data-campus-subrow="campus-b"]')).toHaveCount(0);
  await page.locator('[data-expand-all]').click();
  await expect(page.locator('[data-campus-row="campus-a"]')).toHaveAttribute(
    'data-expanded',
    'true',
  );
  await expect(page.locator('[data-campus-row="campus-b"]')).toHaveAttribute(
    'data-expanded',
    'true',
  );
  await expect(page.locator('[data-campus-subrow="campus-a"]')).toBeVisible();
  await expect(page.locator('[data-campus-subrow="campus-b"]')).toBeVisible();
  await expect(page.locator('[data-campus-row="campus-a"]')).toContainText('23411.000101/2026-01');
  await expect(page.locator('[data-campus-calendar="calendar-a"]')).toContainText(
    'Pessoa parecerista',
  );
  await expect(page.locator('[data-campus-calendar="calendar-b"]')).toContainText(
    'Sem parecerista',
  );
  await page.locator('[data-expand-all]').click();
  await expect(page.locator('[data-campus-subrow="campus-a"]')).toHaveCount(0);
  await expect(page.locator('[data-campus-subrow="campus-b"]')).toHaveCount(0);

  // Filter by coverage card and search by SEI process.
  await page.locator('[data-coverage-filter="manual"]').click();
  await expect(page.locator('[data-campus-row]')).toHaveCount(1);
  await expect(page.locator('[data-campus-row="campus-d"]')).toContainText('Campus Pinhais');
  await page.locator('[data-coverage-filter="all"]').click();

  await page.locator('#campus-search').fill('000201/2026');
  await expect(page.locator('[data-campus-row]')).toHaveCount(1);
  await expect(page.locator('[data-campus-row="campus-b"]')).toContainText('Campus Londrina');
  await page.locator('#campus-search').fill('');

  // Admin sets SEI on Campus Palmas independently of manual flow.
  await page.locator('[data-edit-campus-sei="campus-c"]').click();
  await expect(page.locator('#campus-sei-dialog')).toBeVisible();
  await page.locator('#campus-sei-input').fill('23411.005555/2026-22');
  await page.getByRole('button', { name: 'Salvar processo' }).click();
  await expect(page.locator('#campus-sei-dialog')).toHaveCount(0);
  await expect(page.locator('[data-campus-row="campus-c"]')).toContainText('23411.005555/2026-22');

  // Admin marks Campus Palmas as manual SEI flow and then restores system flow; SEI stays intact.
  await page.locator('[data-manual-flow="campus-c"]').click();
  await expect(page.locator('#campus-manual-flow-dialog')).toBeVisible();
  await page.locator('#manual-flow-note').fill('Optou por tramitar 100% no SEI');
  await page.getByRole('button', { name: 'Marcar fluxo manual' }).click();

  await expect(page.locator('#campus-manual-flow-dialog')).toHaveCount(0);
  await expect(page.locator('[data-coverage-filter="manual"] strong')).toHaveText('2');
  await expect(page.locator('[data-coverage-filter="sem-envio"] strong')).toHaveText('0');
  await expect(page.locator('[data-campus-row="campus-c"]')).toContainText('23411.005555/2026-22');

  await page.locator('[data-manual-flow="campus-c"]').click();
  await page.getByRole('button', { name: 'Retomar fluxo no sistema' }).click();
  await expect(page.locator('[data-coverage-filter="manual"] strong')).toHaveText('1');
  await expect(page.locator('[data-coverage-filter="sem-envio"] strong')).toHaveText('1');
  await expect(page.locator('[data-campus-row="campus-c"]')).toContainText('23411.005555/2026-22');
});

for (const width of [1440, 390]) {
  test(`a campus calendar shows its situation inside its column at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/campi?campus-overview=1');
    await page.locator('[data-expand-all]').click();
    const item = page.locator('[data-campus-calendar="calendar-b"]');
    // The status column is the item's second grid cell.
    const cell = item.locator(':scope > div').nth(1);
    const badge = cell.locator('.status-badge');
    await expect(badge).toHaveText('Enviado para análise');
    const [cellBox, badgeBox] = await Promise.all([cell.boundingBox(), badge.boundingBox()]);
    expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(cellBox!.x + cellBox!.width);
  });
}

test('reviewer edits SEI for unpublished campuses but sees no manual-flow controls', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/campi?campus-overview=1&role=PARECERISTA');

  await expect(page.locator('#campus-list')).toBeVisible();
  await expect(await sectionLink(page, 'campuses')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-manual-flow]')).toHaveCount(0);

  // Published campus (Londrina) hides SEI editing for reviewers; unpublished campus (Palmas) allows it.
  await expect(page.locator('[data-edit-campus-sei="campus-b"]')).toHaveCount(0);
  await page.locator('[data-edit-campus-sei="campus-c"]').click();
  await page.locator('#campus-sei-input').fill('23411.006666/2026-33');
  await page.getByRole('button', { name: 'Salvar processo' }).click();
  await expect(page.locator('[data-campus-row="campus-c"]')).toContainText('23411.006666/2026-33');
});

for (const width of [1440, 390, 320]) {
  test(`campus overview fits without horizontal overflow at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/campi?campus-overview=1');
    await expect(page.locator('#campus-list')).toBeVisible();
    await page.locator('[data-expand-all]').click();
    await expect(page.locator('[data-campus-subrow="campus-a"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
