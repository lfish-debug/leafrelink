import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { preview, type PreviewServer } from 'vite';
import { loadSample } from '../src/sample.ts';

let server: PreviewServer;
let browser: Browser;
let origin: string;

before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({
    executablePath: process.env.LEAFRELINK_BROWSER || undefined,
    headless: true,
  });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise<void>(resolve => server.httpServer.close(() => resolve()));
});

async function openPage(page: Page, url = origin) {
  await page.goto(url);
  await page.getByRole('heading', { name: 'Find your highlights in a revised EPUB' }).waitFor();
}

async function readDownload(page: Page, button: string, filename: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), filename);
  const stream = await download.createReadStream();
  return Buffer.concat(await stream.toArray()).toString('utf8');
}

test('reviews repeated passages and downloads complete reports from the offline sample', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  try {
    const assetsOrigin = 'https://leafrelink.test';
    const unexpectedOrigins: string[] = [];
    // Supply the exact build files without a network connection or a local HTTP interceptor.
    await page.context().route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== assetsOrigin) {
        unexpectedOrigins.push(url.origin);
        await route.abort();
        return;
      }
      const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      assert.match(path, /^(?:index\.html|assets\/[\w-]+\.(?:js|css))$/);
      await route.fulfill({ path: fileURLToPath(new URL(`../dist/${path}`, import.meta.url)) });
    });
    await openPage(page, assetsOrigin);
    await page.getByRole('button', { name: 'Try the sample' }).click();
    await page.getByRole('heading', { name: 'Review highlights' }).waitFor();
    assert.equal(await page.locator('#results li').count(), 4);
    assert.equal(await page.locator('#counts').textContent(), '2 reliable matches · 1 needs review · 1 missing');
    await page.getByRole('button', { name: /The lantern marks/ }).click();
    const candidates = page.getByRole('combobox', { name: 'Candidate location' });
    assert.equal(await candidates.locator('option').count(), 2);
    await candidates.selectOption('1');
    assert.match(await page.locator('#evidence').innerText(), /deckhand lifts the rope/);
    await page.getByRole('button', { name: 'Confirm location' }).click();
    assert.match(await page.locator('#counts').innerText(), /1 confirmed/);
    assert.equal(await candidates.isVisible(), false);
    assert.match(await page.locator('#evidence').innerText(), /deckhand lifts the rope/);
    if (process.env.LEAFRELINK_SCREENSHOT) {
      await page.screenshot({ path: process.env.LEAFRELINK_SCREENSHOT, fullPage: true });
    }
    const filter = page.getByRole('combobox', { name: 'Show' });
    await filter.selectOption('confirmed');
    assert.equal(await page.locator('#results li').count(), 1);
    const review = JSON.parse(await readDownload(page, 'Review JSON', 'leafrelink-review.json'));
    assert.equal(review.format, 'leafrelink-review');
    assert.equal(review.entries.length, 4);
    assert.equal(review.entries[1].targets[review.entries[1].selectedTarget].chapter, 'The Crossing');
    assert.equal(review.entries[1].status, 'confirmed');
    assert.match(review.entries[1].highlight.note, /after the bell/);
    const summary = JSON.parse(await readDownload(page, 'Counts-only JSON', 'leafrelink-summary.json'));
    assert.deepEqual(summary, { format: 'leafrelink-summary', version: 1, total: 4, counts: review.counts });
    const html = await readDownload(page, 'HTML report', 'leafrelink-review.html');
    const htmlEntries = await page.evaluate(content => {
      const report = new DOMParser().parseFromString(content, 'text/html');
      return Array.from(report.querySelectorAll('section'), entry => entry.textContent);
    }, html);
    assert.equal(htmlEntries.length, 4);
    assert.match(htmlEntries[1], /Candidate 2 selected/);
    assert.match(htmlEntries[1], /The Crossing/);
    assert.match(htmlEntries[2], /Missing/);
    await filter.selectOption('all');
    await page.getByRole('button', { name: 'Reset decision' }).click();
    assert.match(await page.locator('#counts').innerText(), /1 needs review/);
    const afterReset = JSON.parse(await readDownload(page, 'Review JSON', 'leafrelink-review.json'));
    assert.equal(afterReset.entries[1].selectedTarget, null);
    assert.deepEqual(unexpectedOrigins, []);
  } finally {
    await page.close();
  }
});

test('reports the affected input for invalid books and can retry through the form', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await openPage(page);
    const [previous, revised, highlights] = await loadSample();
    const buffer = async (file: File) => ({ name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
    await page.locator('[name=previous]').setInputFiles({ name: 'wrong.epub', mimeType: previous.type, buffer: Buffer.from('no archive') });
    await page.locator('[name=revised]').setInputFiles(await buffer(revised));
    await page.locator('[name=highlights]').setInputFiles(await buffer(highlights));
    await page.getByRole('button', { name: 'Compare editions' }).click();
    const alert = page.getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.innerText(), /^Previous EPUB:/);
    await page.locator('[name=previous]').setInputFiles(await buffer(previous));
    await page.getByRole('button', { name: 'Compare editions' }).click();
    await page.getByRole('heading', { name: 'Review highlights' }).waitFor();
    assert.equal(await page.locator('#results li').count(), 4);
    assert.equal(await alert.isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally {
    await page.close();
  }
});
