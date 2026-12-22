import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import type {} from '../fixtures/review-ui-client.ts';
import { criterionItem, openAllBlocks, openCriterion, openReviewTab } from './review-tabs.ts';

/** The parecer of a calendar with dates of every kind the calendar draws. */
async function openDated(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('[data-open-review]').first()).toBeVisible();
  await page.evaluate(() => window.reviewUiTest.publishDatedCalendar());
  await page.locator('[data-open-review]').first().click();
  const calendar = page.getByRole('region', { name: 'Calendário' });
  await expect(calendar).toBeVisible();
  return calendar;
}
const openItem = (page: Page) => page.locator('#review-items .review-item[data-open]');
/** The card of a date, previewed or pinned: one for the whole calendar. */
const dateCard = (page: Page) => page.locator('#review-date-card');
/** Rests the mouse on the middle of a piece of a strip. */
async function rest(page: Page, piece: Locator) {
  const box = (await piece.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
}
/** Takes the grid to a month by its cell on the year bar. */
const goTo = (calendar: Locator, month: string) =>
  calendar.getByRole('button', { name: `Ir para ${month}` }).click();
/** The months the year bar rings as shown by the grid. */
const ringed = (calendar: Locator) =>
  calendar
    .locator('.review-calendar__year [aria-current]')
    .evaluateAll((cells) =>
      cells.map((cell) => cell.getAttribute('aria-label')!.replace('Ir para ', '')),
    );
/** The name of the month shown fixed above the weekday row as the grid scrolls. */
const shownMonth = (calendar: Locator) => calendar.locator('.review-calendar__month');

test('the parecer takes the window, with the way back and its parts in the bar', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(await fixtureServer('review'));
  await page.locator('[data-open-review]').first().click();
  await expect(page.getByRole('region', { name: 'Calendário' })).toBeVisible();
  // From one edge of the window to the other, with only the breathing room of a panel.
  const wide = (await page.locator('.portal-workspace').boundingBox())!;
  expect(wide.x).toBeLessThanOrEqual(16);
  expect(1440 - (wide.x + wide.width)).toBeCloseTo(wide.x, 0);

  // The bar is the page's: the way back, which calendar it is and its parts.
  const bar = page.getByRole('banner');
  await expect(bar.getByRole('link', { name: 'Revisões' })).toBeVisible();
  await expect(bar.getByRole('heading', { level: 2 })).toHaveText(/^2027 — /);
  await expect(bar.getByRole('tablist', { name: 'Partes do parecer' })).toBeVisible();
  // The save and the decisions that wait for it hold the foot of the window, in one line.
  const foot = page.locator('.review-bar');
  await expect(foot.locator('[data-lifecycle-action]').first()).toBeVisible();
  await expect(foot.locator('.review-save-status')).toBeVisible();
  const footBox = (await foot.boundingBox())!;
  expect(footBox.y + footBox.height).toBeCloseTo(900, 0);
  expect(footBox.height).toBeLessThanOrEqual(60);
  // The calendar beside the criteria ends above it.
  const pane = (await page.getByRole('region', { name: 'Calendário' }).boundingBox())!;
  expect(pane.y + pane.height).toBeLessThanOrEqual(footBox.y);
  // Along the criteria it stays at the top, over the content.
  await openAllBlocks(page);
  await page.locator('#review-criteria [data-ruleset]').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(bar.getByRole('heading', { level: 2 })).toBeInViewport();
  const stuck = (await bar.boundingBox())!;
  expect(stuck.y).toBe(0);
  expect(stuck.height).toBeLessThanOrEqual(64);

  // Narrow, the calendar is named at the top and the decisions wait at the foot of the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(bar.getByRole('heading', { level: 2 })).toBeInViewport();
  const decisions = (await page.locator('.review-bar').boundingBox())!;
  expect(decisions.y + decisions.height).toBeCloseTo(844, 0);
});

