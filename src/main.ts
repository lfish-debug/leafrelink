import { readHighlights } from './annotations.ts';
import { createMarkedEdition, readEdition } from './epub.ts';
import { AppError, translate, type Locale, type Message, type MessageValues } from './i18n.ts';
import type { Location, Match } from './matching.ts';
import { createReport, createSummary, reportHtml, type EditionTitles } from './report.ts';
import { countStatuses, reviewStatuses, reviewStatus, selectedLocations, type Decision, type ReviewStatus } from './review.ts';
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
const language = document.querySelector<HTMLSelectElement>('#language')!;
const theme = document.querySelector<HTMLSelectElement>('#theme')!;
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
const notices = new Map<HTMLElement, () => string>();

const decisions = new Map<number, Decision>();
let matches: Match[] = [];
let editions: Partial<EditionTitles> | undefined;
let revisedBook: File | undefined;
let exportJob: AbortController | undefined;
let selected: number | undefined;
let previewCandidate = 0;
let active: AbortController | undefined;

function readPreference(name: string): string | null {
  try {
    return localStorage.getItem(`leafrelink-${name}`);
  } catch {
    return null;
  }
}

function savePreference(name: string, value: string) {
  try {
    localStorage.setItem(`leafrelink-${name}`, value);
  } catch {
    // Preferences can still be used for the current page if storage is blocked.
  }
}

language.value = readPreference('language') === 'zh-CN' ? 'zh-CN' : 'en';
const preferredTheme = readPreference('theme');
theme.value = preferredTheme === 'light' || preferredTheme === 'dark' ? preferredTheme : 'system';
let locale: Locale = language.value === 'zh-CN' ? 'zh-CN' : 'en';

function msg(key: Message, values?: MessageValues) {
  return translate(locale, key, values);
}

function notice(element: HTMLElement, getText?: () => string) {
  if (getText) notices.set(element, getText);
  else notices.delete(element);
  element.textContent = getText?.() ?? '';
}

function applyLanguage() {
  document.documentElement.lang = locale;
  document.title = msg('title');
  for (const element of document.querySelectorAll<HTMLElement>('[data-message]')) {
    element.textContent = msg(element.dataset.message as Message);
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-label]')) {
    element.setAttribute('aria-label', msg(element.dataset.label as Message));
  }
  for (const [element, getText] of notices) element.textContent = getText();
  if (!workspace.hidden) render();
}

function applyTheme() {
  document.documentElement.dataset.theme = theme.value === 'system' ? (prefersDark.matches ? 'dark' : 'light') : theme.value;
}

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
  const selectedTarget = typeof decision === 'number' ? decision : previewCandidate;
  const heading = node('h3', msg('highlight', { n: highlight.id }));
  const badge = node('span', msg(stateOf(match)), `badge ${stateOf(match)}`);
  const explanation = node('p', msg(`reason-${match.reason}`), 'reason');
  const sides = node('div', undefined, 'evidence-grid');
  const previous = node('section');
  previous.append(node('h4', msg('previous')));
  previous.append(node('p', source[0]?.chapter ?? msg('noSource'), 'chapter'));
  previous.append(source[0] ? excerpt(source[0]) : node('p', highlight.text || msg('noText'), 'excerpt'));
  if (highlight.note) previous.append(node('p', highlight.note, 'note'));
  if (sourceCount > 1) previous.append(node('p', msg('sourceCount', { n: sourceCount }), 'chapter'));

  const revised = node('section');
  revised.append(node('h4', msg('revised')));
  let targetSelect: HTMLSelectElement | undefined;
  if (targets.length) {
    targetSelect = node('select');
    targetSelect.setAttribute('aria-label', msg('candidate'));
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
    targetSelect.addEventListener('change', () => {
      previewCandidate = Number(targetSelect!.value);
      showTarget();
    });
    if (targets.length > 1 && decision === undefined) revised.append(targetSelect);
    revised.append(preview);
    if (targetCount > targets.length) revised.append(node('p', msg('limit', { n: targets.length, total: targetCount }), 'chapter'));
  } else {
    revised.append(node('p', msg('noMatch'), 'chapter'));
  }
  sides.append(previous, revised);

  const actions = node('div', undefined, 'actions');
  if (targetSelect && sourceCount > 0 && decision === undefined) {
    const confirm = node('button', msg('confirm'));
    confirm.addEventListener('click', () => {
      decisions.set(highlight.id, Number(targetSelect!.value));
      render(true);
    });
    actions.append(confirm);
  }
  const skip = node('button', msg(decision === undefined ? 'skip' : 'reset'), 'secondary');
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
    ? msg(selectedCount === 1 ? 'oneMark' : 'marks', { n: selectedCount })
    : msg('noMarks');
  counts.textContent = matches.length
    ? reviewStatuses.filter(key => distribution[key] > 0).map(key => {
        const count = distribution[key];
        if (count === 1 && (key === 'located' || key === 'review')) return msg(`count-${key}-one`);
        return msg(`count-${key}`, { n: count });
      }).join(' · ')
    : msg('noHighlights');
  const chosen = visible.find(match => match.highlight.id === selected) ?? visible[0];
  if (chosen?.highlight.id !== selected) previewCandidate = 0;
  selected = chosen?.highlight.id;
  results.replaceChildren(...visible.map(match => {
    const item = node('li');
    const button = node('button', undefined, 'result');
    button.setAttribute('aria-pressed', String(match === chosen));
    button.append(node('span', msg(stateOf(match)), `badge ${stateOf(match)}`),
      node('span', match.highlight.text || msg('highlight', { n: match.highlight.id }), 'result-text'));
    button.addEventListener('click', () => {
      if (selected !== match.highlight.id) previewCandidate = 0;
      selected = match.highlight.id;
      render(true);
    });
    item.append(button);
    return item;
  }));
  if (chosen) renderEvidence(chosen);
  else evidence.replaceChildren(node('p', msg('noResults')));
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
  previewCandidate = 0;
  workspace.hidden = true;
  evidence.replaceChildren();
  results.replaceChildren();
  errors.hidden = true;
  for (const element of [status, errors, downloadStatus, epubStatus]) notice(element);
  busy(false);
}

