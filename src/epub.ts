import { BlobReader, BlobWriter, TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter, type Entry, type FileEntry } from '@zip.js/zip.js';
import type { ChapterText, Location } from './matching.ts';
import { markParagraph, type MarkRange } from './mark.ts';

const MIB = 1024 * 1024;
const OCF = 'urn:oasis:names:tc:opendocument:xmlns:container';
const OPF = 'http://www.idpf.org/2007/opf';
const DC = 'http://purl.org/dc/elements/1.1/';
const XHTML = 'http://www.w3.org/1999/xhtml';
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dt', 'figcaption',
  'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'p',
  'pre', 'section', 'td', 'th']);
const EXCLUDE = new Set(['audio', 'button', 'canvas', 'iframe', 'nav', 'object', 'script', 'select', 'style', 'template', 'textarea', 'video']);

export interface Edition {
  title: string;
  chapters: ChapterText[];
}

async function readText(entry: FileEntry | undefined, path: string, maximum: number): Promise<string> {
  if (!entry) throw new Error(`The EPUB is missing ${path}.`);
  if (entry.uncompressedSize > maximum) throw new Error(`The EPUB entry ${path} is too large.`);

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let received = 0;
  await entry.getData(new WritableStream<Uint8Array>({
    write(bytes) {
      received += bytes.length;
      if (received > maximum || received > entry.uncompressedSize) {
        throw new Error(`The EPUB entry ${path} exceeds its allowed size.`);
      }
      parts.push(decoder.decode(bytes, { stream: true }));
    },
  }), { checkSignature: true, useWebWorkers: false });
  if (received !== entry.uncompressedSize) throw new Error(`The EPUB entry ${path} is incomplete.`);
  parts.push(decoder.decode());
  return parts.join('');
}

function parseXml(contents: string, label: string): Document {
  const plain = contents.replace(/^(\s*(?:<\?xml[^?]*\?>\s*)?)<!DOCTYPE\s+html\s*>/iu, '$1');
  if (/<!DOCTYPE|<!ENTITY/iu.test(plain)) throw new Error(`Unsupported XML declaration in ${label}.`);
  const document = new DOMParser().parseFromString(plain, 'application/xml');
  if (document.getElementsByTagNameNS('*', 'parsererror').length) {
    throw new Error(`Invalid XML in ${label}.`);
  }
  return document;
}

