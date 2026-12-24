import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BlobReader, TextReader, TextWriter, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { chromium, firefox, type Browser, type Page } from 'playwright-core';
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
  const engine = process.env.LEAFRELINK_ENGINE === 'firefox' ? firefox : chromium;
  browser = await engine.launch({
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

async function downloadBytes(page: Page, button: string, filename: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), filename);
  const stream = await download.createReadStream();
  return Buffer.concat(await stream.toArray());
}

async function readDownload(page: Page, button: string, filename: string) {
  return (await downloadBytes(page, button, filename)).toString('utf8');
}

async function entriesOf(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob), { strictness: 'strict', useWebWorkers: false });
  try {
    const entries = new Map<string, string>();
    for (const entry of await reader.getEntries()) {
      if (!entry.directory) entries.set(entry.filename, await entry.getData(new TextWriter(), { checkSignature: true }));
    }
    return entries;
  } finally {
    await reader.close();
  }
}

async function fileInput(file: File) {
  return { name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) };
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
      assert.match(path, /^(?:index\.html|leafrelink\.png|assets\/[\w-]+\.(?:js|css))$/);
      await route.fulfill({ path: fileURLToPath(new URL(`../dist/${path}`, import.meta.url)) });
    });
    await openPage(page, assetsOrigin);
    await page.locator('.brand img').evaluate((image: HTMLImageElement) => image.decode());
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
    const epub = await downloadBytes(page, 'Marked EPUB copy', 'leafrelink-marked.epub');
    assert.equal(epub.readUInt32LE(0), 0x04034b50);
    assert.equal(epub.readUInt16LE(8), 0, 'mimetype is stored');
    assert.equal(epub.readUInt16LE(28), 0, 'mimetype has no local extra field');
    assert.equal(epub.subarray(30, 38).toString('ascii'), 'mimetype');
    const [, originalFile] = await loadSample();
    const originalEntries = await entriesOf(originalFile);
    const markedEntries = await entriesOf(new Blob([epub]));
    assert.deepEqual([...markedEntries.keys()], [...originalEntries.keys()]);
    const chapterPath = 'book/crossing.xhtml';
    const originalChapter = originalEntries.get(chapterPath);
    const markedChapter = markedEntries.get(chapterPath);
    assert(originalChapter && markedChapter);
    originalEntries.delete(chapterPath);
    markedEntries.delete(chapterPath);
    assert.deepEqual(markedEntries, originalEntries, 'other entries retain their contents');
    const parsed = await page.evaluate(([before, after]) => {
      const read = (xml: string) => new DOMParser().parseFromString(xml, 'application/xhtml+xml');
      const original = read(before);
      const marked = read(after);
      return {
        original: original.documentElement.textContent,
        copy: marked.documentElement.textContent,
        marks: Array.from(marked.querySelectorAll('.leafrelink-highlight'), span => span.textContent),
        inline: marked.querySelector('em > span')?.textContent,
      };
    }, [originalChapter, markedChapter]);
    assert.equal(parsed.copy, parsed.original);
    assert.deepEqual(parsed.marks, [
      'The tide ledger belongs beside the west window.', 'The lantern marks the beginning of the crossing.',
      'The current turns ', 'beneath the stone', ' bridge near the cafe\u0301.',
    ]);
    assert.equal(parsed.inline, 'beneath the stone');
    if (process.env.LEAFRELINK_MARKED_EPUB) await writeFile(process.env.LEAFRELINK_MARKED_EPUB, epub);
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
    await page.locator('[name=previous]').setInputFiles({ name: 'wrong.epub', mimeType: previous.type, buffer: Buffer.from('no archive') });
    await page.locator('[name=revised]').setInputFiles(await fileInput(revised));
    await page.locator('[name=highlights]').setInputFiles(await fileInput(highlights));
    await page.getByRole('button', { name: 'Compare editions' }).click();
    const alert = page.getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.innerText(), /^Previous EPUB:/);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    assert.match(await alert.innerText(), /^旧版 EPUB：/);
    await page.locator('[name=previous]').setInputFiles(await fileInput(previous));
    await page.locator('[name=highlights]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{') });
    await page.getByRole('button', { name: '对照两个版本' }).click();
    await alert.waitFor();
    assert.equal(await alert.innerText(), '高亮 JSON：高亮文件不是有效的 JSON。');
    await page.getByRole('combobox', { name: '语言' }).selectOption('en');
    assert.equal(await alert.innerText(), 'Highlights JSON: The highlights file is not valid JSON.');
    await page.locator('[name=highlights]').setInputFiles(await fileInput(highlights));
    await page.getByRole('button', { name: 'Compare editions' }).click();
    await page.getByRole('heading', { name: 'Review highlights' }).waitFor();
    assert.equal(await page.locator('#results li').count(), 4);
    assert.equal(await alert.isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally {
    await page.close();
  }
});

