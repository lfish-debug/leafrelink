import { readHighlights } from './annotations.ts';
import { createMarkedEdition, readEdition } from './epub.ts';
import type { Location, Match } from './matching.ts';
import { createReport, createSummary, reportHtml, type EditionTitles } from './report.ts';
import { countStatuses, labels, reasons, reviewStatus, selectedLocations, type Decision, type ReviewStatus } from './review.ts';
import { loadSample } from './sample.ts';

const form = document.querySelector<HTMLFormElement>('#imports')!;
const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input[type=file]'));
const compareButton = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
const sampleButton = document.querySelector<HTMLButtonElement>('#sample')!;
const cancelButton = document.querySelector<HTMLButtonElement>('#cancel')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const errors = document.querySelector<HTMLParagraphElement>('#errors')!;
const workspace = document.querySelector<HTMLElement>('#workspace')!;
const counts = document.querySelector<HTMLParagraphElement>('#counts')!;
const filter = document.querySelector<HTMLSelectElement>('#filter')!;
const results = document.querySelector<HTMLUListElement>('#results')!;
const evidence = document.querySelector<HTMLElement>('#evidence')!;
const downloadStatus = document.querySelector<HTMLParagraphElement>('#download-status')!;
const epubSelection = document.querySelector<HTMLParagraphElement>('#epub-selection')!;
const epubStatus = document.querySelector<HTMLParagraphElement>('#epub-status')!;
const epubButton = document.querySelector<HTMLButtonElement>('#download-epub')!;

const decisions = new Map<number, Decision>();
let matches: Match[] = [];
let editions: EditionTitles | undefined;
let revisedBook: File | undefined;
let exportJob: AbortController | undefined;
let selected: number | undefined;
let active: AbortController | undefined;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function stateOf(match: Match): ReviewStatus {
  return reviewStatus(match, decisions.get(match.highlight.id));
}

function excerpt(location: Location) {
  const paragraph = node('p', undefined, 'excerpt');
  paragraph.append(location.before, node('mark', location.text), location.after);
  return paragraph;
}

function renderEvidence(match: Match) {
  const { highlight, source, targets, sourceCount, targetCount } = match;
  const decision = decisions.get(highlight.id);
  const selectedTarget = typeof decision === 'number' ? decision : 0;
  const heading = node('h3', `Highlight ${highlight.id}`);
  const badge = node('span', labels[stateOf(match)], `badge ${stateOf(match)}`);
  const explanation = node('p', reasons[match.reason], 'reason');
  const sides = node('div', undefined, 'evidence-grid');
  const previous = node('section');
  previous.append(node('h4', 'Previous edition'));
  previous.append(source[0] ? node('p', source[0].chapter, 'chapter') : node('p', 'Source location unavailable.', 'chapter'));
  previous.append(source[0] ? excerpt(source[0]) : node('p', highlight.text || 'No text in this entry.', 'excerpt'));
  if (highlight.note) previous.append(node('p', highlight.note, 'note'));
  if (sourceCount > 1) previous.append(node('p', `${sourceCount} possible source locations.`, 'chapter'));

  const revised = node('section');
  revised.append(node('h4', 'Revised edition'));
  let targetSelect: HTMLSelectElement | undefined;
  if (targets.length) {
    targetSelect = node('select');
    targetSelect.setAttribute('aria-label', 'Candidate location');
    targets.forEach((target, index) => {
      const option = node('option', `${index + 1}. ${target.chapter}`);
      option.value = String(index);
      targetSelect!.append(option);
    });
    targetSelect.value = String(selectedTarget);
    const preview = node('div');
    function showTarget() {
      const target = targets[Number(targetSelect!.value)];
      preview.replaceChildren(node('p', target.chapter, 'chapter'), excerpt(target));
    }
    showTarget();
    targetSelect.addEventListener('change', showTarget);
    if (targets.length > 1 && decision === undefined) revised.append(targetSelect);
    revised.append(preview);
    if (targetCount > targets.length) revised.append(node('p', `Showing the first ${targets.length} of ${targetCount} matches.`, 'chapter'));
  } else {
    revised.append(node('p', 'No matching passage.', 'chapter'));
  }
  sides.append(previous, revised);

  const actions = node('div', undefined, 'actions');
  if (targetSelect && sourceCount > 0 && decision === undefined) {
    const confirm = node('button', 'Confirm location');
    confirm.addEventListener('click', () => {
      decisions.set(highlight.id, Number(targetSelect!.value));
      render(true);
    });
    actions.append(confirm);
  }
  const skip = node('button', decision === undefined ? 'Skip' : 'Reset decision', 'secondary');
  skip.addEventListener('click', () => {
    if (decision === undefined) decisions.set(highlight.id, 'skipped');
    else decisions.delete(highlight.id);
    render(true);
  });
  actions.append(skip);
  evidence.replaceChildren(heading, badge, explanation, sides, actions);
}

function render(focus = false) {
  const visible = matches.filter(match => filter.value === 'all' || stateOf(match) === filter.value);
  const distribution = countStatuses(matches, decisions);
  const selectedCount = distribution.located + distribution.confirmed;
  epubButton.disabled = !!exportJob || selectedCount === 0;
  epubSelection.textContent = selectedCount > 0
    ? `${selectedCount} highlights will appear as visible marks in the revised book.`
    : 'Confirm a passage to download a marked EPUB.';
  counts.textContent = matches.length
    ? (Object.keys(labels) as ReviewStatus[]).filter(key => distribution[key] > 0).map(key => {
        const count = distribution[key];
        const label = key === 'located' && count > 1 ? 'reliable matches' : labels[key].toLowerCase();
        return `${count} ${label}`;
      }).join(' · ')
    : 'The file contains no highlights.';
  const chosen = visible.find(match => match.highlight.id === selected) ?? visible[0];
  selected = chosen?.highlight.id;
  results.replaceChildren(...visible.map(match => {
    const item = node('li');
    const button = node('button', undefined, 'result');
    button.setAttribute('aria-pressed', String(match === chosen));
    button.append(node('span', labels[stateOf(match)], `badge ${stateOf(match)}`),
      node('span', match.highlight.text || `Highlight ${match.highlight.id}`, 'result-text'));
    button.addEventListener('click', () => {
      selected = match.highlight.id;
      render(true);
    });
    item.append(button);
    return item;
  }));
  if (chosen) renderEvidence(chosen);
  else evidence.replaceChildren(node('p', 'No highlights in this view.'));
  if (focus) results.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
}

