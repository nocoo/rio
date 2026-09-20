import { test, expect } from '@playwright/test';
import type { VoiceSettings } from '../../shared/voice';

const gateways = [
  { id: 'mongo', name: 'Mongo', machine: 'MacBook Pro', profile: 'default', url: 'https://rio-tun-mongo.hexly.ai', verifiedAt: null, status: 'connected' },
  { id: 'cherry', name: 'Cherry', machine: 'MacBook Pro', profile: 'cherry', url: 'https://rio-tun-cherry.hexly.ai', verifiedAt: null, status: 'connected' },
];

test('saves Azure settings, clears the key, and restores the saved configuration', async ({ page }) => {
  let settings: VoiceSettings | null = null;
  const unexpected: string[] = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/gateways') return route.fulfill({ json: { gateways } });
    if (path === '/api/conversations') return route.fulfill({ json: { conversations: [] } });
    if (path === '/api/voice/settings') {
      if (request.method() === 'PUT') {
        const input = request.postDataJSON();
        expect(input.apiKey).toBe('fixture-azure-key');
        settings = { endpoint: input.endpoint, deployment: input.deployment, voice: input.voice, hasKey: true, updatedAt: new Date().toISOString() };
      }
      return route.fulfill({ json: { settings } });
    }
    unexpected.push(path);
    return route.fulfill({ status: 404, json: { error: { message: 'Unexpected request' } } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Voice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A voice of your own.' })).toBeVisible();
  await page.getByLabel('Azure endpoint', { exact: true }).fill('https://rio-test.openai.azure.com');
  await page.getByLabel('Deployment name', { exact: true }).fill('my-live-deployment');
  await page.getByLabel('API key', { exact: true }).fill('fixture-azure-key');
  await page.getByRole('button', { name: 'Voice', exact: true }).last().click();
  await page.getByRole('menuitem').filter({ hasText: /^cedar$/ }).click();
  await page.getByRole('button', { name: 'Save voice settings', exact: true }).click();
  await expect(page.getByText('Saved. Your next conversation will use these settings.')).toBeVisible();
  await expect(page.getByLabel('API key Saved securely')).toHaveValue('');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Voice', exact: true }).click();
  await expect(page.getByLabel('Deployment name')).toHaveValue('my-live-deployment');
  await expect(page.getByLabel('API key Saved securely')).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(unexpected).toEqual([]);
});

test('responsive settings, profile routing, and streamed conversation', async ({ page }) => {
  let selected = '';
  let submitted = 0;
  let status = 'running';
  let conversation: Record<string, unknown> | null = null;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown) => route.fulfill({ status: 200, json: value });
    if (path === '/api/gateways') return json({ gateways });
    if (path === '/api/conversations' && request.method() === 'GET') return json({ conversations: conversation ? [conversation] : [] });
    if (path === '/api/conversations') {
      selected = request.postDataJSON().gatewayId;
      conversation = { id: 'conversation', gatewayId: selected, title: 'Hello Cherry', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), activeRunId: 'run' };
      return json({ conversation });
    }
    if (path === '/api/conversations/conversation/runs') { submitted++; return json({ run: { id: 'run', conversationId: 'conversation', status: 'running', replayed: false } }); }
    if (path === '/api/conversations/conversation') return json({ conversation, messages: [
      { id: 'user', role: 'user', content: 'Hello Cherry' }, ...(status === 'completed' ? [{ id: 'assistant', role: 'assistant', content: 'Hello from Cherry.' }] : []),
    ] });
    if (path === '/api/runs/run/events') {
      status = 'completed';
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"event":"message.delta","run_id":"run","delta":"Hello from Cherry."}\n\ndata: {"event":"run.completed","run_id":"run"}\n\n' });
    }
    if (path === '/api/runs/run') return json({ run: { id: 'run', conversationId: 'conversation', status, output: 'Hello from Cherry.' } });
    return route.fulfill({ status: 404, json: { error: { message: `Unmocked request: ${path}` } } });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A little clarity. A natural conversation.' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your gateways.', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add gateway', exact: true }).click();
  await expect(page.getByLabel('Access client ID', { exact: true })).toHaveAttribute('required', '');
  await expect(page.getByLabel('Hermes API key', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByLabel('Hermes API key', { exact: true }).fill('temporary-test-secret');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await page.getByRole('button', { name: 'Select gateway', exact: true }).first().click();
  await page.getByRole('menuitem').filter({ hasText: 'Cherry' }).click();
  await page.getByRole('textbox', { name: 'Message Hermes', exact: true }).fill('Hello Cherry');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByText('Hello from Cherry.', { exact: true })).toBeVisible();
  await expect(page.getByText('Hello from Cherry.', { exact: true })).toHaveCount(1);
  expect(selected).toBe('cherry');
  expect(submitted).toBe(1);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
