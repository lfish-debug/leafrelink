import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js';
import type { ChapterText } from './matching.ts';

const MIB = 1024 * 1024;
const OCF = 'urn:oasis:names:tc:opendocument:xmlns:container';
const OPF = 'http://www.idpf.org/2007/opf';
const DC = 'http://purl.org/dc/elements/1.1/';
const XHTML = 'http://www.w3.org/1999/xhtml';
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dt', 'figcaption',
  'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'p',
  'pre', 'section', 'td', 'th']);
const EXCLUDE = new Set(['audio', 'canvas', 'iframe', 'nav', 'object', 'script', 'style', 'template', 'video']);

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

function chapterText(document: Document, path: string): ChapterText {
  const body = document.getElementsByTagNameNS(XHTML, 'body')[0];
  if (!body) throw new Error(`No XHTML body was found in ${path}.`);
  const paragraphs: string[] = [];
  let pieces: string[] = [];

  function endParagraph() {
    const paragraph = pieces.join('');
    if (paragraph.trim()) paragraphs.push(paragraph);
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
      pieces.push(node.nodeValue ?? '');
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
  const title = document.getElementsByTagNameNS(XHTML, 'title')[0]?.textContent?.trim() || path;
  return { path, title, paragraphs };
}

export async function readEdition(file: Blob, signal?: AbortSignal): Promise<Edition> {
  if (file.size > 64 * MIB) throw new Error('The EPUB exceeds 64 MiB.');
  const reader = new ZipReader(new BlobReader(file), { strictness: 'strict', useWebWorkers: false });
  try {
    const files = new Map<string, FileEntry>();
    let entryCount = 0;
    let totalSize = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      signal?.throwIfAborted();
      totalSize += entry.uncompressedSize;
      if (++entryCount > 10_000 || totalSize > 256 * MIB) {
        throw new Error('The EPUB exceeds the archive size or entry limit.');
      }
      if (entry.encrypted) throw new Error('Encrypted EPUB files are unsupported.');
      if (!entry.directory) {
        if (entry.filename.includes('\\') || files.has(entry.filename)) {
          throw new Error('The EPUB contains ambiguous archive paths.');
        }
        files.set(entry.filename, entry);
      }
    }

    const mimetype = await readText(files.get('mimetype'), 'mimetype', 64);
    if (mimetype !== 'application/epub+zip') throw new Error('The file is not an EPUB.');
    if (files.has('META-INF/rights.xml')) throw new Error('Access-restricted EPUB files are unsupported.');
    const encryptionPath = 'META-INF/encryption.xml';
    if (files.has(encryptionPath)) {
      const encryption = parseXml(await readText(files.get(encryptionPath), encryptionPath, MIB), 'encryption.xml');
      const methods = [...encryption.getElementsByTagNameNS('*', 'EncryptionMethod')];
      const fontAlgorithms = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
      if (!methods.length || methods.some(method => !fontAlgorithms.has(method.getAttribute('Algorithm') ?? ''))) {
        throw new Error('Access-restricted EPUB files are unsupported.');
      }
    }

    const container = parseXml(await readText(files.get('META-INF/container.xml'), 'container.xml', MIB), 'container.xml');
    const roots = container.getElementsByTagNameNS(OCF, 'rootfile');
    if (roots.length !== 1) throw new Error('The EPUB must have one package reading order.');
    const opfPath = packagePath(roots[0].getAttribute('full-path') ?? '');
    const packageDocument = parseXml(await readText(files.get(opfPath), opfPath, MIB), 'the EPUB package');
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

    let totalText = 0;
    const chapters: ChapterText[] = [];
    const read = new Set<string>();
    for (const reference of spine.getElementsByTagNameNS(OPF, 'itemref')) {
      signal?.throwIfAborted();
      const item = items.get(reference.getAttribute('idref') ?? '');
      if (!item) throw new Error('The EPUB reading order references a missing item.');
      if (item.getAttribute('media-type') !== 'application/xhtml+xml') {
        throw new Error('The EPUB reading order includes an unsupported non-XHTML chapter.');
      }
      const path = packagePath(item.getAttribute('href') ?? '', opfPath);
      if (read.has(path)) continue;
      read.add(path);
      const chapter = chapterText(parseXml(await readText(files.get(path), path, 8 * MIB), path), path);
      for (const paragraph of chapter.paragraphs) totalText += paragraph.length;
      if (totalText > 16 * MIB) throw new Error('The EPUB contains more text than can be reviewed.');
      chapters.push(chapter);
    }
    if (!totalText) throw new Error('The EPUB reading order contains no readable text.');
    const title = packageDocument.getElementsByTagNameNS(DC, 'title')[0]?.textContent?.trim() || 'Untitled EPUB';
    return { title, chapters };
  } finally {
    await reader.close();
  }
}
