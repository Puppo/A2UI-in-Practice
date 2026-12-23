import { expect, test } from '@playwright/test';

test.describe('Cloud Ops Inspector — intent-based A2UI E2E', () => {
  test('shows the signed-in user without a role selector in IAM mode', async ({ page }) => {
    await page.route('**/health', route => route.fulfill({ json: { mode: 'demo', bffAuthMode: 'iam' } }));
    await page.route('**/api/me', route => route.fulfill({
      json: { email: 'user@example.com', role: 'operator' },
    }));
    await page.goto('/');
    await expect(page.getByText('user@example.com')).toBeVisible();
    await expect(page.getByLabel('Active RBAC role')).toHaveCount(0);
  });

  test('renders custom StatusCard grid and compares template vs free-form TTFC', async ({
    page,
  }) => {
    await page.goto('/');

    // Free-form mode
    await page.getByRole('button', { name: 'Check production service health' }).click();
    await expect(page.getByRole('region', { name: 'Service api-gateway' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Service payments-worker' })).toBeVisible();
    await expect(page.getByTestId('ttfc-badge').first()).toContainText('freeform');

    // Pre-structured template mode
    await page.getByLabel('Generation strategy').selectOption('template');
    await page.getByRole('button', { name: 'Check production service health' }).click();
    await expect(page.getByTestId('ttfc-badge').first()).toContainText('template');
    await expect(page.getByRole('region', { name: 'Service inventory-db' }).first()).toBeVisible();
  });

  test('renders filterable MetricTable for payment incident triage', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Inspect payment incident' }).click();

    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    await expect(table.getByRole('row')).toHaveCount(4); // 1 header + 3 routes

    await page.getByRole('searchbox', { name: 'Filter metrics table' }).fill('webhooks');
    await expect(table.getByRole('row')).toHaveCount(2); // 1 header + 1 matching route
  });

  test('rejects an action for an unknown service', async ({ request }) => {
    const response = await request.post('/api/action', {
      headers: { 'X-Ops-Role': 'operator' },
      data: {
        action: {
          name: 'mitigate_service',
          context: { service: 'unknown', replicas: 8, reason: 'Extra capacity' },
        },
      },
    });
    expect(response.status()).toBe(404);
  });

  test('validates ActionForm locally and patches StatusCard in place on valid submit', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Mitigate payments-worker incident' }).click();

    const submitBtn = page.getByRole('button', { name: 'Apply Scaling Mitigation' });
    await expect(submitBtn).toBeVisible();

    // Invalid input caught client-side without server round-trip
    await page.getByLabel('Mitigation reason').fill('short');
    await submitBtn.click();
    await expect(page.getByRole('alert')).toContainText('at least 8 characters');

    // Valid input syncs sendDataModel and patches StatusCard in place
    await page.getByLabel(/Target replicas/).fill('8');
    await page.getByLabel('Mitigation reason').fill('Scale payments-worker during E2E test');
    await submitBtn.click();

    await expect(page.getByRole('status')).toContainText('Scaled payments-worker');
    await expect(page.getByRole('region', { name: 'Service payments-worker' })).toContainText(
      'HEALTHY',
    );
  });

  test('enforces RBAC by pruning ActionForm for viewer role', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Active RBAC role').selectOption('viewer');
    await page.getByRole('button', { name: 'Mitigate payments-worker incident' }).click();

    await expect(page.getByRole('region', { name: 'Service payments-worker' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply Scaling Mitigation' })).toHaveCount(0);
    await expect(page.getByText(/Read-only access/)).toBeVisible();
  });

  test('recovers on malformed payload retry and falls back gracefully on persistent failure', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Recoverable malformed payload -> self-correction retry renders valid StatusCard
    const input = page.getByLabel('Operational prompt');
    await input.fill('Simulate recoverable malformed payload');
    await page.getByRole('button', { name: 'Inspect', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Self-correction retry #1');
    await expect(page.getByRole('region', { name: 'Service api-gateway' })).toBeVisible();

    // 2. Persistent malformed payload -> graceful fallback alert without crashing UI
    await input.fill('Simulate persistent malformed payload');
    await page.getByRole('button', { name: 'Inspect', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Graceful fallback view' })).toBeVisible();
    await expect(page.getByTestId('ttfc-badge').first()).toContainText('unavailable');
    await expect(page.getByText('Attempted to compose UI.', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Graceful fallback active')).toBeVisible();
  });
});
