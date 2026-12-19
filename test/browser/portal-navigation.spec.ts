import { test, expect } from './test.ts';
import { sectionLink } from './portal-sections.ts';

for (const width of [1440, 390]) {
  test(`collection opening preserves a control selected before the deferred heading focus at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(await fixtureServer('portal'));
    await expect(page.locator('#calendar-list')).toBeVisible();
    await page.clock.install();
    await page.clock.pauseAt(new Date());

    const open = page.getByRole('button', { name: 'Novo calendário' });
    const heading = page.getByRole('heading', { name: 'Criar calendário', exact: true });
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(heading).toBeVisible();
    await page.clock.runFor(32);
    await expect(heading).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#calendar-campus')).toBeFocused();

    await page.getByRole('button', { name: 'Voltar à lista' }).click();
    await open.focus();
    await page.keyboard.press('Enter');
    const offer = page.getByLabel('Técnico subsequente');
    await offer.check();
    await page.clock.runFor(32);
    await expect(offer).toBeFocused();
    await page.keyboard.press('Space');
    await expect(offer).not.toBeChecked();
  });
}

test('calendar creation asks for year and offers and previews the draft name', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/calendarios?role=CAMPUS');
  await expect(page.locator('.calendar-list')).toHaveAttribute('data-view', 'gallery');
  await expect(page.locator('#calendar-list')).toContainText('Criado por: Pessoa autora');
  await expect(page.locator('#calendar-list')).toContainText(
    'Última alteração por: Pessoa editora',
  );
  const card = page.locator('#calendar-list > li[data-calendar-campus]').first();
  await expect(card.locator('.calendar-list-offering')).toContainText('Técnico integrado');
  await expect(card.locator('.calendar-list-courses')).not.toBeEmpty();
  const coursePosition = await card.locator('.calendar-list-courses').boundingBox();
  const authorshipPosition = await card.locator('.calendar-list-authorship').boundingBox();
  expect(coursePosition).not.toBeNull();
  expect(authorshipPosition).not.toBeNull();
  expect(authorshipPosition!.y).toBeGreaterThan(coursePosition!.y + coursePosition!.height);

  // Profiles that oversee every campus scan the same calendars as aligned table rows.
  await page.goto(origin + '/calendarios');
  await expect(page.locator('.calendar-list')).toHaveAttribute('data-view', 'table');
  await expect(page.locator('.calendar-list-heading')).toBeVisible();
  const row = page.locator('#calendar-list > li[data-calendar-campus]').first();
  await expect(row.locator('.calendar-list-authorship')).toContainText('por Pessoa editora');
  const statusPosition = await row.locator('.calendar-list-status').boundingBox();
  const namePosition = await row.locator('.calendar-list-name').boundingBox();
  expect(statusPosition!.x).toBeGreaterThan(namePosition!.x + namePosition!.width);
  await expect(row.getByRole('button', { name: 'Excluir calendário' })).toBeVisible();
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  const name = page.getByLabel('Nome do calendário', { exact: true });
  await expect(name).toHaveJSProperty('tagName', 'OUTPUT');
  await expect(name).toHaveText('Calendário 2027 - Campus Campus de teste');
  // Only the year with a norm has calendars, so the year is stated, not chosen.
  await expect(page.locator('#calendar-year')).toHaveText('Ano letivo 2027');
  await page.getByLabel('Complemento do nome').fill('Cursos integrados');
  const summary = page.locator('#calendar-offer-summary');
  await expect(summary).toHaveText('Nenhuma oferta marcada · começa como rascunho');
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect(page.locator('#create-calendar .form-feedback')).toContainText(
    'Marque ao menos uma oferta.',
  );
  await page.getByLabel('Graduação', { exact: true }).check();
  await page.getByLabel('Técnico integrado').check();
  await expect(page.locator('#calendar-offer-integrado-organization [role="radio"]')).toHaveCount(
    2,
  );
  await page.locator('#calendar-offer-integrado-organization [data-choice="semestral"]').click();
  await expect(summary).toHaveText(
    'Técnico integrado (semestral) + Graduação (anual) · começa como rascunho',
  );
  await page.getByLabel('Graduação', { exact: true }).uncheck();
  await expect(page.locator('#calendar-offer-graduacao-organization')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Criar rascunho' })).toBeVisible();
  await (await sectionLink(page, 'accounts')).click();
});

test('creation requires the label, which completes the previewed name', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/calendarios/novo');
  const label = page.getByLabel('Complemento do nome');
  const name = page.getByLabel('Nome do calendário', { exact: true });
  const create = page.getByRole('button', { name: 'Criar rascunho' });
  const created = () =>
    page.evaluate(
      () =>
        window.portalRouterTest.mutations.find(({ name }) => name === 'calendars:createCalendar')
          ?.args,
    );
  await page.getByLabel('Técnico integrado').check();
  await create.click();
  await expect(label).toHaveJSProperty('validity.valueMissing', true);
  // Blank is not a label: the name keeps only year and campus, and nothing is created.
  await label.fill('   ');
  await expect(name).toHaveText('Calendário 2027 - Campus Campus de teste');
  await create.click();
  await expect(page.locator('#create-calendar .form-feedback')).toContainText(
    'Informe o complemento do nome para distinguir este calendário dos demais do campus.',
  );
  expect(await created()).toBeUndefined();

  await label.fill('Cursos bimestrais');
  await expect(name).toHaveText('Calendário 2027 - Campus Campus de teste — Cursos bimestrais');
  await create.click();
  await expect.poll(created).toMatchObject({ body: { label: 'Cursos bimestrais' } });
});

test('creation takes the SEI process when the campus already has it', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/calendarios/novo');
  const created = () =>
    page.evaluate(
      () =>
        window.portalRouterTest.mutations.find(({ name }) => name === 'calendars:createCalendar')
          ?.args,
    );
  await page.getByLabel('Complemento do nome').fill('Cursos integrados');
  await page.getByLabel('Técnico integrado').check();
  const sei = page.getByLabel('Processo SEI nº (opcional)');
  await sei.fill('23411.000001');
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect(sei).toHaveJSProperty('validity.patternMismatch', true);
  expect(await created()).toBeUndefined();
  await sei.fill('23411.000001/2027-11');
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect
    .poll(created)
    .toMatchObject({ body: { label: 'Cursos integrados', seiProcess: '23411.000001/2027-11' } });
});

test('whoever chooses among several campuses starts with none chosen', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/calendarios?two-campuses');
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  const campus = page.getByRole('combobox', { name: 'Campus' });
  const name = page.getByLabel('Nome do calendário', { exact: true });
  await expect(campus).toHaveValue('');
  await expect(name).toHaveText('Escolha o campus');
  await page.getByLabel('Técnico integrado').check();
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect(campus).toHaveJSProperty('validity.valueMissing', true);
  await expect(page).toHaveURL(/\/calendarios\/novo/);
  await campus.selectOption({ label: 'Outro campus' });
  await expect(name).toHaveText('Calendário 2027 - Campus Outro campus');
  await page.getByLabel('Complemento do nome').fill('Cursos integrados');
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.portalRouterTest.mutations.find(({ name }) => name === 'calendars:createCalendar')
            ?.args,
      ),
    )
    .toMatchObject({ body: { campusId: 'campus-b' } });
});

test('a campus account opens the calendars of another campus only to read them, and creates in its own', async ({
  page,
  fixtureServer,
}) => {
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/calendarios?role=CAMPUS&two-campuses');
  const filter = page.getByRole('combobox', { name: 'Campus', exact: true });
  await expect(filter.locator('option')).toHaveText([
    'Campus de teste (seu campus)',
    'Outro campus',
  ]);
  const own = page.locator('[data-calendar-campus="campus-a"]');
  await expect(own.getByRole('link', { name: 'Editar' })).toBeVisible();
  await expect(own.locator('[data-delete-calendar]')).toBeVisible();
  await expect(own).toContainText('Pessoa editora');

  await filter.selectOption({ label: 'Outro campus' });
  await expect(page).toHaveURL(/campus=campus-b/);
  const foreign = page.locator('[data-calendar-campus="campus-b"]');
  await expect(foreign.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(foreign.getByRole('link', { name: 'Abrir' })).toHaveAttribute(
    'href',
    '/calendarios/calendar-b/editar',
  );
  await expect(foreign.locator('[data-delete-calendar], [data-new-version]')).toHaveCount(0);
  await expect(foreign.locator('.calendar-list-authorship')).toHaveText(/^Última alteração em /);

  // Looking at another campus does not move where a new calendar goes.
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  await page.getByLabel('Complemento do nome').fill('Cursos integrados');
  await page.getByLabel('Técnico integrado').check();
  await page.getByRole('button', { name: 'Criar rascunho' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.portalRouterTest.mutations.find(({ name }) => name === 'calendars:createCalendar')
            ?.args,
      ),
    )
    .toMatchObject({ body: { campusId: 'campus-a' } });
});

test('portal shares each subject across roles while preserving drafts, scoped controls, history and mobile menus', async ({
  page,
  fixtureServer,
}) => {
  const fixtureUrl = await fixtureServer('portal');
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const origin = new URL(fixtureUrl).origin;
  await page.goto(origin + '/calendarios');
  await expect(page.locator('#calendar-list'))
    .toBeVisible()
    .catch((error: unknown) => {
      throw new Error(JSON.stringify(errors), { cause: error });
    });
  await expect(page.locator('[data-page="institution-events"]')).toHaveCount(1);
  await expect(page.locator('[data-page="manage-events"]')).toHaveCount(0);
  await expect(page.locator('#portal-sections')).not.toContainText(/Todos os campi/);
  await expect(page.locator('#create-calendar')).toBeHidden();
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  await expect(page.locator('#create-calendar')).toBeVisible();
  expect(
    await page
      .locator('#calendar-offers')
      .evaluate(
        (node) =>
          node.getBoundingClientRect().top >
          document.querySelector('#calendar-year')!.getBoundingClientRect().bottom - 1,
      ),
    'offers have their own group below the year',
  ).toBeTruthy();
  for (const selector of ['#calendar-campus']) {
    const label = await page.locator(selector).evaluate((node) => {
      const label = node.closest('label')!;
      const style = getComputedStyle(label);
      return {
        weight: style.fontWeight,
        align: style.alignItems,
        textAlign: style.textAlign,
        gap: style.gap,
        left: label.getBoundingClientRect().left,
        controlLeft: node.getBoundingClientRect().left,
      };
    });
    expect({
      weight: label.weight,
      align: label.align,
      textAlign: label.textAlign,
      gap: label.gap,
    }).toEqual({ weight: '600', align: 'stretch', textAlign: 'left', gap: '8px' });
    expect(Math.abs(label.left - label.controlLeft) < 1).toBeTruthy();
  }
  await page.locator('#calendar-offer-integrado').check();
  const offerLayout = await page
    .locator('[data-create-offer]')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));
  expect(offerLayout.length).toBe(4);
  expect(
    Math.abs(offerLayout[0].top - offerLayout[1].top) < 1 &&
      offerLayout[2].top > offerLayout[0].bottom - 1,
    'offers form two columns on desktop',
  ).toBe(true);
  expect(
    offerLayout[1].height < offerLayout[0].height,
    'an unmarked offer keeps its own height beside a marked one',
  ).toBe(true);
  expect(
    await page
      .locator('#create-calendar')
      .evaluate((node) => new FormData(node as HTMLFormElement).getAll('calendar-offer')),
    'each marked offer remains a named successful control',
  ).toEqual(['integrado']);
  await (await sectionLink(page, 'accounts')).click();
  await expect(page.locator('#user-list')).toBeVisible();
  await expect(page.locator('#campus-list')).toBeHidden();
  await expect(page.locator('#user-form')).toBeHidden();
  const ownRoleForm = '#user-list > li:first-child form';
  await expect(page.locator(`${ownRoleForm} button`)).toBeDisabled();
  expect(
    await page
      .locator(`${ownRoleForm} button`)
      .evaluate((node) => node.classList.contains('ui-button--secondary')),
  ).toBeTruthy();
  await expect(page.locator('.account-list-heading')).toHaveCount(1);
  await page.selectOption(`${ownRoleForm} select`, 'CAMPUS');
  await expect(
    page.locator(`${ownRoleForm} select[aria-label="Campus de Pessoa de teste"]`),
  ).toBeVisible();
  await expect(page.locator(`${ownRoleForm} button`)).toBeEnabled();
  expect(
    await page
      .locator(`${ownRoleForm} button`)
      .evaluate((node) => node.classList.contains('ui-button--primary')),
  ).toBeTruthy();
  for (const width of [1720, 1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await page.locator('#user-list > li').evaluateAll((rows) =>
      rows.map((row) => {
        const bounds = row.getBoundingClientRect();
        const controls = [row.querySelector('select')!, ...row.querySelectorAll('button')];
        const controlBounds = controls.map((control) => control.getBoundingClientRect());
        return {
          name: row.querySelector('strong')!.textContent,
          width: bounds.width,
          columns: ['.member-role-editor', '.account-recovery', '.account-removal'].map(
            (selector) => {
              const cell = row.querySelector(selector)!;
              return cell.childElementCount ? cell.getBoundingClientRect().left : null;
            },
          ),
          repeatedLabelVisible:
            getComputedStyle(row.querySelector('.member-role-label')!).display !== 'none',
          oneLine: controlBounds.every(
            (rect) => Math.abs(rect.bottom - controlBounds[0].bottom) < 2,
          ),
          identityAlongside:
            row.querySelector('strong')!.getBoundingClientRect().bottom >
            Math.min(...controlBounds.map((rect) => rect.top)),
          buttons: Array.from(row.querySelectorAll('button')).map((button) => ({
            text: button.textContent,
            height: button.getBoundingClientRect().height,
          })),
          fits: Array.from(row.querySelectorAll('button, select')).every((control) => {
            const rect = control.getBoundingClientRect();
            return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
          }),
        };
      }),
    );
    const headings = await page
      .locator('.account-list-heading > span')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
    for (const row of layout) {
      expect(row.fits, `${row.name}: controls fit the account row at ${width}px`).toBeTruthy();
      if (row.width >= 960) {
        expect(
          row.oneLine,
          `${row.name}: profile and actions share one line when there is room`,
        ).toBeTruthy();
        expect(
          row.identityAlongside,
          `${row.name}: identity stays alongside the controls`,
        ).toBeTruthy();
        expect(row.repeatedLabelVisible, 'desktop uses the shared profile heading').toBe(false);
        row.columns.forEach((left, index) => {
          if (left !== null)
            expect(
              Math.abs(left - headings[index + 1]) < 1,
              `${row.name}: column ${index + 1} aligns with its heading at ${width}px`,
            ).toBeTruthy();
        });
      } else {
        expect(row.repeatedLabelVisible, 'stacked fields keep their visible labels').toBeTruthy();
      }
      for (const button of row.buttons) {
        expect(
          button.height >= 44 && button.height <= 64,
          `${row.name}: ${button.text} keeps its natural touch-target height at ${width}px (got ${button.height}px)`,
        ).toBeTruthy();
      }
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `accounts fit at ${width}px`,
    ).toBeTruthy();
  }
  await page.locator(`${ownRoleForm} select`).first().selectOption('ADMIN');
  await expect(page.locator(`${ownRoleForm} select`)).toHaveCount(1);
  await expect(page.locator(`${ownRoleForm} button`)).toBeDisabled();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Nova conta' }).click();
  await expect(page.locator('#user-role option')).toHaveText([
    'Campus · Apenas sua unidade',
    'Admin · Acesso completo',
    'Parecerista · Revisões e pareceres',
  ]);
  await expect(page.locator('#create-user-button')).toHaveText('Criar conta Campus');
  expect(
    await page
      .locator('#user-name')
      .evaluate((node) => getComputedStyle(node.closest('label')!).fontWeight),
  ).toBe('600');
  await page.locator('#user-name').fill('Nome ainda não enviado');
  await (await sectionLink(page, 'campuses')).click();
  await expect(page.locator('#campus-list')).toBeVisible();
  await expect(page.locator('#user-list')).toBeHidden();
  expect(new URL(page.url()).pathname).toBe('/campi');
  await page.goBack();
  await expect(page.locator('#user-form')).toBeVisible();
  await expect(page.locator('input#user-name')).toHaveValue('Nome ainda não enviado');
  await (await sectionLink(page, 'calendars')).click();
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  await expect(page.locator('#calendar-offer-integrado')).toBeChecked();
  await (await sectionLink(page, 'institution-events')).click();
  await page.locator('[data-edit="synthetic-event"]').click();
  expect(
    await page
      .locator('#catalogue-name')
      .evaluate((node) => getComputedStyle(node.closest('label')!).fontWeight),
  ).toBe('600');
  await page.locator('#catalogue-name').fill('Evento em edição');
  await (await sectionLink(page, 'rules')).click();
  await expect(page.locator('#catalogue-form')).toBeHidden();
  await (await sectionLink(page, 'institution-events')).click();
  await page.locator('[data-edit="synthetic-event"]').click();
  await expect(page.locator('input#catalogue-name')).toHaveValue('Evento em edição');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#portal-sections')).toBeHidden();
  await page.locator('.sections-toggle').click();
  await expect(page.locator('#portal-sections')).toBeVisible();
  await (await sectionLink(page, 'campuses')).click();
  await expect(page.locator('#portal-sections')).toBeHidden();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();

  await (await sectionLink(page, 'calendars')).click();
  await page.getByRole('button', { name: 'Novo calendário' }).click();
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `calendar form fits at ${width}px`,
    ).toBeTruthy();
  }
  const mobileLayout = await page
    .locator('[data-create-offer]')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
  expect(
    mobileLayout.length === 4 && mobileLayout.every((left) => Math.abs(left - mobileLayout[0]) < 1),
    'offers stack in one column on mobile',
  ).toBeTruthy();

  await page.goto(origin + '/contas?role=CAMPUS');
  await expect(page.locator('#calendar-list')).toBeVisible();
  await expect(page.locator('.admin-navigation')).toHaveCount(0);
  await expect(page.locator('#user-form')).toHaveCount(0);
  await expect(page.locator('#campus-filter')).toHaveCount(0);
  await expect(page.locator('#catalogue-form')).toHaveCount(0);
  await page.locator('.sections-toggle').click();
  await page.goto(origin + '/eventos-institucionais?role=CAMPUS');
  await expect(page.locator('#catalogue-list')).toBeVisible();
  await expect(page.locator('[data-edit="synthetic-event"]')).toHaveCount(0);
  await page.goto(origin + '/contas?role=PARECERISTA');
  await expect(page.locator('#review-panel')).toBeVisible();
  await expect(page.locator('[data-page="accounts"]')).toHaveCount(0);
  await expect(page.locator('[data-page="campuses"]')).toHaveCount(1);
  await expect(page.locator('[data-page="calendars"]')).toHaveCount(0);
  await expect(page.locator('#create-calendar')).toHaveCount(0);
  await expect(page.locator('#user-form')).toHaveCount(0);
  expect(await page.locator('[data-open-review]').first().count()).toBeTruthy();
  await page.goto(origin + '/calendarios?role=PARECERISTA');
  await expect(page.locator('#review-panel')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`the name of the page opens the sections of the portal from the bar at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/eventos-institucionais');
    await expect(page.locator('#catalogue-list')).toBeVisible();
    const toggle = page.getByRole('navigation', { name: 'Seções do portal' }).getByRole('button');
    const sections = page.locator('#portal-sections');
    // The longest name still leaves its line of the bar at its height, with the account in reach;
    // narrow, what the page offers to do takes a line of its own under it.
    await expect(toggle).toHaveText('Feriados e eventos institucionais');
    await expect(page.locator('#account')).toBeInViewport({ ratio: 1 });
    const bar = page.getByRole('banner');
    const barBox = (await bar.boundingBox())!;
    const accountBox = (await page.locator('#account').boundingBox())!;
    expect(accountBox.y + accountBox.height - barBox.y).toBeLessThanOrEqual(57);
    if (width === 1440) expect(barBox.height).toBeLessThanOrEqual(57);
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // It stays at the top of a window with room for it, and what scrolls stops below it.
    const inset = () =>
      page.evaluate(() =>
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--scroll-inset-top'),
        ),
      );
    if (width === 1440) {
      await expect(bar).toHaveCSS('position', 'sticky');
      await expect.poll(inset).toBeGreaterThanOrEqual(56);
    } else {
      await expect(bar).toHaveCSS('position', 'relative');
      await expect.poll(inset).toBe(0);
    }
    await expect(sections).toBeHidden();

    // The way past the navigation comes before it, and lands on the title of the page.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toBeFocused();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(sections).toBeInViewport({ ratio: 1 });
    const links = sections.getByRole('link');
    await expect(links).toHaveText([
      'Calendários',
      'Feriados e eventos institucionais',
      'Regras do calendário',
      'Revisões e pareceres',
      'Campi',
      'Contas e acessos',
      'Usuários online',
      'Registros',
    ]);
    await expect(sections.locator('[aria-current="page"]')).toHaveText(
      'Feriados e eventos institucionais',
    );
    const heights = await links.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Esc closes it and gives the focus back; so does leaving it, without taking the focus.
    await page.keyboard.press('Tab');
    await expect(links.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sections).toBeHidden();
    await expect(toggle).toBeFocused();
    await toggle.click();
    await page.mouse.click(width - 20, 700);
    await expect(sections).toBeHidden();
    await toggle.click();
    await page.locator('#account').focus();
    await expect(sections).toBeHidden();

    // The page it is on closes it too, and stays.
    await toggle.click();
    await sections.locator('[aria-current="page"]').click();
    await expect(sections).toBeHidden();
    await expect(page).toHaveURL(origin + '/eventos-institucionais');

    // Left open, it is closed for who comes back through the browser's history.
    await page.goto(origin + '/regras');
    await expect(page.locator('.rules-page')).toBeVisible();
    await toggle.click();
    await page.goBack();
    await expect(page.locator('#catalogue-list')).toBeVisible();
    await page.goForward();
    await expect(page.locator('.rules-page')).toBeVisible();
    await expect(sections).toBeHidden();
  });
}
