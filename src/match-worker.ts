import { matchHighlights, type ChapterText } from './matching.ts';
import type { Highlight } from './annotations.ts';

interface MatchRequest {
  previous: ChapterText[];
  revised: ChapterText[];
  highlights: Highlight[];
}

self.addEventListener('message', (event: MessageEvent<MatchRequest>) => {
  const { previous, revised, highlights } = event.data;
  self.postMessage(matchHighlights(previous, revised, highlights));
});