test('keeps review exports available when a scripted EPUB cannot be copied', async () => {
  const page = await browser.newPage();
  try {
    const [previous, revised, highlights] = await loadSample();
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, extendedTimestamp: false });
    for (const [name, text] of await entriesOf(revised)) {
      const contents = name === 'book/crossing.xhtml' ? text.replace('<body>', '<body><script>/* inert fixture */</script>') : text;
      await writer.add(name, new TextReader(contents), name === 'mimetype' ? { level: 0, dataDescriptor: false } : {});
    }
    const file = new File([await writer.close()], 'scripted.epub', { type: revised.type });
    await openPage(page);
    await page.locator('[name=previous]').setInputFiles(await fileInput(previous));
    await page.locator('[name=revised]').setInputFiles(await fileInput(file));
    await page.locator('[name=highlights]').setInputFiles(await fileInput(highlights));
    await page.getByRole('button', { name: 'Compare editions' }).click();
    await page.getByRole('button', { name: 'Marked EPUB copy' }).click();
    await page.getByText('This EPUB contains active content or remote resources.', { exact: false }).waitFor();
    const summary = JSON.parse(await readDownload(page, 'Counts-only JSON', 'leafrelink-summary.json'));
    assert.equal(summary.total, 4);
    assert.equal(summary.counts.located, 2);
  } finally {
    await page.close();
  }
});

test('switches language and theme without losing the current candidate or review decision', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  try {
    await openPage(page);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('html[data-theme=dark]').waitFor();
    assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme), 'dark');
    await page.getByRole('button', { name: 'Try the sample' }).click();
    await page.getByRole('button', { name: /The lantern marks/ }).click();
    await page.getByRole('combobox', { name: 'Candidate location' }).selectOption('1');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await page.getByRole('combobox', { name: '候选位置' }).inputValue(), '1');
    assert.match(await page.locator('#evidence').innerText(), /deckhand lifts the rope/);
    await page.getByRole('button', { name: '确认位置' }).focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#counts').innerText(), /1 条已确认/);
    assert.match(await page.locator('#evidence').innerText(), /deckhand lifts the rope/);
    const html = await readDownload(page, 'HTML 报告', 'leafrelink-review.html');
    assert.match(html, /<html lang="zh-CN">/);
    assert.match(html, /已选候选 2/);
    assert.match(html, /deckhand lifts the rope/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.locator('.results').evaluate(el => el.scrollHeight <= el.clientHeight), true);
    if (process.env.LEAFRELINK_MOBILE_SCREENSHOT) {
      await page.screenshot({ path: process.env.LEAFRELINK_MOBILE_SCREENSHOT, fullPage: true });
    }
    await page.getByRole('combobox', { name: '主题' }).selectOption('light');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.getByRole('combobox', { name: '语言' }).selectOption('en');
    assert.match(await page.locator('#counts').innerText(), /1 confirmed/);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await page.reload();
    await page.getByRole('heading', { name: '找回新版 EPUB 中的高亮' }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: '主题' }).inputValue(), 'light');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await page.getByRole('heading', { name: '审阅高亮' }).isVisible(), false);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('leafrelink-')).sort()),
      ['leafrelink-language', 'leafrelink-theme']);
  } finally {
    await page.close();
  }
});
