import { test, expect } from './test.ts';
import { completeForSubmission, selectEditorSection } from './editor-navigation.ts';
import type {} from '../fixtures/editor-client.ts';

for (const width of [1440, 390]) {
  test(`the editor title is renamed from its own panel at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await fixtureServer('editor'));
    const rename = page.getByRole('button', { name: 'Renomear calendário' });
    await rename.click();
    const panel = page.getByRole('dialog', { name: 'Nome do calendário' });
    await expect(panel).toContainText('O ano letivo e o campus fazem parte do nome e não mudam.');
    await panel.getByLabel('Complemento do nome').fill('Proposta A');
    await expect(panel.locator('.editor-name-preview')).toHaveText(
      'O nome fica: Calendário 2027 - Campus Campus de teste — Proposta A',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await panel.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(panel).toBeHidden();
    await expect(page.locator('#record-title')).toHaveText('2027 — Campus de teste — Proposta A');
    await expect(rename).toBeFocused();
    expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
  });

  test(`the editor header shows the identity and saves it from the side panel at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await fixtureServer('editor'));
    const identity = page.locator('#calendar-identity');
    await expect(identity).toHaveText(/Curso sintético/);
    const edit = page.getByRole('button', { name: 'Editar identificação do calendário' });
    await edit.click();
    const panel = page.getByRole('dialog', { name: 'Identificação' });
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel('Cursos')).toHaveValue('Curso sintético');
    await panel.getByLabel('Cursos').fill('Técnico em Informática, Técnico em Administração');
    await panel.getByLabel('Turmas (opcional)').fill('1º ano A');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await panel.getByRole('button', { name: 'Salvar identificação' }).click();
    await expect(panel).toBeHidden();
    await expect(identity).toHaveText(
      /Técnico em Informática, Técnico em Administração · 1º ano A/,
    );
    await expect(edit).toBeFocused();
    expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
  });

  test(`the SEI process is informed and corrected from the header at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await fixtureServer('editor'));
    const inform = page.getByRole('button', { name: 'Informar processo SEI' });
    await inform.click();
    const panel = page.getByRole('dialog', { name: 'Processo SEI' });
    await expect(panel).toContainText('Não é exigido para enviar o calendário à PROENS.');
    const field = panel.getByLabel('Processo SEI nº (opcional)');
    await field.fill('23411.000001');
    await panel.getByRole('button', { name: 'Salvar processo' }).click();
    await expect(field).toHaveJSProperty('validity.patternMismatch', true);
    expect(await page.evaluate(() => window.editorTest.calls.lastSei)).toBeNull();
    await field.fill('23411.000001/2027-11');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await panel.getByRole('button', { name: 'Salvar processo' }).click();
    await expect(panel).toBeHidden();
    await expect(page.locator('#calendar-sei')).toHaveText('Processo SEI nº 23411.000001/2027-11');
    const edit = page.getByRole('button', { name: 'Editar processo SEI' });
    await expect(edit).toBeFocused();
    // Outside the submitted content: the calendar itself is not saved.
    expect(await page.evaluate(() => window.editorTest.calls.saves)).toBe(0);
    // Optional until the publication: emptied, the header offers to inform it again.
    await edit.click();
    await panel.getByLabel('Processo SEI nº (opcional)').fill('');
    await panel.getByRole('button', { name: 'Salvar processo' }).click();
    await expect(panel).toBeHidden();
    await expect(inform).toBeVisible();
    expect(await page.evaluate(() => window.editorTest.calls.lastSei)).toBe('');
  });
}

test('missing courses block the submission and are filled from the review issues', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.evaluate(() => {
    window.editorTest.record.courses = '';
    return window.publishReviewerCalendar();
  });
  await completeForSubmission(page);
  await expect(page.locator('#calendar-identity')).toContainText('Cursos não informados');
  const submit = page.locator('[data-lifecycle-action="submit"]');
  await expect(submit).toBeDisabled();
  // Unavailable reads as neutral gray: a lighter green still looked like an action.
  await expect(submit).toHaveCSS('background-color', 'rgb(233, 236, 239)');
  await expect(submit).toHaveCSS('opacity', '1');
  await expect(page.locator('#lifecycle-submit-unavailable')).toHaveText(
    'Informe os cursos do calendário na identificação.',
  );

  await selectEditorSection(page, 'issues');
  const issue = page.locator('#issue-list [data-issue="identity"]');
  await expect(issue).toContainText('Informe os cursos do calendário na identificação.');
  await issue.getByRole('button', { name: 'Informar cursos' }).click();
  const panel = page.getByRole('dialog', { name: 'Identificação' });
  await panel.getByLabel('Cursos').fill('Curso em preenchimento');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.locator('#calendar-identity').getByRole('button', { name: 'Informar cursos' }).click();
  await expect(panel.getByLabel('Cursos')).toHaveValue('Curso em preenchimento');
  await panel.getByRole('button', { name: 'Descartar alterações' }).click();
  await expect(panel.getByLabel('Cursos')).toHaveValue('');
  await panel.getByLabel('Cursos').fill('Técnico em Informática');
  await panel.getByRole('button', { name: 'Salvar identificação' }).click();
  await expect(panel).toBeHidden();
  await expect(issue).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await expect(submit).toHaveCSS('background-color', 'rgb(12, 80, 58)');
});

test('a missing label blocks the submission and is filled from the review issues', async ({
  page,
  fixtureServer,
}) => {
  const missingLabel =
    'Informe o complemento do nome para distinguir este calendário dos demais do campus.';
  await page.goto(await fixtureServer('editor'));
  await page.evaluate(() => {
    delete window.editorTest.record.label;
    return window.publishReviewerCalendar();
  });
  await completeForSubmission(page);
  const submit = page.locator('[data-lifecycle-action="submit"]');
  await expect(submit).toBeDisabled();
  await expect(page.locator('#lifecycle-submit-unavailable')).toHaveText(missingLabel);

  await selectEditorSection(page, 'issues');
  const issue = page.locator('#issue-list [data-issue="name"]');
  await expect(issue).toContainText(missingLabel);
  await issue.getByRole('button', { name: 'Informar complemento' }).click();
  const panel = page.getByRole('dialog', { name: 'Nome do calendário' });
  const label = panel.getByLabel('Complemento do nome');
  await expect(label).toHaveValue('');
  // An empty label is not sent: the field asks for it.
  await panel.getByRole('button', { name: 'Salvar nome' }).click();
  await expect(panel).toBeVisible();
  expect(await label.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  await label.fill('Cursos bimestrais');
  await panel.getByRole('button', { name: 'Salvar nome' }).click();
  await expect(panel).toBeHidden();
  await expect(issue).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await expect(submit).toHaveCSS('background-color', 'rgb(12, 80, 58)');
});

test('missing courses join the other pendencies in one total, the same in the header and the steps', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.evaluate(() => {
    window.editorTest.record.courses = '';
    return window.publishReviewerCalendar();
  });
  const note = page.locator('[data-view="issues"] .editor-step-note');
  await expect(note).toHaveText(/^\d+ pendências no total$/);
  const total = Number((await note.textContent())!.split(' ')[0]);
  expect(total).toBeGreaterThan(1);
  await expect(page.locator('#lifecycle-submit-unavailable')).toHaveText(
    `Corrija as ${total} pendências antes de enviar. Informe os cursos do calendário na identificação.`,
  );
  // A missing label counts too, and is named before the courses.
  await page.evaluate(() => {
    delete window.editorTest.record.label;
    return window.publishReviewerCalendar();
  });
  await expect(note).toHaveText(`${total + 1} pendências no total`);
  await expect(page.locator('#lifecycle-submit-unavailable')).toHaveText(
    `Corrija as ${total + 1} pendências antes de enviar. Informe o complemento do nome para distinguir este calendário dos demais do campus. Informe os cursos do calendário na identificação.`,
  );
});

test('a reviewer reads the identity without the edit action', async ({ page, fixtureServer }) => {
  await page.goto(await fixtureServer('editor-reviewer'));
  await expect(page.locator('#calendar-identity')).toHaveText(/Curso sintético/);
  await expect(page.locator('#calendar-identity button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Renomear calendário' })).toHaveCount(0);
});

test('the administration still renames a calendar already sent', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await expect(page.locator('#record-title')).toBeVisible();
  await page.evaluate(async () => {
    const { record } = window.editorTest;
    record.status = 'enviado';
    record.version++;
    await window.publishReviewerCalendar();
  });
  // The content is locked, but the name is not part of what was sent.
  await expect(page.locator('#calendar-identity button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Renomear calendário' })).toBeVisible();
});

test('an unsaved name left in the closed panel counts as unapplied work', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  const rename = page.getByRole('button', { name: 'Renomear calendário' });
  await rename.click();
  const panel = page.getByRole('dialog', { name: 'Nome do calendário' });
  await panel.getByLabel('Complemento do nome').fill('Proposta em preenchimento');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await expect(page.locator('.editor-save-indicator')).toHaveText('Alterações ainda não incluídas');
  await rename.click();
  await expect(panel.getByLabel('Complemento do nome')).toHaveValue('Proposta em preenchimento');
  await panel.getByRole('button', { name: 'Descartar alterações' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#unapplied-status')).toBeHidden();
});

test('an unsaved identity left in the closed panel counts as unapplied work', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  const edit = page.getByRole('button', { name: 'Editar identificação do calendário' });
  await edit.click();
  const panel = page.getByRole('dialog', { name: 'Identificação' });
  await panel.getByLabel('Turmas (opcional)').fill('1º ano A');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator('#unapplied-status')).toBeVisible();
  await expect(page.locator('.editor-save-indicator')).toHaveText('Alterações ainda não incluídas');
  await edit.click();
  await expect(panel.getByLabel('Turmas (opcional)')).toHaveValue('1º ano A');
  await panel.getByRole('button', { name: 'Descartar alterações' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#unapplied-status')).toBeHidden();
});

test('reopening the calendar after a remote change discards the unsaved identity', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  const edit = page.getByRole('button', { name: 'Editar identificação do calendário' });
  await edit.click();
  const panel = page.getByRole('dialog', { name: 'Identificação' });
  await panel.getByLabel('Turmas (opcional)').fill('Turma descartada');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.editorTest.record.version++;
    return window.publishReviewerCalendar();
  });
  await page.getByRole('button', { name: 'Reabrir calendário atualizado' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reabrir calendário' }).click();
  await expect(page.locator('#unapplied-status')).toBeHidden();
  await expect(page.locator('#lifecycle-submit-unavailable')).not.toContainText('outra sessão');
  await edit.click();
  await expect(panel.getByLabel('Turmas (opcional)')).toHaveValue('');
});

test('every identity field is a textbox named by its own label', async ({
  page,
  fixtureServer,
}) => {
  await page.goto(await fixtureServer('editor'));
  await page.getByRole('button', { name: 'Editar identificação do calendário' }).click();
  const panel = page.getByRole('dialog', { name: 'Identificação' });
  for (const [name, id] of [
    ['Cursos', 'calendar-courses'],
    ['Turmas (opcional)', 'calendar-classes'],
    ['Turnos (opcional)', 'calendar-shifts'],
  ] as const) {
    await expect(panel.getByRole('textbox', { name })).toHaveAttribute('id', id);
    // The label's `for` reaches the control itself, not only an aria-labelledby on it.
    expect(
      await panel.locator(`#${id}`).evaluate((el) => (el as HTMLInputElement).labels?.length),
    ).toBe(1);
  }
});