function packagePath(reference: string, from = ''): string {
  const problem = () => new Error('The EPUB contains an invalid package path.');
  if (!reference || /^[a-z][a-z0-9+.-]*:/iu.test(reference) || /^[\/\\]/u.test(reference)
      || /[?#\\\u0000]/u.test(reference)) throw problem();

  const path = from.split('/').slice(0, -1);
  for (const encoded of reference.split('/')) {
    let part: string;
    try {
      part = decodeURIComponent(encoded);
    } catch {
      throw problem();
    }
    if (!part || /[\/\\\u0000]/u.test(part)) throw problem();
    if (part === '.') continue;
    if (part === '..') {
      if (!path.length) throw problem();
      path.pop();
    } else {
      path.push(part);
    }
  }
  if (!path.length) throw problem();
  return path.join('/');
}

function chapterParagraphs(document: Document, path: string): Array<Array<CharacterData | string>> {
  const body = document.getElementsByTagNameNS(XHTML, 'body')[0];
  if (!body) throw new Error(`No XHTML body was found in ${path}.`);
  const paragraphs: Array<Array<CharacterData | string>> = [];
  let pieces: Array<CharacterData | string> = [];

  function endParagraph() {
    if (pieces.some(piece => paragraphValue(piece).trim())) paragraphs.push(pieces);
    pieces = [];
  }

  // Traverse iteratively so unusually deep chapter markup cannot exhaust the call stack.
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION, {
    acceptNode(node) {
      if (node instanceof Element && (
        node.namespaceURI !== XHTML || EXCLUDE.has(node.localName) || node.hasAttribute('hidden')
        || node.getAttribute('aria-hidden') === 'true'
      )) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const blockParents: Element[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    while (blockParents.length && !blockParents.at(-1)?.contains(node)) {
      blockParents.pop();
      endParagraph();
    }
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      pieces.push(node as CharacterData);
    } else if (node instanceof Element) {
      if (BLOCK.has(node.localName)) {
        endParagraph();
        blockParents.push(node);
      } else if (node.localName === 'br') {
        pieces.push(' ');
      }
    }
  }
  endParagraph();
  return paragraphs;
}

function paragraphValue(piece: CharacterData | string): string {
  return typeof piece === 'string' ? piece : piece.data;
}

async function withArchive<T>(file: Blob, signal: AbortSignal | undefined, use: (entries: Map<string, Entry>) => Promise<T>) {
  if (file.size > 64 * MIB) throw new Error('The EPUB exceeds 64 MiB.');
  const reader = new ZipReader(new BlobReader(file), { strictness: 'strict', useWebWorkers: false });
  try {
    const entries = new Map<string, Entry>();
    let entryCount = 0;
    let totalSize = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      signal?.throwIfAborted();
      totalSize += entry.uncompressedSize;
      if (++entryCount > 10_000 || totalSize > 256 * MIB) {
        throw new Error('The EPUB exceeds the archive size or entry limit.');
      }
      if (entry.encrypted) throw new Error('Encrypted EPUB files are unsupported.');
      const path = entry.directory ? entry.filename.replace(/\/$/u, '') : entry.filename;
      if (path.split('/').some(part => !part || part === '.' || part === '..') || /[\\\u0000]/u.test(path) || entries.has(path)) {
        throw new Error('The EPUB contains ambiguous archive paths.');
      }
      entries.set(path, entry);
    }
    return await use(entries);
  } finally {
    await reader.close();
  }
}

async function readPackage(entries: Map<string, Entry>) {
  function file(path: string): FileEntry | undefined {
    const entry = entries.get(path);
    return entry && !entry.directory ? entry : undefined;
  }
  const mimetype = await readText(file('mimetype'), 'mimetype', 64);
  if (mimetype !== 'application/epub+zip') throw new Error('The file is not an EPUB.');
  if (entries.has('META-INF/rights.xml')) throw new Error('Access-restricted EPUB files are unsupported.');
  const encryptionPath = 'META-INF/encryption.xml';
  if (entries.has(encryptionPath)) {
    const encryption = parseXml(await readText(file(encryptionPath), encryptionPath, MIB), 'encryption.xml');
    const methods = [...encryption.getElementsByTagNameNS('*', 'EncryptionMethod')];
    const fontAlgorithms = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
    if (!methods.length || methods.some(method => !fontAlgorithms.has(method.getAttribute('Algorithm') ?? ''))) {
      throw new Error('Access-restricted EPUB files are unsupported.');
    }
  }

  const container = parseXml(await readText(file('META-INF/container.xml'), 'container.xml', MIB), 'container.xml');
  const roots = container.getElementsByTagNameNS(OCF, 'rootfile');
  if (roots.length !== 1) throw new Error('The EPUB must have one package reading order.');
  const opfPath = packagePath(roots[0].getAttribute('full-path') ?? '');
  const packageDocument = parseXml(await readText(file(opfPath), opfPath, MIB), 'the EPUB package');
  if (packageDocument.documentElement.namespaceURI !== OPF || packageDocument.documentElement.localName !== 'package') {
    throw new Error('The EPUB package is invalid.');
  }
  const layout = [...packageDocument.getElementsByTagNameNS(OPF, 'meta')];
  if (layout.some(meta => meta.getAttribute('property') === 'rendition:layout'
      && meta.textContent?.trim() === 'pre-paginated')) throw new Error('Fixed-layout EPUB files are unsupported.');
  const manifest = packageDocument.getElementsByTagNameNS(OPF, 'manifest')[0];
  const spine = packageDocument.getElementsByTagNameNS(OPF, 'spine')[0];
  if (!manifest || !spine) throw new Error('The EPUB is missing its manifest or reading order.');
  const items = new Map<string, Element>();
  for (const item of manifest.getElementsByTagNameNS(OPF, 'item')) {
    const id = item.getAttribute('id') ?? '';
    if (!id || items.has(id)) throw new Error('The EPUB manifest has invalid or duplicate IDs.');
    items.set(id, item);
  }

  return { file, packageDocument, opfPath, items, spine };
}

export async function readEdition(file: Blob, signal?: AbortSignal): Promise<Edition> {
  return withArchive(file, signal, async entries => {
    const book = await readPackage(entries);
    let totalText = 0;
    const chapters: ChapterText[] = [];
    const read = new Set<string>();
    for (const reference of book.spine.getElementsByTagNameNS(OPF, 'itemref')) {
      signal?.throwIfAborted();
      const item = book.items.get(reference.getAttribute('idref') ?? '');
      if (!item) throw new Error('The EPUB reading order references a missing item.');
      if (item.getAttribute('media-type') !== 'application/xhtml+xml') {
        throw new Error('The EPUB reading order includes an unsupported non-XHTML chapter.');
      }
      const path = packagePath(item.getAttribute('href') ?? '', book.opfPath);
      if (read.has(path)) continue;
      read.add(path);
      const document = parseXml(await readText(book.file(path), path, 8 * MIB), path);
      const paragraphs = chapterParagraphs(document, path).map(pieces => pieces.map(paragraphValue).join(''));
      const title = document.getElementsByTagNameNS(XHTML, 'title')[0]?.textContent?.trim() || path;
      const chapter = { path, title, paragraphs };
      for (const paragraph of chapter.paragraphs) totalText += paragraph.length;
      if (totalText > 16 * MIB) throw new Error('The EPUB contains more text than can be reviewed.');
      chapters.push(chapter);
    }
    if (!totalText) throw new Error('The EPUB reading order contains no readable text.');
    const title = book.packageDocument.getElementsByTagNameNS(DC, 'title')[0]?.textContent?.trim() || 'Untitled EPUB';
    return { title, chapters };
  });
}

const COPY_UNSUPPORTED = 'This EPUB contains active content or remote resources. You can still download the review reports.';
const EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/iu;

function checkStyle(css: string) {
  for (const match of css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/(?:url\(\s*|@import\s+["'])(?:["'])?([^\s"')]+)/giu)) {
    if (EXTERNAL.test(match[1]) && !match[1].startsWith('data:')) throw new Error(COPY_UNSUPPORTED);
  }
}

function checkDocument(document: Document) {
  for (const element of document.getElementsByTagName('*')) {
    if (['script', 'iframe', 'embed', 'object', 'base'].includes(element.localName.toLowerCase())) throw new Error(COPY_UNSUPPORTED);
    if (element.localName === 'style') checkStyle(element.textContent ?? '');
    for (const attribute of element.attributes) {
      const { localName: name, value } = attribute;
      const url = value.replace(/[\t\r\n]/gu, '').trim();
      if (/^on/iu.test(name) || name === 'srcdoc' || name === 'srcset' || (name === 'base' && EXTERNAL.test(url))
          || (name === 'href' && /^javascript:/iu.test(url))) throw new Error(COPY_UNSUPPORTED);
      if (name === 'style') checkStyle(value);
      if (['src', 'poster', 'data', 'href'].includes(name) && element.localName !== 'a'
          && EXTERNAL.test(url) && !url.startsWith('data:')) throw new Error(COPY_UNSUPPORTED);
    }
  }
}

export async function createMarkedEdition(file: Blob, locations: readonly Location[], signal?: AbortSignal) {
  if (!locations.length) throw new Error('There are no selected passages to mark.');
  return withArchive(file, signal, async entries => {
    const book = await readPackage(entries);
    if (entries.has('META-INF/signatures.xml')) throw new Error('This EPUB has a digital signature. You can still download the review reports.');

    const targets = new Map<string, Map<number, MarkRange[]>>();
    for (const location of locations) {
      let chapter = targets.get(location.path);
      if (!chapter) targets.set(location.path, chapter = new Map());
      const marks = chapter.get(location.paragraph) ?? [];
      marks.push(location);
      chapter.set(location.paragraph, marks);
    }

    const updated = new Map<string, string>();
    const checked = new Set<string>();
    let totalSize = [...entries.values()].reduce((sum, entry) => sum + entry.uncompressedSize, 0);
    for (const item of book.items.values()) {
      signal?.throwIfAborted();
      const href = item.getAttribute('href') ?? '';
      const properties = item.getAttribute('properties')?.split(/\s+/u) ?? [];
      const type = item.getAttribute('media-type');
      if (EXTERNAL.test(href) || properties.some(value => value === 'scripted' || value === 'remote-resources')
          || /javascript|ecmascript/iu.test(type ?? '')) throw new Error(COPY_UNSUPPORTED);
      if (type !== 'application/xhtml+xml' && type !== 'image/svg+xml' && type !== 'text/css') continue;
      const path = packagePath(href, book.opfPath);
      if (checked.has(path)) continue;
      checked.add(path);
      const entry = book.file(path);
      if (!entry) throw new Error(`The EPUB is missing ${path}.`);
      const original = await readText(entry, path, 8 * MIB);
      if (type === 'text/css') {
        checkStyle(original);
        continue;
      }
      const document = parseXml(original, path);
      checkDocument(document);
      const chapter = targets.get(path);
      if (!chapter || type !== 'application/xhtml+xml') continue;
      const paragraphs = chapterParagraphs(document, path);
      for (const [paragraph, marks] of chapter) {
        if (!paragraphs[paragraph]) throw new Error('A selected paragraph could not be found in the EPUB.');
        markParagraph(paragraphs[paragraph], marks);
      }
      const contents = new XMLSerializer().serializeToString(document);
      const size = new TextEncoder().encode(contents).byteLength;
      if (size > 8 * MIB) throw new Error('A marked chapter exceeds 8 MiB.');
      totalSize += size - entry.uncompressedSize;
      updated.set(path, contents);
    }
    if (updated.size !== targets.size) throw new Error('A selected chapter could not be found in the EPUB.');
    if (totalSize > 256 * MIB) throw new Error('The marked EPUB exceeds the uncompressed size limit.');

    const writer = new ZipWriter(new BlobWriter('application/epub+zip'), { useWebWorkers: false });
    await writer.add('mimetype', new TextReader('application/epub+zip'), {
      level: 0, dataDescriptor: false, extendedTimestamp: false, zip64: false, signal,
    });
    for (const [path, entry] of entries) {
      signal?.throwIfAborted();
      if (path === 'mimetype') continue;
      const contents = updated.get(path);
      if (contents !== undefined) {
        await writer.add(entry.filename, new TextReader(contents), { signal });
      } else if (entry.directory) {
        await writer.add(entry.filename, undefined, { entry, signal });
      } else {
        const bytes = await entry.getData(new Uint8ArrayWriter(), { passThrough: true, useWebWorkers: false, signal });
        await writer.add(entry.filename, new Uint8ArrayReader(bytes), { entry, passThrough: true, signal });
      }
    }
    signal?.throwIfAborted();
    const copy = await writer.close();
    if (copy.size > 64 * MIB) throw new Error('The marked EPUB exceeds 64 MiB.');
    return copy;
  });
}
