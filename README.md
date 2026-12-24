# LeafRelink

[简体中文](README.zh-CN.md)

Review and carry your highlights from one EPUB edition to another, entirely in your browser. LeafRelink shows the old passage alongside the revised edition so you can see which highlights moved, which need a decision, and which are missing.

## Quick start

From the project folder, with Node.js 24 and npm installed:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`, and choose **Try the sample**. The sample compares two short editions and finds two reliable matches, one repeated passage that needs review, and one removed passage. Select the repeated passage, compare its two candidate locations, then confirm the one after the bell.

Choose **Marked EPUB copy** to download a copy of the revised edition with the three selected passages highlighted. **HTML report** records all four results, including the removed passage.

Use the [example files](examples/README.md) to try the same comparison through the three file inputs.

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

## License

LeafRelink uses the [MIT License](LICENSE). The static build includes the [ZIP.js license and copyright notices](THIRD-PARTY-NOTICES.txt).