test('the calendar stays beside the criteria and shows the dates of the open one', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calendar = await openDated(page, await fixtureServer('review'));
  const [list, beside] = await Promise.all([
    page.locator('#review-items').boundingBox(),
    calendar.boundingBox(),
  ]);
  expect(beside!.x).toBeGreaterThanOrEqual(list!.x + list!.width);

  // The dates the open criterion reads stand out, and its first one comes into view by itself.
  await openCriterion(page, 'XII');
  const plan = calendar.getByRole('button', {
    name: /^19 de fevereiro de 2027: Prazo de entrega do Plano de Ensino — 1º semestre\. Campus\. Critérios: Plano de Ensino, PIT e RIT$/,
  });
  await expect(plan).toHaveAttribute('data-emphasis', 'open');
  await expect(plan).toBeInViewport();
  await expect(shownMonth(calendar)).toHaveText('Fevereiro de 2027');
  // The panel has no title row: it starts with whose dates it follows. The way to each of them is
  // the date itself, where the open criterion writes it.
  const follow = calendar.locator('.review-calendar__follow');
  await expect(follow).toHaveText('Acompanhando Plano de Ensino, PIT e RIT');
  await expect(openItem(page).getByRole('button', { name: /^Ver .+ no calendário$/ })).toHaveText([
    '19 fev',
  ]);
  const [side, row] = await Promise.all([calendar.boundingBox(), follow.boundingBox()]);
  expect(row!.y - side!.y).toBeLessThan(2);
  // A date of another block is drawn, as context, without standing out.
  await expect(
    calendar.getByRole('button', {
      name: /^8 a 9 de fevereiro de 2027: Carnaval\. Base institucional/,
    }),
  ).toHaveAttribute('data-emphasis', 'other');
  // A stage reads as its first and its last day, never as a strip over every week between.
  await expect(
    calendar
      .getByRole('button', {
        name: /^1 de fevereiro a 16 de abril de 2027: 1ª etapa de avaliação — Técnico integrado\./,
      })
      .locator('.review-calendar__label'),
  ).toHaveText('▸ 1ª etapa de avaliação — Técnico integrado');
  // The year bar marks the month of the dates of the open criterion and rings the months shown.
  const months = calendar.getByRole('list', { name: 'Meses do calendário' }).getByRole('button');
  await expect.poll(() => ringed(calendar)).toContain('fevereiro de 2027');
  await expect(
    calendar
      .getByRole('button', { name: 'Ir para fevereiro de 2027' })
      .locator('[data-kind="open"]'),
  ).toHaveCount(1);
  // Dates of another year, registered for reference, are on the calendar too.
  await expect(months.first()).toHaveAccessibleName('Ir para dezembro de 2026');
  await expect(months.last()).toHaveAccessibleName('Ir para dezembro de 2027');
  await months.first().click();
  await expect(
    calendar.getByRole('button', { name: /^14 a 18 de dezembro de 2026: Matrícula de veteranos/ }),
  ).toBeInViewport();
  await expect.poll(() => ringed(calendar)).toContain('dezembro de 2026');

  // Two criteria may start at the same date: each one opened from the list brings it into view.
  const council = calendar.getByRole('button', {
    name: /^17 de abril de 2027: Conselho de classe — 1ª etapa\./,
  });
  await openCriterion(page, 'saturdays');
  await expect(council).toBeInViewport();
  await goTo(calendar, 'setembro de 2027');
  await expect(council).not.toBeInViewport();
  await openCriterion(page, 'XIII');
  await expect(council).toBeInViewport();

  // Along the list, the calendar stays whole in view, under the bar of the page.
  await openAllBlocks(page);
  await criterionItem(page, 'minutes').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(calendar).toBeInViewport({ ratio: 1 });
  const [panel, bar] = await Promise.all([
    calendar.boundingBox(),
    page.getByRole('banner').boundingBox(),
  ]);
  expect(panel!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(900);
});

test('the calendar is every week of the year in one grid, mapped by the year bar', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  const grid = calendar.getByRole('toolbar');
  // The criterion open at first has no dates: the grid starts at January of the calendar's year,
  // though a date of December before it is registered for reference.
  await expect(calendar.locator('.review-calendar__follow')).toContainText(
    'nenhuma data no calendário',
  );
  await expect(shownMonth(calendar)).toHaveText('Janeiro de 2027');
  expect(await grid.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  // Weeks flow continuously inside the panel without inline month headings; the fixed title sits
  // above the grid and the stepped boundary marks each month transition.
  await expect(grid.getByRole('heading')).toHaveCount(0);
  expect(await grid.evaluate((box) => box.scrollHeight > 4 * box.clientHeight)).toBe(true);
  const julyWeeks = grid.locator('.review-calendar__week[data-month="2027-07"]');
  await expect(julyWeeks.nth(0).locator('[data-first]')).toHaveText(['1 jul']);
  await expect(julyWeeks.nth(0).locator('[data-month-edge]')).toHaveText(['1 jul', '2', '3']);
  await expect(julyWeeks.nth(1).locator('[data-month-edge]')).toHaveText(['4', '5', '6', '7']);

  // A month of the year bar is scrolled to, and the bar rings the months the grid shows.
  await goTo(calendar, 'junho de 2027');
  await expect(shownMonth(calendar)).toHaveText('Junho de 2027');
  await expect
    .poll(() => ringed(calendar))
    .toEqual(expect.arrayContaining(['junho de 2027', 'julho de 2027']));
  expect(await ringed(calendar)).not.toContain('maio de 2027');
  // The ring and fixed month title follow the grid as the reviewer scrolls it.
  await grid.evaluate((box) => box.scrollBy({ top: 3 * box.clientHeight }));
  await expect.poll(() => ringed(calendar)).not.toContain('junho de 2027');
  await expect(shownMonth(calendar)).not.toHaveText('Junho de 2027');
  await goTo(calendar, 'janeiro de 2027');
  await expect(shownMonth(calendar)).toHaveText('Janeiro de 2027');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a criterion that only has what a search by name finds shows those dates as its own', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calendar = await openDated(page, await fixtureServer('review'));
  const carnival = calendar.getByRole('button', {
    name: /^8 a 9 de fevereiro de 2027: Carnaval\. Base institucional/,
  });
  // Holidays have no activity to link a date to: what the name finds is all there is, so nothing
  // tells such a date from a surer one, and the legend names no date that "may serve".
  await openCriterion(page, 'II');
  await expect(carnival).toHaveAttribute('data-emphasis', 'open');
  const legend = calendar.getByRole('list', { name: 'Legenda' });
  await expect(legend.getByRole('listitem')).toHaveText([
    'este critério',
    'outras datas',
    'interna',
  ]);
  // Beside dates the campus linked, a date found by name is one that may serve the criterion.
  await openCriterion(page, 'XIII');
  await expect(legend.getByRole('listitem')).toHaveText([
    'este critério',
    'pode atender',
    'outras datas',
    'interna',
  ]);
});

