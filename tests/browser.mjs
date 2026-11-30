import assert from 'node:assert/strict';
import {
  mkdtempSync,
  symlinkSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import next from 'next';
import { chromium } from 'playwright';
import axe from 'axe-core';
import { configureFakeAccount, googleMock, pdf } from './google.mock.mjs';

const project = process.cwd(),
  temp = mkdtempSync(path.join(tmpdir(), 'applyflow-browser-'));
const origin = 'http://localhost:3000';
const google = googleMock();
let browser, app, server;
const originalFetch = globalThis.fetch;
async function checkAccessibility(page) {
  await page.addScriptTag({ content: axe.source });
  const issues = await page.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    });
    return results.violations.map((item) => ({
      rule: item.id,
      elements: item.nodes.map((node) => node.target),
    }));
  });
  assert.deepEqual(issues, []);
}
try {
  if (!existsSync(path.join(project, '.next/BUILD_ID')))
    throw new Error('Run npm run build first.');
  for (const dir of ['.next', 'node_modules'])
    symlinkSync(path.join(project, dir), path.join(temp, dir), 'dir');
  for (const file of ['package.json', 'next.config.mjs'])
    copyFileSync(path.join(project, file), path.join(temp, file));
  process.chdir(temp);
  mkdirSync('private-resume');
  writeFileSync('private-resume/Sanskar_Resume.pdf', pdf);
  configureFakeAccount();
  globalThis.fetch = google.fetch;
  app = next({ dev: false, dir: temp, hostname: 'localhost', port: 3000 });
  await app.prepare();
  const handler = app.getRequestHandler();
  server = http.createServer((req, res) => handler(req, res));
  server.listen(3000, 'localhost');
  await once(server, 'listening');
  const chrome =
    process.env.CHROME_PATH ||
    (process.platform === 'darwin' &&
    existsSync('/Applications/Google Chrome.app')
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : undefined);
  browser = await chromium.launch({
    executablePath: chrome || undefined,
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === 'https://accounts.google.com')
      return route.fulfill({
        status: 302,
        headers: {
          location:
            origin +
            '/api/auth/callback?code=mock&state=' +
            url.searchParams.get('state'),
        },
      });
    return route.abort();
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor();
  assert.equal(
    await page.getByRole('button', { name: 'Compose', exact: true }).count(),
    0,
  );
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.getByRole('button', { name: 'Gmail disconnected' }).waitFor();
  assert.equal(
    await page.getByLabel('Recipient email').getAttribute('required'),
    '',
  );
  await page.getByLabel('Recipient email').fill('recruiter@example.test');
  const interests = page.getByLabel('Job profile / roles of interest');
  assert.equal(await interests.inputValue(), 'General opportunities');
  assert.match(
    await page.locator('.letter').innerText(),
    /Python backend or full-stack/,
  );
  await interests.fill('AI Engineer and Python Backend Engineer');
  await page.locator('.letter').filter({ hasText: 'PostgreSQL' }).waitFor();
  assert.match(await page.locator('.letter').innerText(), /SigmaLearn AI/);
  await interests.fill('Data Analyst');
  await page.getByLabel('Company', { exact: true }).fill('Example Co');
  await page.getByLabel('Recipient name').fill('Taylor');
  await page.locator('.letter').filter({ hasText: 'Dear Taylor,' }).waitFor();
  assert.match(await page.locator('.letter').innerText(), /2,500/);
  await checkAccessibility(page);
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page
    .getByLabel('Subject template')
    .fill('Hello {{role}}{{companyPhrase}}');
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.getByText('Cold Outreach template saved.').waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  assert.equal(
    await page.getByLabel('Subject template').inputValue(),
    'Hello {{role}}{{companyPhrase}}',
  );
  await page.getByRole('button', { name: /Application Follow-up/ }).click();
  assert.match(
    await page.getByLabel('Subject template').inputValue(),
    /Following up/,
  );
  await page.getByRole('button', { name: /Cold Outreach/ }).click();
  await page.getByRole('button', { name: 'Restore default text' }).click();
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.getByText('Cold Outreach template saved.').waitFor();
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.getByRole('button', { name: /Application Follow-up/ }).click();
  await page.getByLabel('Recipient email').fill('recruiter@example.test');
  await page.getByLabel('Job profile / role').fill('Backend Intern');
  await page.getByLabel('Application date').fill('2026-05-01');
  await page.getByText('I have already applied for this role.').check();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('button', { name: 'Connect Gmail', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Disconnect Gmail', exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.getByRole('button', { name: 'Edit draft' }).click();
  await page.getByLabel('Subject template').fill('My {{role}} application');
  await page.getByRole('button', { name: 'Close editor' }).click();
  await page.getByRole('button', { name: 'Review email', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /My Backend Intern application/);
  assert.match(await dialog.innerText(), /May 1, 2026/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(google.calls.filter((c) => c.url.endsWith('/send')).length, 0);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await page.getByRole('button', { name: 'Review email', exact: true }).click();
  await dialog.waitFor();
  await checkAccessibility(page);
  await dialog.getByRole('button', { name: 'Confirm and send' }).click();
  await page
    .getByText('Gmail confirmed your send to recruiter@example.test.')
    .waitFor();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.getByText(/Gmail ID mock-message-001/).waitFor();
  assert.equal(google.calls.filter((c) => c.url.endsWith('/send')).length, 1);
  assert.deepEqual(errors, []);
  console.log(
    'Desktop and mobile browser flow passed. One mocked send, no live Google requests.',
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await app?.close();
  globalThis.fetch = originalFetch;
  process.chdir(project);
  rmSync(temp, { force: true, recursive: true });
}
