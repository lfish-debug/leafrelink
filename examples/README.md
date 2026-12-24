# A Field Guide to the Ferry

These fictional books and notes are the inputs used by **Try the sample**. To test the file picker, select the [previous edition](ferry-previous.epub), [revised edition](ferry-revised.epub) and [highlights](ferry-highlights.json) in that order.

| Passage | Expected result |
| --- | --- |
| The tide ledger | Reliable match in The Crossing |
| The lantern | Two candidates. Choose The Crossing, where the deckhand lifts the rope after the bell. |
| The ferryman | Missing from the revised edition |
| The current | Reliable match across italic text and a decomposed accent |

After confirming the second lantern candidate, the marked EPUB should show three highlighted passages in The Crossing. The HTML report should include all four entries.

Run `npm run sample` to regenerate the files from [the sample generator](../src/sample.ts).