test('a long date is drawn by its first and last day, and nothing between', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  const grid = calendar.getByRole('toolbar');
  // Ten weeks of a deadline: one control, on its first day, named with the whole range.
  const results = calendar.getByRole('button', {
    name: /^2 de fevereiro a 16 de abril de 2027: Prazo de lançamento dos resultados — 1ª etapa\./,
  });
  // On the grid a mark says which limit it is, and the name is cut at the day of the date: the
  // control takes that day alone, and its card says the name whole.
  await expect(results.locator('.review-calendar__label')).toHaveText(
    '▸ Prazo de lançamento dos resultados — 1ª etapa',
  );
  const [control, day] = await Promise.all([
    results.boundingBox(),
    grid.locator('.review-calendar__day').first().boundingBox(),
  ]);
  expect(control!.width).toBeLessThanOrEqual(day!.width);
  const marks = grid.locator('.review-calendar__date', { hasText: 'Prazo de lançamento' });
  await expect(marks.locator('.review-calendar__label')).toHaveText([
    '▸ Prazo de lançamento dos resultados — 1ª etapa',
    '◂ Prazo de lançamento dos resultados — 1ª etapa',
  ]);
  // Each mark covers its own day alone: Tuesday the 2nd of February, Friday the 16th of April.
  const covered = (mark: Locator) =>
    mark.evaluate((element) => {
      const strip = element.querySelector('.review-calendar__strip')!.getBoundingClientRect();
      const days = [
        ...element.closest('.review-calendar__week')!.querySelectorAll('.review-calendar__day'),
      ];
      return days.flatMap((day) => {
        const { left, width } = day.getBoundingClientRect();
        const middle = left + width / 2;
        return strip.left <= middle && middle <= strip.right ? [day.textContent] : [];
      });
    });
  expect(await covered(marks.first())).toEqual(['2']);
  expect(await covered(marks.last())).toEqual(['16']);
  // The end mark is no second stop of the keyboard, nor a second date for assistive technology.
  await expect(marks.last()).toHaveAttribute('aria-hidden', 'true');
  await expect(marks.last()).not.toHaveAttribute('tabindex');

  // Either mark chooses the date, whole: both show as chosen, and its card, hung from the mark
  // pressed, tells the whole range.
  await goTo(calendar, 'abril de 2027');
  await marks.last().click();
  await expect(marks.first()).toHaveAttribute('data-chosen', 'true');
  await expect(marks.last()).toHaveAttribute('data-chosen', 'true');
  const card = dateCard(page);
  await expect(card.locator('.review-date-card__name')).toHaveText(
    'Prazo de lançamento dos resultados — 1ª etapa',
  );
  await expect(card).toContainText('ter. 2 de fevereiro a sex. 16 de abril de 2027 · 74 dias');
  const below = async (mark: Locator) => {
    const [strip, box] = await Promise.all([mark.boundingBox(), card.boundingBox()]);
    return box!.y >= strip!.y + strip!.height && box!.y - (strip!.y + strip!.height) < 12;
  };
  await expect.poll(() => below(marks.last())).toBe(true);
  // In the list its line tells the whole range, takes the grid back to the first mark and hangs
  // the card there.
  const chip = openItem(page).getByRole('button', { name: 'Ver 2 fev a 16 abr no calendário' });
  await chip.click();
  await expect(results).toBeInViewport();
  await expect(card).toHaveAttribute('data-pinned', 'true');
  await expect.poll(() => below(results)).toBe(true);
});

