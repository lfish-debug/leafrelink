import { normalizeText } from './matching.ts';

export interface MarkRange {
  offset: number;
  text: string;
}

interface Span { start: number; end: number }

function splitsSurrogate(text: string, position: number): boolean {
  return /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(position - 1, position + 1));
}

function rawOffsets(text: string, boundaries: readonly number[]): Map<number, number> {
  const offsets = new Map<number, number>();
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let normalizedStart = 0;
  let next = 0;

  function mapRun(raw: string, normalized: string, start: number) {
    const end = normalizedStart + normalized.length;
    while (next < boundaries.length && boundaries[next] <= end) {
      const position = boundaries[next++];
      const local = position - normalizedStart;
      if (raw === normalized || local === 0 || position === end) {
        offsets.set(position, start + (position === end ? raw.length : local));
      }
    }
    normalizedStart = end;
  }

  for (const run of text.matchAll(/\S+/gu)) {
    if (normalizedStart) normalizedStart++;
    const raw = run[0];
    const normalized = raw.normalize('NFC');
    if (raw === normalized) mapRun(raw, normalized, run.index);
    else {
      // A normalized boundary inside a changed grapheme has no safe raw offset.
      for (const { segment, index } of segmenter.segment(raw)) {
        mapRun(segment, segment.normalize('NFC'), run.index + index);
      }
    }
    if (next === boundaries.length) break;
  }
  return offsets;
}

export function markParagraph(pieces: readonly (CharacterData | string)[], marks: readonly MarkRange[]) {
  const raw = pieces.map(piece => typeof piece === 'string' ? piece : piece.data).join('');
  const normalized = normalizeText(raw);
  const spans: Span[] = [];
  for (const { offset, text } of [...marks].sort((a, b) => a.offset - b.offset)) {
    const end = offset + text.length;
    if (!text || offset < 0 || normalized.slice(offset, end) !== text
        || splitsSurrogate(normalized, offset) || splitsSurrogate(normalized, end)) {
      throw new Error('A selected passage no longer matches.');
    }
    const previous = spans.at(-1);
    if (previous && offset < previous.end) previous.end = Math.max(previous.end, end);
    else spans.push({ start: offset, end });
  }
  const boundaries = [...new Set(spans.flatMap(({ start, end }) => [start, end]))];
  const offsets = rawOffsets(raw, boundaries);
  const ranges = spans.map(({ start, end }) => {
    const rawStart = offsets.get(start);
    const rawEnd = offsets.get(end);
    if (rawStart === undefined || rawEnd === undefined
        || normalizeText(raw.slice(rawStart, rawEnd)) !== normalized.slice(start, end)) {
      throw new Error('A selected passage cannot be marked without splitting a character.');
    }
    return { start: rawStart, end: rawEnd };
  });

  let start = 0;
  let rangeIndex = 0;
  for (const piece of pieces) {
    if (typeof piece === 'string') {
      start += piece.length;
      continue;
    }
    const end = start + piece.length;
    const document = piece.ownerDocument;
    const fragment = document.createDocumentFragment();
    let cursor = start;
    for (let range = ranges[rangeIndex]; range && range.start < end; range = ranges[rangeIndex]) {
      const left = Math.max(start, range.start);
      const right = Math.min(end, range.end);
      if (cursor < left) fragment.append(piece.data.slice(cursor - start, left - start));
      const span = document.createElementNS('http://www.w3.org/1999/xhtml', 'span');
      span.setAttribute('class', 'leafrelink-highlight');
      span.setAttribute('style', 'background-color:#ffdf81;color:#282119');
      span.textContent = piece.data.slice(left - start, right - start);
      fragment.append(span);
      cursor = right;
      if (range.end > end) break;
      rangeIndex++;
    }
    if (cursor > start) {
      fragment.append(piece.data.slice(cursor - start));
      piece.replaceWith(fragment);
    }
    start = end;
  }
}
