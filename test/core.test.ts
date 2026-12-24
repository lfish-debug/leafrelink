import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHighlights, readHighlights } from '../src/annotations.ts';
import { matchHighlights } from '../src/matching.ts';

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
