# Contributing to LeafRelink

Start with [the sample](examples/README.md) and the [local setup](README.md#quick-start). Node.js 24 and npm are sufficient for the core tests. The browser suite also needs a Playwright browser.

## Run the checks

```sh
npm ci
npm run build
npm test
npx playwright-core install chromium firefox
npm run test:browser
LEAFRELINK_ENGINE=firefox npm run test:browser
```

In PowerShell, set `$env:LEAFRELINK_ENGINE = 'firefox'` before the second browser run. When using an installed browser, set `LEAFRELINK_BROWSER` to its executable. Clear that override when switching engines.

## Reproduce a reading problem

Use invented text and a minimal pair of editions. For matching changes, record the expected status, number of candidates and selected chapter. Include an ambiguous or missing passage alongside a reliable match. For EPUB changes, reopen the copy and compare the original text, links and inline markup.

The sample generator in `src/sample.ts` produces the same inputs as **Try the sample**. After changing it, run `npm run sample` and commit the resulting files with the generator. Check `npm test` for drift.

## Submit a change

- Keep changes focused and document observable behavior in both README files.
- Update the English and Simplified Chinese messages in `src/i18n.ts` together.
- Use text nodes for imported content and keep books, notes and decisions in memory.
- Describe the checks you ran in the pull request. Use fictional data in screenshots and logs.
- For a security issue, follow [the private reporting process](SECURITY.md).

Contributions are distributed under the [MIT License](LICENSE). Include license notices for new distributed dependencies.
