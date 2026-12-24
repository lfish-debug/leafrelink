import { AppError } from './i18n.ts';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 2_000;

export interface Highlight {
  id: number;
  text: string;
  note?: string;
  chapter?: string;
}

export interface Highlights {
  title?: string;
  entries: Highlight[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function parseHighlights(json: string): Highlights {
  let input: unknown;
  try {
    input = JSON.parse(json.replace(/^\uFEFF/u, ''));
  } catch {
    throw new AppError('errJson');
  }
  if (isRecord(input) && Array.isArray(input.documents)) {
    throw new AppError('errMulti');
  }
  if (!isRecord(input) || !Array.isArray(input.entries)) {
    throw new AppError('errEnvelope');
  }
  if (input.format !== undefined && (input.format !== 'leafrelink-highlights' || input.version !== 1)) {
    throw new AppError('errVersion');
  }
  if (input.entries.length > MAX_ENTRIES) {
    throw new AppError('errEntryCount');
  }

  return {
    title: optionalString(input.title),
    entries: input.entries.map((entry, index) => {
      const id = index + 1;
      if (!isRecord(entry)) return { id, text: '' };
      const text = optionalString(entry.text) ?? '';
      return { id, text, note: optionalString(entry.note), chapter: optionalString(entry.chapter) };
    }),
  };
}

export async function readHighlights(file: Blob): Promise<Highlights> {
  if (file.size > MAX_BYTES) throw new AppError('errHighlightsSize');
  return parseHighlights(await file.text());
}
