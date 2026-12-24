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
    throw new Error('The highlights file is not valid JSON.');
  }
  if (isRecord(input) && Array.isArray(input.documents)) {
    throw new Error('This is a multi-book export. In KOReader, export highlights from the current book.');
  }
  if (!isRecord(input) || !Array.isArray(input.entries)) {
    throw new Error('Choose a KOReader single-book JSON export or a LeafRelink highlights file.');
  }
  if (input.format !== undefined && (input.format !== 'leafrelink-highlights' || input.version !== 1)) {
    throw new Error('This highlights format or version is unsupported.');
  }
  if (input.entries.length > MAX_ENTRIES) {
    throw new Error('Choose a highlights file with at most 2,000 entries.');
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
  if (file.size > MAX_BYTES) throw new Error('The highlights file exceeds 4 MiB.');
  return parseHighlights(await file.text());
}