test('choosing a date pins its card, tells whose it is and opens the criterion it serves', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Without motion a scroll ends at once, so where the grid stays is read right after a choice.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  const card = dateCard(page);
  const criteria = card.getByRole('list', { name: 'Critérios' }).getByRole('listitem');
  const date = (name: RegExp) => calendar.getByRole('button', { name });

  // A date found only by its name opens the criterion it may serve, said as a hint.
  await goTo(calendar, 'setembro de 2027');
  const week = date(/^13 a 17 de setembro de 2027: Semana Cultural Interescolar\./);
  await week.click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'XXVI');
  await expect(page).toHaveURL(/[?&]criterio=XXVI$/);
  // The list brings the whole criterion into view, not only its line, and says so.
  await expect(page.locator('#criterion-panel-XXVI')).toBeInViewport({ ratio: 1 });
  await expect(calendar.getByRole('status')).toHaveText(
    'Critério aberto: Semana Cultural Interescolar',
  );
  // The campus linked no date to this criterion: the week was found by its name, so it reads as
  // one that may serve it, for the reviewer to check, not as the criterion's own.
  await expect(week).toHaveAttribute('data-emphasis', 'maybe');
  await expect(week).toHaveAttribute('aria-current', 'true');
  // The card is pinned to the strip, which keeps the focus and says what it controls.
  await expect(card).toHaveRole('group');
  await expect(card).toHaveAccessibleName('Semana Cultural Interescolar');
  await expect(week).toBeFocused();
  await expect(week).toHaveAttribute('aria-expanded', 'true');
  await expect(week).toHaveAttribute('aria-controls', 'review-date-card');
  await expect(card.locator('p')).toHaveText([
    'Semana Cultural Interescolar',
    'seg. 13 a sex. 17 de setembro de 2027 · 5 dias',
    'Todas as ofertas',
    // The category it is painted with on the printed calendar, with a mark in that colour.
    'Eventos artísticos, científicos, culturais, esportivos e tecnológicos',
    'Campus',
  ]);
  // The mark is the colour of the printed legend itself, on the card as at the start of the strip.
  await expect(card.locator('.category-mark__swatch')).toHaveCSS(
    'background-color',
    'rgb(192, 242, 255)',
  );
  expect(
    await week
      .locator('.review-calendar__strip')
      .evaluate((strip) => getComputedStyle(strip, '::before').backgroundColor),
  ).toBe('rgb(192, 242, 255)');
  await expect(criteria).toHaveText(['Semana Cultural Interescolar encontrada pelo nome · aberto']);
  await expect(card.getByRole('button', { name: 'Semana Cultural Interescolar' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  // The internal date beside it serves the same criterion only for consultation.
  const rehearsal = date(/^10 de setembro de 2027: Ensaio da Semana Cultural\. Data interna\./);
  await expect(rehearsal).toHaveAttribute('data-internal', 'true');
  await rehearsal.click();
  await expect(card).toContainText('Campus · Data interna (art. 18)');
  await expect(criteria).toHaveText(['Semana Cultural Interescolar data interna · aberto']);
  // The card closes when asked; the date stays chosen until another one is, and choosing it
  // again brings its card back.
  await card.getByRole('button', { name: 'Fechar o cartão da data' }).click();
  await expect(card).toBeHidden();
  await expect(rehearsal).toBeFocused();
  await expect(rehearsal).toHaveAttribute('aria-current', 'true');
  await expect(rehearsal).not.toHaveAttribute('aria-expanded');
  await rehearsal.click();
  await expect(card).toHaveAccessibleName('Ensaio da Semana Cultural');

  // A date several criteria read opens the one it is registered for; the others are a click away.
  await goTo(calendar, 'abril de 2027');
  const council = date(/^17 de abril de 2027: Conselho de classe — 1ª etapa\./);
  await council.click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'saturdays');
  await expect(criteria).toHaveText([
    'Sábados letivos registro · aberto',
    'Conselhos e reuniões pedagógicas encontrada pelo nome',
  ]);
  await card.getByRole('button', { name: 'Conselhos e reuniões pedagógicas' }).click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'XIII');
  await expect(council).toHaveAttribute('data-emphasis', 'maybe');
  // The card stays, and marks the criterion now open.
  await expect(
    card.getByRole('button', { name: 'Conselhos e reuniões pedagógicas' }),
  ).toHaveAttribute('aria-current', 'true');
  await expect(card.getByRole('button', { name: 'Sábados letivos' })).not.toHaveAttribute(
    'aria-current',
  );

  // A date no criterion reads says so, of the one offer it reaches, and opens nothing.
  await date(/^22 de abril de 2027: Visita técnica\./).click();
  await expect(card.locator('p')).toHaveText([
    'Visita técnica',
    'qui. 22 de abril de 2027',
    'Técnico integrado',
    'Eventos artísticos, científicos, culturais, esportivos e tecnológicos',
    'Campus',
    'Nenhum critério lê esta data',
  ]);
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'XIII');

  // The filter gives way to the criterion of a chosen date, and the grid stays on that date: it
  // does not go back to the criterion that was open before the filter, months away.
  await openCriterion(page, 'XII');
  await page.locator('[data-review-filter="NAO_ATENDIDO"]').click();
  // Pressing elsewhere closes the card; the date stays chosen.
  await expect(card).toBeHidden();
  await expect(date(/^22 de abril de 2027: Visita técnica\./)).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.locator('#review-items .review-item:visible')).toHaveCount(0);
  const tiradentes = date(/^21 de abril de 2027: Tiradentes\. Base institucional\./);
  await tiradentes.click();
  await expect(page.locator('[data-review-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'II');
  await expect(page.locator('#criterion-title-II')).toBeInViewport();
  // The grid stays on the chosen date, though the criterion it opened starts months before.
  await expect(tiradentes).toBeInViewport();
  await expect(card).toHaveAccessibleName('Tiradentes');

  // A date written in the open criterion takes the grid to it, however far, chooses it and hangs
  // its card from it; the list stays where it is.
  await openCriterion(page, 'XII');
  await goTo(calendar, 'dezembro de 2027');
  const plan = date(/^19 de fevereiro de 2027: Prazo de entrega/);
  await expect(plan).not.toBeInViewport();
  await openItem(page).getByRole('button', { name: 'Ver 19 fev no calendário' }).click();
  await expect(plan).toBeInViewport();
  await expect(plan).toHaveAttribute('aria-current', 'true');
  await expect(plan).toHaveAttribute('aria-expanded', 'true');
  await expect(card).toHaveAccessibleName('Prazo de entrega do Plano de Ensino — 1º semestre');
  // No dialog: the card blocks nothing, an update of the application included.
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
});

