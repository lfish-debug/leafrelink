import type { Location, Match, MatchStatus } from './matching.ts';

export type Decision = number | 'skipped';
export type ReviewStatus = MatchStatus | 'confirmed' | 'skipped';

export const reviewStatuses: readonly ReviewStatus[] = ['located', 'review', 'missing', 'unverified', 'confirmed', 'skipped'];

export function reviewStatus(match: Match, decision: Decision | undefined): ReviewStatus {
  if (decision === undefined) return match.status;
  return decision === 'skipped' ? 'skipped' : 'confirmed';
}

export function selectedIndex(match: Match, decision: Decision | undefined): number | null {
  if (typeof decision === 'number') return decision;
  return decision === undefined && match.status === 'located' ? 0 : null;
}

export function selectedLocations(matches: readonly Match[], decisions: ReadonlyMap<number, Decision>) {
  const selected: Array<{ id: number; location: Location }> = [];
  for (const match of matches) {
    const { id } = match.highlight;
    const index = selectedIndex(match, decisions.get(id));
    if (index !== null) selected.push({ id, location: match.targets[index] });
  }
  return selected;
}

export function overlappingHighlights(selected: ReturnType<typeof selectedLocations>) {
  const sorted = [...selected].sort((a, b) => a.location.path.localeCompare(b.location.path)
    || a.location.paragraph - b.location.paragraph || a.location.offset - b.location.offset);
  const overlapping = new Set<number>();
  let previous: typeof sorted[number] | undefined;
  let end = 0;
  for (const current of sorted) {
    const { path, paragraph, offset, text } = current.location;
    const nextEnd = offset + text.length;
    if (previous?.location.path === path && previous.location.paragraph === paragraph && offset < end) {
      overlapping.add(previous.id);
      overlapping.add(current.id);
      if (nextEnd <= end) continue;
    }
    previous = current;
    end = nextEnd;
  }
  return overlapping;
}

export function countStatuses(matches: readonly Match[], decisions: ReadonlyMap<number, Decision>) {
  const counts: Record<ReviewStatus, number> = { located: 0, review: 0, missing: 0, unverified: 0, confirmed: 0, skipped: 0 };
  for (const match of matches) counts[reviewStatus(match, decisions.get(match.highlight.id))]++;
  return counts;
}
