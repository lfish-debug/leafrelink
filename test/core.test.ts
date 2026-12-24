import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseHighlights, readHighlights } from '../src/annotations.ts';
import { matchHighlights } from '../src/matching.ts';
import { createReport, createSummary, reportHtml } from '../src/report.ts';
import type { Decision } from '../src/review.ts';
import { loadSample } from '../src/sample.ts';

test('the downloadable examples match the built-in sample', async () => {
  for (const file of await loadSample()) {
    const saved = await readFile(new URL(`../examples/${file.name}`, import.meta.url));
    assert.deepEqual(saved, Buffer.from(await file.arrayBuffer()), file.name);
  }
});

const quote = 'The water rose beyond the iron gates.';
const chapter = (paragraphs: string[]) => [{ title: 'River', path: 'river.xhtml', paragraphs }];
const locate = (old: string[], revised: string[], text = quote) =>
  matchHighlights(chapter(old), chapter(revised), [{ id: 1, text }])[0];

test('reads the single-book KOReader envelope and preserves malformed entries for review', () => {
  assert.deepEqual(parseHighlights(JSON.stringify({
    title: 'A book', file: '/private/book.epub',
    entries: [{ text: quote, note: 'A note', chapter: 'River' }, null],
  })), { title: 'A book', entries: [{ id: 1, text: quote, note: 'A note', chapter: 'River' }, { id: 2, text: '' }] });
});

test('accepts the LeafRelink versioned input and rejects unknown versions and multi-book input', () => {
  assert.deepEqual(parseHighlights('\uFEFF{"format":"leafrelink-highlights","version":1,"entries":[]}').entries, []);
  assert.throws(() => parseHighlights('{"format":"leafrelink-highlights","version":2,"entries":[]}'), /version/);
  assert.throws(() => parseHighlights('{"documents":[]}'), /multi-book/);
  assert.throws(() => parseHighlights('{broken'), /valid JSON/);
});

test('rejects a large highlight file before decoding it', async () => {
  await assert.rejects(readHighlights(new Blob([new Uint8Array(4 * 1024 * 1024 + 1)])), /4 MiB/);
});

test('locates unique same-context text, including normalized Unicode and space', () => {
  const match = locate(['La cafe\u0301téria fait face au port.'], ['La cafétéria\u00a0fait face au port.'],
    'La cafétéria fait face au port.');
  assert.equal(match.status, 'located');
  assert.equal(match.targets[0].offset, 0);
  assert.equal(locate([`At daybreak, ${quote}`], [`At daybreak, ${quote} We left.`]).status, 'located');
});

test('separates changed context, short fragments, repetitions, and missing source text', () => {
  assert.equal(locate([`Before the flood, ${quote}`], [`That evening, ${quote}`]).reason, 'context');
  assert.equal(locate([quote], [quote, quote]).reason, 'multiple');
  assert.equal(locate([quote, quote], [quote]).reason, 'multiple');
  assert.equal(locate([quote], [quote], 'iron gates').reason, 'short');
  assert.equal(locate([quote], [], quote).status, 'missing');
  assert.equal(locate([], [quote], quote).status, 'unverified');
  assert.equal(locate([quote], [quote], '').reason, 'empty');
});

test('keeps actual duplicate counts, bounds evidence, and avoids cross-paragraph or inside-word matches', () => {
  const many = locate([quote], Array(52).fill(quote));
  assert.equal(many.targetCount, 52);
  assert.equal(many.targets.length, 40);
  assert.equal(locate(['boat'], ['boats', 'a steamboat'], 'boat').status, 'missing');
  assert.equal(locate([quote], ['The water rose', 'beyond the iron gates.']).status, 'missing');
});

test('reports a reader’s selection and skip separately from the initial evidence', () => {
  const matches = matchHighlights(chapter([quote, 'Missing from the revised book.']), chapter([quote, quote]), [
    { id: 1, text: quote, note: 'Use the second passage.' },
    { id: 2, text: 'Missing from the revised book.' },
  ]);
  const decisions = new Map<number, Decision>([[1, 1], [2, 'skipped']]);
  const report = createReport({ previous: 'First edition', revised: 'Second edition' }, matches, decisions);
  const [confirmed, skipped] = report.entries;
  assert.equal(report.version, 1);
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.initialStatus, 'review');
  assert.equal(confirmed.selectedTarget, 1);
  assert.equal(confirmed.targets[1].paragraph, 1);
  assert.equal(confirmed.highlight.note, 'Use the second passage.');
  assert.equal(skipped.initialStatus, 'missing');
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.selectedTarget, null);
  assert.deepEqual(createSummary(matches, decisions), {
    format: 'leafrelink-summary', version: 1, total: 2,
    counts: { located: 0, review: 0, missing: 0, unverified: 0, confirmed: 1, skipped: 1 },
  });
  const reset = createReport(report.editions, matches, new Map());
  assert.equal(reset.entries[0].status, 'review');
  assert.equal(reset.entries[0].selectedTarget, null);
});

test('escapes imported text in an offline HTML report and supports empty reports', () => {
  const privateNote = '<img src="https://example.com" onerror="alert(1)">';
  const [match] = matchHighlights(chapter([quote]), chapter([quote]), [{ id: 1, text: quote, note: privateNote }]);
  const report = createReport({ previous: '<book> & co', revised: 'Edition 2' }, [match], new Map());
  assert.equal(report.entries[0].selectedTarget, 0);
  const html = reportHtml(report);
  assert.match(html, /&lt;book&gt; &amp; co/);
  assert.match(html, /&lt;img src=/);
  assert.doesNotMatch(html, /<img\b|<script\b/);
  assert.match(html, /default-src 'none'/);
  assert.match(reportHtml(createReport(report.editions, [], new Map())), /contains no highlights/);
});

test('identifies overlapping selected highlights in the exported review', () => {
  const matches = matchHighlights(chapter([quote]), chapter([quote]), [
    { id: 1, text: quote },
    { id: 2, text: 'beyond the iron gates.' },
  ]);
  const titles = { previous: 'First', revised: 'Second' };
  assert.deepEqual(createReport(titles, matches, new Map()).entries.map(entry => entry.mergedMark), [true, true]);
  assert.deepEqual(createReport(titles, matches, new Map([[1, 'skipped']])).entries.map(entry => entry.mergedMark), [false, false]);
});