test('resting the mouse on a date previews its card, which the pointer may reach', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  const card = dateCard(page);
  await goTo(calendar, 'abril de 2027');
  await page.mouse.move(0, 0);
  const council = calendar.getByRole('button', { name: /^17 de abril de 2027: Conselho/ });
  const tiradentes = calendar.getByRole('button', { name: /^21 de abril de 2027: Tiradentes/ });

  // The card waits for the pointer to rest, then previews the date, out of the accessibility
  // tree, whose strip already says it all.
  const before = Date.now();
  await rest(page, council);
  await expect(card).toBeVisible();
  expect(Date.now() - before).toBeGreaterThanOrEqual(380);
  await expect(card).toHaveAttribute('aria-hidden', 'true');
  await expect(card).not.toHaveAttribute('data-pinned');
  await expect(card.locator('p').first()).toHaveText('Conselho de classe — 1ª etapa');
  await expect(card.locator('li')).toHaveText([
    'Sábados letivos registro',
    'Conselhos e reuniões pedagógicas encontrada pelo nome',
  ]);
  // The pointer goes on to the card, which stays while it is there.
  await rest(page, card);
  await page.waitForTimeout(400);
  await expect(card).toBeVisible();
  // Once a preview shows, another strip shows its own at once.
  await rest(page, tiradentes);
  await expect(card.locator('p').first()).toHaveText('Tiradentes');
  // Esc closes it; moving away closes it too.
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await page.mouse.move(0, 0);
  await rest(page, tiradentes);
  await expect(card).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(card).toBeHidden();

  // The pieces of a date that crosses weeks are one date: the card goes from one to the other,
  // here up from its second week, since the card covers the weeks below the piece it hangs from.
  await goTo(calendar, 'julho de 2027');
  const vacation = calendar.locator('.review-calendar__date', { hasText: 'Férias escolares' });
  await rest(page, vacation.last());
  await expect(card).toBeVisible();
  const below = (await card.boundingBox())!;
  await rest(page, vacation.first());
  await expect.poll(async () => (await card.boundingBox())?.y).toBeLessThan(below.y);
  await expect(card).toBeVisible();
  await expect(card.locator('p').first()).toHaveText('Férias escolares');

  // A pinned card takes no preview of another date.
  await goTo(calendar, 'abril de 2027');
  await council.click();
  await expect(card).toHaveAttribute('data-pinned', 'true');
  await rest(page, tiradentes);
  await page.waitForTimeout(600);
  await expect(card).toHaveAccessibleName('Conselho de classe — 1ª etapa');
});