function errorText(error: unknown) {
  if (error instanceof AppError) return error.localized(locale);
  return locale === 'en' && error instanceof Error ? error.message : msg('errRead');
}

class ImportError extends Error {
  readonly label: Message;

  constructor(label: Message, cause: unknown) {
    super(undefined, { cause });
    this.label = label;
  }
}

async function inspect<T>(label: Message, task: () => Promise<T>) {
  try {
    return await task();
  } catch (error) {
    throw new ImportError(label, error);
  }
}

async function compare(getFiles: () => Promise<[File, File, File]>) {
  reset();
  const controller = new AbortController();
  active = controller;
  busy(true);
  try {
    notice(status, () => msg('opening'));
    const [previousFile, revisedFile, highlightsFile] = await getFiles();
    const { signal } = controller;
    signal.throwIfAborted();
    notice(status, () => msg('readingPrevious'));
    const previous = await inspect('previousFile', () => readEdition(previousFile, signal));
    signal.throwIfAborted();
    notice(status, () => msg('readingRevised'));
    const revised = await inspect('revisedFile', () => readEdition(revisedFile, signal));
    signal.throwIfAborted();
    const highlights = await inspect('highlightsFile', () => readHighlights(highlightsFile));
    signal.throwIfAborted();
    notice(status, () => msg('matching'));
    const worker = new Worker(new URL('./match-worker.ts', import.meta.url), { type: 'module' });
    try {
      matches = await new Promise<Match[]>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.onmessage = (event: MessageEvent<Match[]>) => resolve(event.data);
        worker.onerror = () => reject(new AppError('errMatching'));
        worker.postMessage({ previous: previous.chapters, revised: revised.chapters, highlights: highlights.entries });
      });
    } finally {
      worker.terminate();
    }
    signal.throwIfAborted();
    filter.value = 'all';
    const titles = { previous: previous.title, revised: revised.title };
    editions = titles;
    revisedBook = revisedFile;
    workspace.hidden = false;
    notice(status, () => `${titles.previous ?? msg('untitled')} → ${titles.revised ?? msg('untitled')}`);
    render();
  } catch (error) {
    if (active !== controller) return;
    notice(status);
    notice(errors, () => error instanceof ImportError
      ? msg('fileError', { file: msg(error.label), detail: errorText(error.cause) })
      : errorText(error));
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
  notice(downloadStatus, () => msg('downloaded', { name: filename }));
}

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function reviewReport(outputLocale: Locale) {
  if (!editions) return;
  const untitled = translate(outputLocale, 'untitled');
  return createReport({ previous: editions.previous ?? untitled, revised: editions.revised ?? untitled }, matches, decisions);
}

epubButton.addEventListener('click', async () => {
  if (!revisedBook || exportJob) return;
  const locations = selectedLocations(matches, decisions).map(({ location }) => location);
  if (!locations.length) return;
  const controller = new AbortController();
  exportJob = controller;
  epubButton.disabled = true;
  notice(epubStatus, () => msg('marking'));
  try {
    const copy = await createMarkedEdition(revisedBook, locations, controller.signal);
    controller.signal.throwIfAborted();
    saveFile(copy, 'leafrelink-marked.epub');
    notice(epubStatus, () => msg('downloaded', { name: 'leafrelink-marked.epub' }));
  } catch (error) {
    if (!controller.signal.aborted) notice(epubStatus, () => errorText(error));
  } finally {
    if (exportJob === controller) {
      exportJob = undefined;
      const distribution = countStatuses(matches, decisions);
      epubButton.disabled = distribution.located + distribution.confirmed === 0;
    }
  }
});

document.querySelector('#download-html')!.addEventListener('click', () => {
  const report = reviewReport(locale);
  if (report) download(reportHtml(report, locale), 'text/html', 'leafrelink-review.html');
});
document.querySelector('#download-review')!.addEventListener('click', () => {
  const report = reviewReport('en');
  if (report) download(json(report), 'application/json', 'leafrelink-review.json');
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
  notice(status, () => msg('canceled'));
});
filter.addEventListener('change', () => render());
language.addEventListener('change', () => {
  locale = language.value === 'zh-CN' ? 'zh-CN' : 'en';
  savePreference('language', locale);
  applyLanguage();
});
theme.addEventListener('change', () => {
  savePreference('theme', theme.value);
  applyTheme();
});
prefersDark.addEventListener('change', applyTheme);
applyTheme();
applyLanguage();
