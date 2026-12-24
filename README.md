# <img src="public/leafrelink.png" width="40" alt=""> LeafRelink

[![MIT License](docs/media/mit.png)](LICENSE) [![Node.js 24](docs/media/node.png)](package.json) [![CI](https://github.com/lfish-debug/leafrelink/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lfish-debug/leafrelink/actions/workflows/ci.yml)

**Find your highlights in a revised EPUB and check each match before saving a marked copy.** Everything runs in your browser.

[Try LeafRelink online](https://lfish-debug.github.io/leafrelink/) · [Quick start](#quick-start) · [Download sample files](examples/README.md) · [简体中文](README.zh-CN.md)

[![Two candidate locations for a highlight, with the old and revised passages side by side](docs/media/review.png)](docs/media/review.gif)

[Watch the 12-second demo](docs/media/review.gif) · [See the confirmed result and download options](docs/media/export.png)

## Quick start

Open the [online demo](https://lfish-debug.github.io/leafrelink/) and choose **Try the sample**. For a local copy, run the following commands.

From the project folder, with Node.js 24 and npm installed:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`, and choose **Try the sample**. The sample compares two short editions and finds two reliable matches, one repeated passage that needs review, and one removed passage. Select the repeated passage, compare its two candidate locations, then confirm the one after the bell.

Choose **Marked EPUB copy** to download a copy of the revised edition with the three selected passages highlighted. **HTML report** records all four results, including the removed passage.

Use the [example files](examples/README.md) to try the same comparison through the three file inputs.

## When to use LeafRelink

You have a corrected edition of a book and a set of highlights from the earlier one. LeafRelink shows the original context, lists candidate passages in the revision and keeps missing entries in the report. In the sample, the sentence about the lantern appears twice. The note about the bell identifies the second location.

[Calibre](https://manual.calibre-ebook.com/viewer.html) stores highlights and notes with EPUBs. [Foliate](https://github.com/johnfactotum/foliate) and [Thorium Reader](https://github.com/edrlab/thorium-reader) provide reading and annotation tools. LeafRelink focuses on reviewing a specific pair of editions and producing a separate copy and an audit trail.

## Compare your own books

1. In KOReader, open the previous edition. Open **Export highlights** or **Export highlights and notes** (the label varies by version). Under **Choose formats and services**, enable JSON. Select **Export all notes in current book** or **Export from current book**.
2. Select the previous EPUB, the revised EPUB, and the exported single-book JSON in LeafRelink. Choose **Compare editions**.
3. Review the comparison. Confirm a candidate to include it, or skip a highlight to leave it out of the marked copy. You can reset any manual decision.
4. Download the marked EPUB and any reports you want to keep. Refreshing the page clears the current comparison.

| Download | Contents |
| --- | --- |
| Marked EPUB copy | Reliable and confirmed selections displayed as highlights within the text of a separate copy of the revised book. |
| HTML report | A standalone review with decisions, excerpts, and notes, in the chosen interface language. |
| Review JSON | Versioned review records with decisions, match evidence, and notes for use in other tools. |
| Counts-only JSON | Totals by status, without book names, paths, excerpts, or notes. |

LeafRelink reads **reflowable, readable EPUBs** and a single book's highlights. Text matching tolerates Unicode composition and white-space differences. Rewritten passages can remain unmatched. Protected or fixed-layout books are unsupported. Signed EPUBs and books with detected active content or remote resources can still yield review reports when readable. They cannot produce a marked copy.

Files and comparisons are processed in memory on your device. LeafRelink stores your language and theme selection in browser storage. The full reports contain excerpts and notes, so use the counts-only JSON when you want to share results without quoting your books.

## How matching works

1. [The EPUB reader](src/epub.ts) uses ZIP.js to read the package and follow the spine. [The JSON importer](src/annotations.ts) extracts each passage and its optional note and chapter.
2. [A Web Worker](src/match-worker.ts) searches normalized text within paragraphs. A reliable match needs a unique occurrence in each edition, at least 12 letters or digits and matching context. Repeated or short passages need review.
3. [The mark writer](src/mark.ts) maps selected passages back to XHTML text nodes. Overlapping selections share a mark, while [the report](src/report.ts) retains each decision.

## FAQ

**Can I use my own list of passages?** Save a UTF-8 JSON file with this structure. Each entry may also have a `note` and a `chapter`.

```json
{
  "format": "leafrelink-highlights",
  "version": 1,
  "entries": [{ "text": "The tide ledger belongs beside the west window." }]
}
```

**Why is a highlight missing?** The revised edition may have removed or rewritten the passage. Check the source edition and the exact wording. A selection spanning multiple paragraphs may also need to be split.

**Where are the marks saved?** The copy contains styled text in the book itself. Keep the report for notes and decisions. Reader themes can affect how the marks appear.

**What are the file limits?** Each EPUB can be up to 64 MiB compressed and 256 MiB unpacked, with up to 10,000 entries, 8 MiB per chapter and 16 MiB of extracted text. The highlights file can contain up to 2,000 entries within 4 MiB.

## Compatibility

The KOReader 2026.07.1 JSON exporter produced the test input using simulated reader services. Testing on a physical device is pending. The sample editions and marked copy passed EPUBCheck 5.4.0. SumatraPDF 3.6.1 opened the copy and MuPDF 1.28.6 rendered the three highlights. Both reported an EPUB version warning, and SumatraPDF also logged a read warning.

## Build and test

```sh
npm run build
npm test
```

The build checks TypeScript and puts the static site in `dist/`. You can serve that directory from a static web host or run `npm exec vite -- preview` locally from the project folder.

Run the browser tests after building. To download the Chromium version supplied by Playwright and use it for testing:

```sh
npx playwright-core install chromium
npm run test:browser
```

For Firefox, run `npx playwright-core install firefox` and set `LEAFRELINK_ENGINE=firefox` in your shell before running `npm run test:browser`.

To use an existing Chromium-based browser, set `LEAFRELINK_BROWSER` to its executable path before running `npm run test:browser`. For example, in PowerShell:

```powershell
$env:LEAFRELINK_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
```

The browser tests run the sample, review decisions, download and inspect the files, and exercise invalid inputs and language switching. EPUB parsing and writing use ZIP.js, and the passage comparison runs in a Web Worker.

## Contributing

See [the contribution guide](CONTRIBUTING.md), [change history](CHANGELOG.md) and [security policy](SECURITY.md).

## Roadmap

Validate device exports from additional KOReader versions, check mark visibility in more desktop readers and investigate a portable way to restore review decisions across sessions.

## License

LeafRelink uses the [MIT License](LICENSE). The static build includes the [ZIP.js license and copyright notices](THIRD-PARTY-NOTICES.txt).