test('a pinned card follows its strip, and hides while the strip is out of the grid', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  const grid = calendar.getByRole('toolbar');
  const card = dateCard(page);
  await goTo(calendar, 'abril de 2027');
  const council = calendar.getByRole('button', { name: /^17 de abril de 2027: Conselho/ });
  await council.click();
  await expect(card).toBeVisible();
  const gap = async () => {
    const [strip, box] = await Promise.all([council.boundingBox(), card.boundingBox()]);
    return Math.round(box!.y - strip!.y);
  };
  const kept = await gap();
  await grid.evaluate((box) => box.scrollBy({ top: 40 }));
  await expect.poll(gap).toBe(kept);
  // Scrolled out, the card hides with its strip; back in, it shows again.
  await grid.evaluate((box) => box.scrollBy({ top: 2 * box.clientHeight }));
  await expect(card).toBeHidden();
  await grid.evaluate((box) => box.scrollBy({ top: -2 * box.clientHeight }));
  await expect(card).toBeVisible();
  await expect.poll(gap).toBe(kept);
});
test('a date that crosses weeks is drawn over its own days in each of them', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calendar = await openDated(page, await fixtureServer('review'));
  await goTo(calendar, 'julho de 2027');
  // School holidays from Monday the 12th to Friday the 23rd of July: two weeks, neither whole.
  const first = calendar.getByRole('button', {
    name: /^12 a 23 de julho de 2027: Férias escolares\./,
  });
  const drawn = (week: number) =>
    first.evaluate((button, offset) => {
      const weeks = [...document.querySelectorAll('.review-calendar__week')];
      const row = weeks[weeks.indexOf(button.closest('.review-calendar__week')!) + offset]!;
      const strip = [...row.querySelectorAll('.review-calendar__date')]
        .find((date) => date.textContent.includes('Férias escolares'))!
        .querySelector('.review-calendar__strip')!
        .getBoundingClientRect();
      // The days whose middle the strip covers, Sunday being 0.
      return [...row.querySelectorAll('.review-calendar__day')].flatMap((day, index) => {
        const { left, width } = day.getBoundingClientRect();
        const middle = left + width / 2;
        return strip.left <= middle && middle <= strip.right ? [index] : [];
      });
    }, week);
  expect(await drawn(0)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(await drawn(1)).toEqual([0, 1, 2, 3, 4, 5]);
});

test('the grid comes to the open criterion when the review shows after another part', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calendar = await openDated(page, await fixtureServer('review'));
  await openReviewTab(page, 'exportar');
  await expect(calendar).toBeHidden();
  // The address changes the criterion while the grid has no size, as the back button would.
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set('criterio', 'XII');
    history.pushState(null, '', url);
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await openReviewTab(page, 'revisao');
  await expect(criterionItem(page, 'XII')).toHaveAttribute('data-open', 'true');
  // Within the grid, wherever the page leaves the panel.
  const plan = calendar.getByRole('button', { name: /^19 de fevereiro de 2027: Prazo de entrega/ });
  const [grid, date] = await Promise.all([
    calendar.getByRole('toolbar').boundingBox(),
    plan.boundingBox(),
  ]);
  expect(date!.y).toBeGreaterThanOrEqual(grid!.y);
  expect(date!.y + date!.height).toBeLessThanOrEqual(grid!.y + grid!.height);
});

