import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole('region', { name: 'Aviso de cookies' }), (banner) =>
    banner.getByRole('button', { name: 'Rejeitar opcionais' }).click(),
  );
});

async function login(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('E-mail corporativo').fill('profissional@movivo.test');
  await page.getByLabel('Senha').fill('senha-segura');
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/dashboard\/fila$/);
  await expect(page.getByRole('heading', { name: 'Fila do Profissional' })).toBeVisible();
}

test('protege a rota e cria sessão somente em cookies httpOnly', async ({
  context,
  page,
  request,
}) => {
  const denied = await request.get('/api/dashboard/control/exceptions');
  expect(denied.status()).toBe(401);
  expect(denied.headers()['cache-control']).toContain('no-store');

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/entrar$/);
  await login(page);

  const sessionCookies = (await context.cookies()).filter((cookie) =>
    cookie.name.startsWith('movivo_bff_'),
  );
  expect(sessionCookies).toHaveLength(2);
  for (const cookie of sessionCookies) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
  }
  expect(await page.evaluate(() => document.cookie)).not.toContain('movivo_bff_');
});

test('lista os sinais de segurança nos Alertas do conselho', async ({ page }) => {
  await login(page);
  await page.goto('/dashboard/alertas');
  await expect(page.getByRole('heading', { name: 'Alertas' })).toBeVisible();
  const list = page.getByRole('list').filter({ hasText: 'Maria Teste' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Sinal de segurança');
});

test('aceita ADMIN e mostra o overview executivo', async ({ context, page }) => {
  await page.goto('/entrar');
  await page.getByLabel('E-mail corporativo').fill('admin@movivo.test');
  await page.getByLabel('Senha').fill('senha-segura');
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  expect(
    (await context.cookies()).filter((cookie) => cookie.name.startsWith('movivo_bff_')),
  ).toHaveLength(2);
});

for (const [name, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['celular', { width: 390, height: 780 }],
] as const) {
  test(`ADMIN lê a Qualidade da IA sem rolagem lateral (${name})`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/entrar');
    await page.getByLabel('E-mail corporativo').fill('admin@movivo.test');
    await page.getByLabel('Senha').fill('senha-segura');
    await page.getByRole('button', { name: 'Acessar' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto('/dashboard/sistema/qualidade');
    await expect(page.getByRole('heading', { name: 'Qualidade da IA' })).toBeVisible();
    await expect(page.getByText('Falha ao montar a resposta')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`qualidade-${name}.png`), fullPage: true });
  });
}

test('login → rota padrão do papel → pilar Alunos → ficha do aluno', async ({ page }) => {
  await login(page);

  await page.getByRole('link', { name: 'Base de Alunos', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/alunos$/);
  await expect(page.getByRole('heading', { name: 'Base de Alunos' })).toBeVisible();

  const table = page.getByRole('region', { name: 'Tabela da base de alunos' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('link', { name: 'Pessoa Teste' })).toBeVisible();

  await table.getByRole('link', { name: 'Pessoa Teste' }).click();
  await expect(page).toHaveURL(/\/dashboard\/alunos\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Pessoa Teste' })).toBeVisible();
  await expect(page.getByText('Sem mensagem recebida há 14 dias')).toBeVisible();
  for (const label of [
    'Anamnese enviada',
    'Plano de treino v1 publicado',
    'Assinatura mensal criada',
    '12 mensagens trocadas no dia',
    'Caso da fila resolvido',
  ]) {
    await expect(page.getByText(label)).toBeVisible();
  }
});

test('envia CSP com nonce e bloqueia enquadramento do dashboard', async ({ page }) => {
  const response = await page.goto('/entrar');
  const csp = response?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self' 'nonce-");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(response?.headers()['x-frame-options']).toBe('DENY');
});

test.describe('aba Conversas — o "WhatsApp dentro da plataforma"', () => {
  for (const [name, viewport] of [
    ['desktop', { width: 1280, height: 720 }],
    ['celular', { width: 390, height: 700 }],
    ['janela baixa', { width: 1100, height: 420 }],
  ] as const) {
    test(`sem rolagem da página: só a lista e as mensagens rolam (${name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await login(page);
      await page.goto('/dashboard/conversas');
      const conversations = page.getByRole('list', { name: 'Conversas' });
      await expect(conversations).toBeVisible();
      expect(await conversations.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(
        viewport.height,
      );

      await page.getByRole('button', { name: /Ana Souza/ }).click();
      const log = page.getByRole('log', { name: 'Mensagens' });
      await expect(log.getByText('Mensagem de teste 1', { exact: true })).toBeAttached();

      const page_ = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        bodyScrollHeight: document.body.scrollHeight,
      }));
      expect(page_.scrollHeight).toBeLessThanOrEqual(page_.innerHeight);
      expect(page_.bodyScrollHeight).toBeLessThanOrEqual(page_.innerHeight);

      const inner = await log.evaluate((el) => ({
        scrollable: el.scrollHeight > el.clientHeight,
        atBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 4,
      }));
      expect(inner.scrollable).toBe(true);
      expect(inner.atBottom).toBe(true);

      await log.hover();
      await page.mouse.wheel(0, -2000);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  }

  test('mostra negrito, itálico e lista como o WhatsApp', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard/conversas');
    await page.getByRole('button', { name: /Ana Souza/ }).click();
    const log = page.getByRole('log', { name: 'Mensagens' });
    await expect(log.locator('strong', { hasText: 'Treino de hoje' })).toBeVisible();
    await expect(log.locator('em', { hasText: 'com calma' })).toBeVisible();
    await expect(log.getByRole('listitem')).toHaveCount(2);
    await expect(log).not.toContainText('*Treino');
  });
});
