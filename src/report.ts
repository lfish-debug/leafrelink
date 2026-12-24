import type { Location, Match } from './matching.ts';
import { translate, type Locale, type Message, type MessageValues } from './i18n.ts';
import { countStatuses, overlappingHighlights, reviewStatuses, reviewStatus, selectedIndex, selectedLocations, type Decision } from './review.ts';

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

function locationDetails(locale: Locale, location: ReturnType<typeof reportLocation> | undefined) {
  if (!location) return `<p>${translate(locale, 'reportNone')}</p>`;
  return `<p>${escapeHtml(location.chapter)} · ${translate(locale, 'reportParagraph', { n: location.paragraph + 1 })}</p>
    <p class="context">${escapeHtml(location.before)}<strong>${translate(locale, 'reportHighlight')}</strong>${escapeHtml(location.after)}</p>`;
}

export function reportHtml(report: ReturnType<typeof createReport>, locale: Locale = 'en'): string {
  const msg = (key: Message, values?: MessageValues) => translate(locale, key, values);
  const items = report.entries.map(entry => {
    const { highlight, status, initialStatus, reason, source, sourceCount, targetCount, targets, selectedTarget } = entry;
    const target = selectedTarget === null ? undefined : targets[selectedTarget];
    return `<section>
      <h2>${msg('highlight', { n: highlight.id })} · ${msg(status)}</h2>
      <p>${msg('reportInitial', { status: msg(initialStatus), reason: msg(`reason-${reason}`) })}</p>
      <blockquote>${escapeHtml(highlight.text || msg('noText'))}</blockquote>
      ${highlight.note ? `<p class="note"><strong>${msg('reportNote')}</strong> ${escapeHtml(highlight.note)}</p>` : ''}
      ${entry.mergedMark ? `<p>${msg('reportMerged')}</p>` : ''}
      <div class="locations">
        <div><h3>${msg('previous')}</h3><p>${msg('reportFound', { n: sourceCount })}</p>${locationDetails(locale, source[0])}</div>
        <div><h3>${msg('revised')}</h3><p>${msg('reportFound', { n: targetCount })} · ${selectedTarget === null ? msg('reportUnselected') : msg('reportSelected', { n: selectedTarget + 1 })}</p>${target ? locationDetails(locale, target) : ''}</div>
      </div>
    </section>`;
  });
  const counts = reviewStatuses.map(status => `<li>${msg(status)} <strong>${report.counts[status]}</strong></li>`).join('');
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${msg('reportTitle')}</title>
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
<h1>${msg('reportTitle')}</h1>
<p>${escapeHtml(report.editions.previous)} → ${escapeHtml(report.editions.revised)}</p>
<p>${msg('reportNotice')}</p>
<ul>${counts}</ul>
${items.join('\n') || `<p>${msg('noHighlights')}</p>`}
</main></body></html>`;
}