test('the keyboard reaches the calendar in one stop and goes from date to date by the arrows', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = await openDated(page, await fixtureServer('review'));
  await openCriterion(page, 'XII');
  const stops = calendar.locator('.review-calendar__weeks [tabindex="0"]');
  await expect(stops).toHaveCount(1);
  // The calendar comes after the filters of the list: the Tab key enters the grid from them.
  await page.locator('[data-review-filter]').last().focus();
  // The way to open every criterion comes first, then the one to hide the calendar and its dates.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Expandir todos' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calendar.getByRole('button', { name: 'Ocultar calendário' })).toBeFocused();
  await page.keyboard.press('Tab');
  // The stop is where the open criterion starts.
  await expect(stops).toBeFocused();
  await expect(stops).toHaveAccessibleName(/^19 de fevereiro de 2027: Prazo de entrega/);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator(':focus')).toHaveAccessibleName(
    /^8 a 9 de fevereiro de 2027: Carnaval/,
  );
  await expect(page.locator(':focus')).toBeInViewport();
  // The grid follows the keyboard to the first and the last date of the calendar.
  await page.keyboard.press('Home');
  await expect(page.locator(':focus')).toHaveAccessibleName(
    /^14 a 18 de dezembro de 2026: Matrícula de veteranos/,
  );
  await expect(page.locator(':focus')).toBeInViewport();
  await page.keyboard.press('End');
  await expect(page.locator(':focus')).toHaveAccessibleName(/^17 de dezembro de 2027: Término — /);
  await expect(page.locator(':focus')).toBeInViewport();
  // The page stays where it was: only the grid scrolls.
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(stops).toHaveCount(1);
  // Enter chooses the date, as a click does, and pins its card.
  await page.keyboard.press('Enter');
  const card = dateCard(page);
  await expect(card).toContainText('sex. 17 de dezembro de 2027');
  // The criterion it opens starts at the other end of the year: the focus is not left behind.
  await expect(openItem(page)).not.toHaveAttribute('data-criterion', 'XII');
  const last = page.locator(':focus');
  await expect(last).toHaveAccessibleName(/^17 de dezembro de 2027: Término — /);
  await expect(last).toBeInViewport();
  await expect(last).toHaveAttribute('aria-expanded', 'true');
  // The next stop is the card, then what follows the grid: never a hundred stops on the way to the
  // list. Shift+Tab comes back to the chosen date.
  const strip = calendar.locator('.review-calendar__date[aria-expanded="true"]');
  await page.keyboard.press('Tab');
  await expect(card.locator(':focus')).toHaveCount(1);
  const controls = await card.getByRole('button').count();
  for (let at = 1; at < controls; at++) await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Fechar o cartão da data' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calendar.getByRole('button', { name: 'Ir para dezembro de 2026' })).toBeFocused();
  await expect(card).toBeVisible();
  for (let at = 0; at <= controls; at++) await page.keyboard.press('Shift+Tab');
  await expect(strip).toBeFocused();
  // Esc from inside the card closes it and gives the focus back to the date.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(strip).toHaveCount(0);
  await expect(page.locator(':focus')).toHaveAccessibleName(/^17 de dezembro de 2027: Término — /);
  // Enter again brings it back; the arrows go on to another date and leave the card behind.
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(card).toBeHidden();
  await expect(page.locator(':focus')).not.toHaveAttribute('data-chosen');
});

test('hiding the calendar centres the list, and the choice outlives a reload', async ({
  page,
  fixtureServer,
}) => {
  const url = await fixtureServer('review');
  await page.setViewportSize({ width: 1600, height: 900 });
  const calendar = await openDated(page, url);
  const weeks = calendar.locator('.review-calendar__weeks');
  const list = page.locator('#review-items');
  const beside = (await list.boundingBox())!;
  await openCriterion(page, 'III');
  await page.evaluate(() => scrollBy({ top: 160, behavior: 'instant' }));
  const title = page.locator('#criterion-title-III');
  const line = (await title.boundingBox())!;
  const dates = criterionItem(page, 'III').locator('.review-line__dates');
  await expect(dates.getByRole('button').first()).toBeVisible();

  // A pinned card goes with the calendar it hangs from.
  await dates.getByRole('button').first().click();
  await expect(dateCard(page)).toBeVisible();
  const toggle = calendar.locator('.review-calendar__toggle');
  await expect(toggle).toHaveAccessibleName('Ocultar calendário');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(weeks).toBeHidden();
  await expect(dateCard(page)).toBeHidden();
  await expect(toggle).toHaveAccessibleName('Mostrar calendário');
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport({ ratio: 1 });
  // The open criterion keeps its place, and its dates stay to be read.
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'III');
  expect(Math.abs((await title.boundingBox())!.y - line.y)).toBeLessThanOrEqual(2);
  await expect(dates.first()).toBeVisible();
  await expect(dates.getByRole('button')).toHaveCount(0);
  // The list takes the middle of the window, wider than beside the calendar.
  const alone = (await list.boundingBox())!;
  expect(alone.width).toBeGreaterThan(beside.width);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(Math.abs(alone.x + alone.width / 2 - clientWidth / 2)).toBeLessThanOrEqual(2);

  // In the narrowest window with two columns, the button keeps clear of the list.
  await page.setViewportSize({ width: 1100, height: 800 });
  const [narrowest, corner] = [(await list.boundingBox())!, (await toggle.boundingBox())!];
  expect(narrowest.x + narrowest.width).toBeLessThanOrEqual(corner.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Narrow, the calendar opens on its own terms, and leaves the choice of the wide window alone.
  await page.setViewportSize({ width: 1000, height: 800 });
  await calendar.getByRole('button', { name: 'Mostrar' }).click();
  await expect(weeks).toBeVisible();
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(weeks).toBeHidden();

  // Another visit finds it as it was left; shown again, it comes to the open criterion.
  await openDated(page, url);
  await expect(weeks).toBeHidden();
  await openCriterion(page, 'III');
  await page.evaluate(() => scrollBy({ top: 160, behavior: 'instant' }));
  const kept = (await title.boundingBox())!;
  await toggle.click();
  await expect(weeks).toBeVisible();
  await expect(shownMonth(calendar)).toHaveText('Julho de 2027');
  expect(Math.abs((await title.boundingBox())!.y - kept.y)).toBeLessThanOrEqual(2);
});

