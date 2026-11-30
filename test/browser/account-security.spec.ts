import { test, expect } from './test.ts';

for (const width of [1440, 390])
  test(`ADMIN unlock is keyboard accessible and unobstructed at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/contas');
    const button = page.locator('[data-unlock-password="user-campus"]');
    await expect(button).toHaveAccessibleName(/Desbloquear login por senha de Responsável/);
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    await expect(button).toBeFocused();
    expect(
      await button.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    ).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Login por senha desbloqueado', { exact: false })).toContainText(
      'Login por senha desbloqueado',
    );
    expect(await page.evaluate(() => window.portalRouterTest.mutations.at(-1)?.args)).toEqual({
      id: 'user-campus',
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

for (const width of [1440, 390])
  test(`expired ADMIN confirms password in place to generate a recovery link at ${width}px`, async ({
    page,
    fixtureServer,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const origin = new URL(await fixtureServer('portal')).origin;
    await page.goto(origin + '/contas');
    await page.evaluate(() => {
      window.portalRouterTest.requireRecentAuth = true;
    });

    await page.locator('[data-password-recovery="user-campus"]').click();
    const confirmDialog = page.getByRole('alertdialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Gerar link de recuperação' }).click();

    const reauthDialog = page.getByRole('dialog', { name: 'Confirme sua senha para continuar' });
    await expect(reauthDialog).toBeVisible();
    const passwordInput = reauthDialog.locator('#reauth-password');
    await expect(passwordInput).toBeFocused();
    expect(
      await passwordInput.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    await passwordInput.fill('wrong-password-123');
    await page.keyboard.press('Enter');
    await expect(reauthDialog.getByText('Senha incorreta.')).toBeVisible();
    await expect(passwordInput).toBeFocused();

    // Tab cycles inside the reauth dialog and returns to the password input.
    await page.keyboard.press('Tab');
    await expect(reauthDialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(reauthDialog.getByRole('button', { name: 'Confirmar e continuar' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(passwordInput).toBeFocused();

    await passwordInput.fill('admin-synthetic-password');
    await page.keyboard.press('Enter');

    await expect(reauthDialog).toBeHidden();
    await expect(confirmDialog).toBeHidden();
    await expect(page.locator('#recovery-result')).toBeVisible();
    await expect(page.locator('#recovery-detail')).toContainText(
      'responsavel.com.email.institucional.extenso@example.invalid',
    );
    expect(
      await page.evaluate(() =>
        window.portalRouterTest.mutations.filter(
          ({ name }) => name === 'access/passwordRecovery:passwordRecovery',
        ),
      ),
    ).toHaveLength(2);
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  });

test('cancelling stacked password confirmation keeps focus inside ConfirmationDialog and unlocks scroll on close', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/contas');
  await page.evaluate(() => {
    window.portalRouterTest.requireRecentAuth = true;
  });

  await page.locator('[data-password-recovery="user-campus"]').click();
  const confirmDialog = page.getByRole('alertdialog');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Gerar link de recuperação' }).click();

  const reauthDialog = page.getByRole('dialog', { name: 'Confirme sua senha para continuar' });
  await expect(reauthDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reauthDialog).toBeHidden();

  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog.getByText('Confirmação de senha cancelada.')).toBeVisible();
  await expect(confirmDialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(confirmDialog).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
});

test('cancelling password confirmation preserves role draft and skips the change', async ({
  page,
  fixtureServer,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const origin = new URL(await fixtureServer('portal')).origin;
  await page.goto(origin + '/contas');
  await page.evaluate(() => {
    window.portalRouterTest.requireRecentAuth = true;
  });

  const roleSelect = page.getByLabel('Perfil de Responsável');
  await roleSelect.selectOption('PARECERISTA');
  await roleSelect.locator('xpath=ancestor::form').getByRole('button', { name: 'Salvar' }).click();

  const reauthDialog = page.getByRole('dialog', { name: 'Confirme sua senha para continuar' });
  await expect(reauthDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reauthDialog).toBeHidden();

  await expect(roleSelect).toHaveValue('PARECERISTA');
  await expect(page.getByText('Confirmação de senha cancelada.')).toBeVisible();
  expect(
    await page.evaluate(
      () => window.portalRouterTest.members.find((member) => member.id === 'user-campus')?.role,
    ),
  ).toBe('CAMPUS');
});