function busy(value: boolean) {
  compareButton.disabled = value;
  sampleButton.disabled = value;
  cancelButton.hidden = !value;
}

function reset() {
  active?.abort();
  exportJob?.abort();
  exportJob = undefined;
  active = undefined;
  decisions.clear();
  matches = [];
  editions = undefined;
  revisedBook = undefined;
  selected = undefined;
  workspace.hidden = true;
  evidence.replaceChildren();
  results.replaceChildren();
  errors.hidden = true;
  status.textContent = '';
  downloadStatus.textContent = '';
  epubStatus.textContent = '';
  busy(false);
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The files could not be read.';
}

async function inspect<T>(label: string, task: () => Promise<T>) {
  try {
    return await task();
  } catch (error) {
    throw new Error(`${label}: ${errorText(error)}`);
  }
}

async function compare(getFiles: () => Promise<[File, File, File]>) {
  reset();
  const controller = new AbortController();
  active = controller;
  busy(true);
  try {
    status.textContent = 'Opening files…';
    const [previousFile, revisedFile, highlightsFile] = await getFiles();
    const { signal } = controller;
    signal.throwIfAborted();
    status.textContent = 'Reading the previous edition…';
    const previous = await inspect('Previous EPUB', () => readEdition(previousFile, signal));
    signal.throwIfAborted();
    status.textContent = 'Reading the revised edition…';
    const revised = await inspect('Revised EPUB', () => readEdition(revisedFile, signal));
    signal.throwIfAborted();
    const highlights = await inspect('Highlights JSON', () => readHighlights(highlightsFile));
    signal.throwIfAborted();
    status.textContent = 'Matching passages…';
    const worker = new Worker(new URL('./match-worker.ts', import.meta.url), { type: 'module' });
    try {
      matches = await new Promise<Match[]>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.onmessage = (event: MessageEvent<Match[]>) => resolve(event.data);
        worker.onerror = () => reject(new Error('The passage comparison could not finish.'));
        worker.postMessage({ previous: previous.chapters, revised: revised.chapters, highlights: highlights.entries });
      });
    } finally {
      worker.terminate();
    }
    signal.throwIfAborted();
    filter.value = 'all';
    editions = { previous: previous.title, revised: revised.title };
    revisedBook = revisedFile;
    workspace.hidden = false;
    status.textContent = `${previous.title} → ${revised.title}`;
    render();
  } catch (error) {
    if (active !== controller) return;
    status.textContent = '';
    errors.textContent = errorText(error);
    errors.hidden = false;
  } finally {
    if (active === controller) {
      active = undefined;
      busy(false);
    }
  }
}

function saveFile(blob: Blob, filename: string) {
  const link = node('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function download(body: string, mediaType: string, filename: string) {
  saveFile(new Blob([body], { type: `${mediaType};charset=utf-8` }), filename);
  downloadStatus.textContent = `Download requested for ${filename}.`;
}

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

epubButton.addEventListener('click', async () => {
  if (!revisedBook || exportJob) return;
  const locations = selectedLocations(matches, decisions).map(({ location }) => location);
  if (!locations.length) return;
  const controller = new AbortController();
  exportJob = controller;
  epubButton.disabled = true;
  epubStatus.textContent = 'Preparing the marked EPUB…';
  try {
    const copy = await createMarkedEdition(revisedBook, locations, controller.signal);
    controller.signal.throwIfAborted();
    saveFile(copy, 'leafrelink-marked.epub');
    epubStatus.textContent = 'Download requested for leafrelink-marked.epub.';
  } catch (error) {
    if (!controller.signal.aborted) epubStatus.textContent = errorText(error);
  } finally {
    if (exportJob === controller) {
      exportJob = undefined;
      const distribution = countStatuses(matches, decisions);
      epubButton.disabled = distribution.located + distribution.confirmed === 0;
    }
  }
});

document.querySelector('#download-html')!.addEventListener('click', () => {
  if (editions) download(reportHtml(createReport(editions, matches, decisions)), 'text/html', 'leafrelink-review.html');
});
document.querySelector('#download-review')!.addEventListener('click', () => {
  if (editions) download(json(createReport(editions, matches, decisions)), 'application/json', 'leafrelink-review.json');
});
document.querySelector('#download-summary')!.addEventListener('click', () => {
  if (editions) download(json(createSummary(matches, decisions)), 'application/json', 'leafrelink-summary.json');
});

inputs.forEach(input => input.addEventListener('change', reset));
form.addEventListener('submit', event => {
  event.preventDefault();
  const previous = inputs[0].files?.[0];
  const revised = inputs[1].files?.[0];
  const highlights = inputs[2].files?.[0];
  if (previous && revised && highlights) void compare(async () => [previous, revised, highlights]);
});
sampleButton.addEventListener('click', () => void compare(loadSample));
cancelButton.addEventListener('click', () => {
  reset();
  status.textContent = 'Comparison canceled.';
});
filter.addEventListener('change', () => render());