test('every criterion opens at once, and the one worked on leads the calendar', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const url = await fixtureServer('review');
  const calendar = await openDated(page, url);
  await openCriterion(page, 'III');
  const items = page.locator('#review-items .review-item');
  const expanded = page.locator('#review-items .review-item[data-expanded]');
  const total = await items.count();
  const toggle = page.getByRole('button', { name: 'Expandir todos' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(expanded).toHaveCount(total);
  await expect(items.last().locator('[data-notes]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recolher todos' })).toBeFocused();
  // One is still the current one.
  await expect(openItem(page)).toHaveCount(1);
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'III');

  // A date of another criterion takes the calendar to it, not to the first of that criterion.
  const date = criterionItem(page, 'XII').locator('button.review-line__date:visible').last();
  await date.click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'XII');
  await expect(dateCard(page)).toBeVisible();
  await expect(calendar.locator('.review-calendar__date[aria-current="true"]')).toBeInViewport();
  await expect(calendar.locator('.review-calendar__follow')).toContainText('Plano de Ensino');
  await expect(expanded).toHaveCount(total);
  // So does the title of a criterion, and assessing one.
  await criterionItem(page, 'III').locator('.review-item__toggle').click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'III');
  await expect(shownMonth(calendar)).toHaveText('Julho de 2027');
  await criterionItem(page, 'XII').locator('[data-choice="ATENDIDO"]').click();
  await expect(openItem(page)).toHaveAttribute('data-criterion', 'XII');

  // A filter shows its criteria open, and another visit finds the list as it was left.
  await page.locator('[data-review-filter="ATENDIDO"]').click();
  await expect(page.locator('#review-items [data-notes]:visible')).toHaveCount(1);
  await page.locator('[data-review-filter="all"]').click();
  await expect(items.last().locator('[data-notes]')).toBeVisible();
  await openDated(page, url);
  await expect(expanded).toHaveCount(total);
  await expect(items.last().locator('[data-notes]')).toBeVisible();
  await page.getByRole('button', { name: 'Recolher todos' }).click();
  await expect(expanded).toHaveCount(1);
  await expect(page.locator('.review-criteria-section__toggle[aria-expanded="true"]')).toHaveCount(
    1,
  );
});

test.describe('by touch', () => {
  test.use({ hasTouch: true });
  test('on a narrow screen the calendar comes before the list and opens when asked', async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const calendar = await openDated(page, await fixtureServer('review'));
    const toggle = calendar.getByRole('button', { name: 'Mostrar' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(calendar.locator('.review-calendar__weeks')).toBeHidden();
    const [panel, list] = await Promise.all([
      calendar.boundingBox(),
      page.locator('#review-items').boundingBox(),
    ]);
    expect(panel!.y + panel!.height).toBeLessThanOrEqual(list!.y);
    await toggle.click();
    await expect(calendar.getByRole('button', { name: 'Recolher' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(calendar.locator('.review-calendar__weeks')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // Touching a date pins its card where it is, the page still: the list stays below.
    await goTo(calendar, 'julho de 2027');
    const vacation = calendar.getByRole('button', {
      name: /^12 a 23 de julho de 2027: Férias escolares\./,
    });
    const top = await page.evaluate(() => scrollY);
    await vacation.tap();
    const card = dateCard(page);
    await expect(card).toHaveAttribute('data-pinned', 'true');
    await expect(card).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(top);
    await expect(openItem(page)).not.toHaveAttribute('data-criterion', 'III');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // Its controls take a finger.
    const go = card.getByRole('button', { name: 'Férias escolares' });
    for (const control of [go, card.getByRole('button', { name: 'Fechar o cartão da data' })])
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // The criterion of the card takes the reviewer to it, below the calendar.
    await go.tap();
    await expect(openItem(page)).toHaveAttribute('data-criterion', 'III');
    await expect(page.locator('#criterion-title-III')).toBeInViewport();
    await expect(criterionItem(page, 'III').locator('.review-item__toggle')).toBeFocused();
    await expect(card).toBeHidden();
  });
});
