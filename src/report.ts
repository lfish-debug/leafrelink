import type { Location, Match } from './matching.ts';
import { countStatuses, labels, overlappingHighlights, reasons, reviewStatus, selectedIndex, selectedLocations, type Decision, type ReviewStatus } from './review.ts';

export interface EditionTitles {
  previous: string;
  revised: string;
}

function reportLocation({ chapter, path, paragraph, offset, before, after }: Location) {
  // The paragraph and UTF-16 offset are zero-based in the normalized chapter index.
  return { chapter, path, paragraph, offset, before, after };
}

export function createReport(titles: EditionTitles, matches: readonly Match[], decisions: ReadonlyMap<number, Decision>) {
  const overlapping = overlappingHighlights(selectedLocations(matches, decisions));
  return {
    format: 'leafrelink-review',
    version: 1,
    editions: titles,
    total: matches.length,
    counts: countStatuses(matches, decisions),
    entries: matches.map(match => {
      const decision = decisions.get(match.highlight.id);
      return {
        highlight: match.highlight,
        status: reviewStatus(match, decision),
        initialStatus: match.status,
        reason: match.reason,
        sourceCount: match.sourceCount,
        targetCount: match.targetCount,
        source: match.source.map(reportLocation),
        targets: match.targets.map(reportLocation),
        selectedTarget: selectedIndex(match, decision),
        mergedMark: overlapping.has(match.highlight.id),
      };
    }),
  };
}

export function createSummary(matches: readonly Match[], decisions: ReadonlyMap<number, Decision>) {
  return {
    format: 'leafrelink-summary',
    version: 1,
    total: matches.length,
    counts: countStatuses(matches, decisions),
  };
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function locationDetails(location: ReturnType<typeof reportLocation> | undefined) {
  if (!location) return '<p>None</p>';
  return `<p>${escapeHtml(location.chapter)} · Paragraph ${location.paragraph + 1}</p>
    <p class="context">${escapeHtml(location.before)}<strong>[highlight]</strong>${escapeHtml(location.after)}</p>`;
}

export function reportHtml(report: ReturnType<typeof createReport>): string {
  const items = report.entries.map(entry => {
    const { highlight, status, initialStatus, reason, source, sourceCount, targetCount, targets, selectedTarget } = entry;
    const target = selectedTarget === null ? undefined : targets[selectedTarget];
    return `<section>
      <h2>Highlight ${highlight.id} · ${labels[status]}</h2>
      <p>${labels[initialStatus]} on comparison. ${reasons[reason]}</p>
      <blockquote>${escapeHtml(highlight.text || 'No text in this entry.')}</blockquote>
      ${highlight.note ? `<p class="note"><strong>Note</strong> ${escapeHtml(highlight.note)}</p>` : ''}
      ${entry.mergedMark ? '<p>The EPUB copy combines this mark with overlapping highlights.</p>' : ''}
      <div class="locations">
        <div><h3>Previous edition</h3><p>${sourceCount} found</p>${locationDetails(source[0])}</div>
        <div><h3>Revised edition</h3><p>${targetCount} found · ${selectedTarget === null ? 'No selection' : `Candidate ${selectedTarget + 1} selected`}</p>${target ? locationDetails(target) : ''}</div>
      </div>
    </section>`;
  });
  const counts = (Object.keys(labels) as ReviewStatus[])
    .map(status => `<li>${labels[status]} <strong>${report.counts[status]}</strong></li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LeafRelink review report</title>
<style>
  :root { color-scheme: light dark; font: 1rem/1.55 system-ui, sans-serif; }
  body { max-width: 65rem; margin: 2rem auto; padding: 0 1rem; overflow-wrap: anywhere; }
  h1, h2, h3, p { margin: 0 0 .45rem; }
  ul { display: flex; flex-wrap: wrap; gap: .4rem 1.4rem; list-style: none; padding: 0; }
  section { border-block-start: 1px solid GrayText; padding: 1.2rem 0; }
  blockquote { margin: .75rem 0; padding-inline-start: .9rem; border-inline-start: 3px solid GrayText; font: 1.1rem/1.6 Georgia, serif; }
  blockquote, .note, .context { white-space: pre-wrap; }
  .locations { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 1rem; margin-top: 1rem; }
  @media print { section { break-inside: avoid; } }
</style></head><body><main>
<h1>LeafRelink review report</h1>
<p>${escapeHtml(report.editions.previous)} → ${escapeHtml(report.editions.revised)}</p>
<p>This report contains passages and notes from your files.</p>
<ul>${counts}</ul>
${items.join('\n') || '<p>The file contains no highlights.</p>'}
</main></body></html>`;
}
