import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

const kept = 'The tide ledger belongs beside the west window.';
const repeated = 'The lantern marks the beginning of the crossing.';
const removed = 'Every spring the ferryman repaints the iron gate.';
const inline = 'The current turns beneath the stone bridge near the café.';
const title = 'A Field Guide to the Ferry';
const container = '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
  + '<rootfiles><rootfile full-path="book/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';

async function sampleBook(revised: boolean): Promise<File> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    extendedTimestamp: false,
    // Keep the ZIP timestamps stable across regenerations of the sample.
    lastModDate: new Date(2026, 11, 1),
  });
  const chapters = revised ? [
    { file: 'south-bank.xhtml', title: 'South Bank', body: `<p>Before dawn, travelers wait in pairs. ${repeated}</p>` },
    { file: 'crossing.xhtml', title: 'The Crossing', body: `<p>${kept}</p><p>After the bell, the deckhand lifts the rope. ${repeated}</p><p>The current turns <em>beneath the stone</em> bridge near the cafe\u0301.</p>` },
  ] : [
    { file: 'river.xhtml', title: 'The River', body: `<p>${kept}</p><p>The current turns <em>beneath the stone</em> bridge near the café.</p>` },
    { file: 'departure.xhtml', title: 'Departure', body: `<p>After the bell, the deckhand lifts the rope. ${repeated}</p><p>${removed}</p>` },
  ];
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0, dataDescriptor: false });
  await writer.add('META-INF/container.xml', new TextReader(container));
  const manifest = chapters.map(({ file }, index) =>
    `<item id="c${index}" href="${file}" media-type="application/xhtml+xml"/>`).join('');
  const spine = chapters.map((_, index) => `<itemref idref="c${index}"/>`).join('');
  const navigation = chapters.map(chapter => `<li><a href="${chapter.file}">${chapter.title}</a></li>`).join('');
  const packageXml = `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">urn:leafrelink:sample:${revised ? 2 : 1}</dc:identifier>
    <dc:title>${title}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-01T00:00:00Z</meta></metadata>
    <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${manifest}</manifest>
    <spine>${spine}</spine></package>`;
  await writer.add('book/package.opf', new TextReader(packageXml));
  await writer.add('book/nav.xhtml', new TextReader(`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
    <head><title>Contents</title></head><body><nav epub:type="toc"><ol>${navigation}</ol></nav></body></html>`));
  for (const chapter of chapters) {
    await writer.add(`book/${chapter.file}`, new TextReader(`<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
      <head><title>${chapter.title}</title></head><body><h1>${chapter.title}</h1>${chapter.body}</body></html>`));
  }
  const bytes = await writer.close();
  return new File([bytes], revised ? 'ferry-revised.epub' : 'ferry-previous.epub', { type: 'application/epub+zip' });
}

export async function loadSample(): Promise<[File, File, File]> {
  const [previous, revised] = await Promise.all([sampleBook(false), sampleBook(true)]);
  const highlights = {
    title,
    entries: [
      { text: kept, chapter: 'The River', note: 'Keep this reference after the revision.' },
      { text: repeated, chapter: 'Departure', note: 'I meant the passage after the bell.' },
      { text: removed, chapter: 'Departure' },
      { text: inline, chapter: 'The River' },
    ],
  };
  return [previous, revised, new File([JSON.stringify(highlights)], 'ferry-highlights.json', { type: 'application/json' })];
}
