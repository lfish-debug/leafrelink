import type { Highlight } from './annotations.ts';

export interface ChapterText {
  path: string;
  title: string;
  paragraphs: readonly string[];
}

export type MatchStatus = 'located' | 'review' | 'missing' | 'unverified';
export type MatchReason = 'exact' | 'multiple' | 'short' | 'context' | 'absent' | 'source' | 'empty';

export interface Location {
  chapter: string;
  path: string;
  paragraph: number;
  offset: number;
  text: string;
  before: string;
  after: string;
}

export interface Match {
  highlight: Highlight;
  status: MatchStatus;
  reason: MatchReason;
  source: Location[];
  targets: Location[];
  sourceCount: number;
  targetCount: number;
}

const DISPLAY_LIMIT = 40;
const WESTERN_WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Number}\p{Mark}_]/u;
const EMPTY_SEARCH = { count: 0, locations: [] as Location[] };

export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

interface IndexedParagraph {
  chapter: ChapterText;
  paragraph: number;
  text: string;
  offset: number;
}

function indexChapters(chapters: readonly ChapterText[]) {
  const paragraphs: IndexedParagraph[] = [];
  let offset = 0;
  for (const chapter of chapters) {
    chapter.paragraphs.forEach((paragraph, index) => {
      const text = normalizeText(paragraph);
      paragraphs.push({ chapter, paragraph: index, text, offset });
      offset += text.length + 1;
    });
  }
  return { paragraphs, text: paragraphs.map(item => item.text).join('\0') };
}

function findOccurrences(book: ReturnType<typeof indexChapters>, quote: string) {
  const locations: Location[] = [];
  let count = 0;
  let paragraphIndex = 0;
  let offset = book.text.indexOf(quote);
  while (offset >= 0) {
    const end = offset + quote.length;
    const startsInsideWord = WESTERN_WORD.test(quote[0]) && WESTERN_WORD.test(book.text[offset - 1] ?? '');
    const endsInsideWord = WESTERN_WORD.test(quote.at(-1) ?? '') && WESTERN_WORD.test(book.text[end] ?? '');
    if (!startsInsideWord && !endsInsideWord) {
      count++;
      if (locations.length < DISPLAY_LIMIT) {
        while (book.paragraphs[paragraphIndex + 1]?.offset <= offset) paragraphIndex++;
        const { chapter, paragraph, text, offset: paragraphStart } = book.paragraphs[paragraphIndex];
        const start = offset - paragraphStart;
        locations.push({
          chapter: chapter.title,
          path: chapter.path,
          paragraph,
          offset: start,
          text: quote,
          before: text.slice(Math.max(0, start - 90), start),
          after: text.slice(start + quote.length, start + quote.length + 90),
        });
      }
    }
    offset = book.text.indexOf(quote, offset + 1);
  }
  return { count, locations };
}

function sharedContext(source: Location, target: Location): boolean {
  const left = source.before.trimEnd().slice(-12);
  const right = source.after.trimStart().slice(0, 12);
  const exactParagraph = !source.before && !source.after && !target.before && !target.after;
  return exactParagraph
    || (left.length >= 8 && target.before.trimEnd().endsWith(left))
    || (right.length >= 8 && target.after.trimStart().startsWith(right));
}

export function matchHighlights(
  previous: readonly ChapterText[],
  revised: readonly ChapterText[],
  highlights: readonly Highlight[],
): Match[] {
  const oldIndex = indexChapters(previous);
  const newIndex = indexChapters(revised);
  const cache = new Map<string, [ReturnType<typeof findOccurrences>, ReturnType<typeof findOccurrences>]>();

  return highlights.map(highlight => {
    const quote = normalizeText(highlight.text);
    const usable = quote.length > 0 && !quote.includes('\0');
    if (usable && !cache.has(quote)) {
      cache.set(quote, [findOccurrences(oldIndex, quote), findOccurrences(newIndex, quote)]);
    }
    const [source, targets] = cache.get(quote) ?? [EMPTY_SEARCH, EMPTY_SEARCH];
    const result = {
      highlight, source: source.locations, targets: targets.locations,
      sourceCount: source.count, targetCount: targets.count,
    };
    if (!usable) return { ...result, status: 'unverified', reason: 'empty' };
    if (!source.count) return { ...result, status: 'unverified', reason: 'source' };
    if (!targets.count) return { ...result, status: 'missing', reason: 'absent' };
    if (source.count !== 1 || targets.count !== 1) return { ...result, status: 'review', reason: 'multiple' };
    if ((quote.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 12) {
      return { ...result, status: 'review', reason: 'short' };
    }
    if (!sharedContext(source.locations[0], targets.locations[0])) {
      return { ...result, status: 'review', reason: 'context' };
    }
    return { ...result, status: 'located', reason: 'exact' };
  });
}
