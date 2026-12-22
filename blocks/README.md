# Blocks

A block is one kind of question: a list to triage, a choice, a draft. **Each block type is one folder**, and nothing outside it knows the type by name.

```
blocks/
  schemas.mjs        the list of types, for the CLI, server and browser
  views.js           the same list, for the browser: views and styles
  choice/
    schema.mjs       what the author may write, and what an answer looks like. Runs in Node and the browser.
    view.js          draws it and records the user's answer. Browser only.
    style.css        styles only this block uses
```

## Add your own

1. Copy the folder closest to what you want. `choice/` is the smallest.
2. Change `type` in `schema.mjs`. That is the name authors write: `` ```qsheet:<type> ``.
3. Add it to `schemas.mjs` and `views.js`. The second lists its view and its `style.css`.
4. `npm run check`. `test/m1-block-schemas.test.mjs` checks every type in `schemas.mjs` against the contract below, starting with yours.

To remove a type, delete its folder and those lines.

## `schema.mjs`

The default export is `defineBlock({ ... })` from `core/block.mjs`. `type`, `example`, `validate` and `initialAnswer` are required; `defineBlock` supplies the rest, for a block whose answer is one value with an optional `default`. It runs in Node and the browser, so don't import anything from `node:`.

| Member | What it does |
|---|---|
| `type` | The name after `qsheet:`. |
| `example` | The body of a small valid block. Tests use it; so can people reading the file. |
| `validate(block, check)` | Checks the author's YAML and fills in defaults, changing `block` in place. Report problems with the `check` helpers (`core/check.mjs`), which add the line number and the fix. `id` and true/false flags are already checked. |
| `initialAnswer(block)` | The answer before the user touches anything. Build fields with `answerField(value, default)` so attribution works. `type` is added for you. |
| `rawBody` | Optional. The field that receives the text below a `---` line, such as `'default'` for drafts. |
| `isValidValue(block, value)` | Whether a value is one this block could produce. Used on submitted answers, and to decide if an old one survives a revision. `null` means unanswered and is always valid. By default, any JSON up to 64 KB. `isPick` covers choosing from a list. |
| `isAnswered(block, answer)` | Whether a `required` block has been answered. By default, when its value isn't empty. |
| `acceptAnswer(block, answer)` | Checks a submitted answer and returns it with attribution recomputed. Throws `badRequest(...)` (`core/errors.mjs`) if it's malformed. Never trust what the browser says about who chose what. |
| `carryAnswer({ oldBlock, block, answer, fresh, revision })` | The answer to start a new revision with. `fresh` is its initial answer and `revision` the one `answer` is from. Use `carryField` for each field, or `carryValue` for the block's own. Keep anything else the user typed. |
| `signedParts(block)` | `[{ part, content }]` for parts that are reviewed one by one. Each `part` gets a `sig` computed from `content`, for `carryAnswer` to compare. The block itself always has one. |
| `fields(answer)` | The attributed fields inside an answer, for counting. Most blocks have one, the answer itself; triage has two per row. |
| `reviewedParts(answer)` | `{ [part id]: field }` when parts are flagged "needs review" one by one, as triage rows are. `null`, the default, when the whole answer is. |
| `imageRefs(block)` | `[{ get, set }]` for each image, so the store can copy local ones and point the block at the copies. |
| `summarize(id, answer, summary)` | Adds this block's lines to the Markdown summary the agent reads: `summary.answer(label, field, note)`, `summary.note(label, text)`, and `summary.code(value)` for a value in backticks. |

An unchanged question must keep its signature, or people are asked to check answers that are fine. Fields you add in `validate` are part of it; `default` and `rationale` are not.

## `view.js`

Export `mount(block, answer, ctx)` and return an element. It's called once; after that the view redraws itself. `answer` is the live answer: change it in place, then call `ctx.changed()` to save.

- `ctx.readonly`: draw it, but accept no input.
- `ctx.boot`: the page's data: `meta`, `document`, `rev`, `basePath`.
- `ctx.review`: which answers arrived flagged by a revision, so a reset can restore the flag.

Export `prepare(boot)` too if something asynchronous has to happen before the first draw.

Export `fillsPage(block)` returning true for a block that should take over the whole window when it is the only thing on the page, as a comparison matrix does.

`choice/view.js` shows the usual shape: draw everything once, then one `update()` that brings classes and labels in line with the answer. Redrawing less keeps focus where the user left it.

Use what's already there so a new block looks and behaves like the others:

| From | Use |
|---|---|
| `web/src/dom.js` | `el`, `button` |
| `web/src/answer-ui.js` | `blockSection`: the outer element. `pickOption` and `syncOption`: record a click on an option, and show how it stands. `textField`: a labelled one-line field. `reviewHint`: "Changed in this revision". `notAShortcut`: whether to ignore a key press. |
| `core/answers.mjs` | `setAnswer`, for answers that aren't a pick from options. Also set `answer.needs_review = false`; `pickOption` does both. |
| `web/src/markdown.js` | `renderInline`, `renderMarkdown` |
| `web/src/styles/tokens.css` | Color tokens |

There is no unmount. A listener on `document` or `window` has to remove itself once `section.isConnected` is false.

When a view outgrows one file, split it into files beside `view.js` and keep `view.js` as the place that puts them together. `triage/` and `gallery/` do this; each lists its files at the top of `view.js`. Pass what the parts share as one object rather than through module variables, because a page can hold several blocks of the same type.
