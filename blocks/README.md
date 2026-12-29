# Blocks

A block is one kind of question: a list to triage, a choice, a draft. **Each block type is one folder**, and nothing outside it knows the type by name.

```
blocks/
  schemas.ts         the list of types, for the CLI, server and browser
  views.ts           the same list, for the browser: views and styles
  choice/
    schema.ts        what the author may write, and what an answer looks like. Runs in Node and the browser.
    view.ts          draws it and records the user's answer. Browser only.
    style.css        styles only this block uses
```

## Add your own

1. Copy the folder closest to what you want. `choice/` is the smallest.
2. Change `type` in `schema.ts`. That is the name authors write: `` ```qsheet:<type> ``.
3. Add it to `schemas.ts` and `views.ts`. The second lists its view and its `style.css`.
4. Test it in the same folder: `choice/choice.test.ts` shows how, with a page written in the test, and `test/block-page.ts` has helpers for one block. `test/block-schemas.test.ts` already checks every type against the contract below.
5. Tell authors about it: a section in `docs/pages.md`, a short one in `skills/qsheet/SKILL.md` so agents use it, and an example in `examples/every-state.md`.
6. `npm run check`, then commit `dist/` with the rest.

To remove a type, delete its folder and those lines.

## `schema.ts`

Export the type of your question (it extends `Block`) and of its answer. For an answer that is one value, that is `ValueAnswer<...>`; anything else extends `Answer`.

The default export is `defineBlock<YourBlock, YourAnswer>({ ... })` from `core/block.ts`. `type`, `example`, `validate` and `initialAnswer` are required; `defineBlock` supplies the rest, for a block whose answer is one value with an optional `default`. For any other answer the compiler asks for the members it can't supply. It runs in Node and the browser, so don't import anything from `node:`.

| Member | What it does |
|---|---|
| `type` | The name after `qsheet:`. |
| `example` | The body of a small valid block. Tests use it; so can people reading the file. |
| `validate(block, check)` | Checks the author's YAML and fills in defaults, changing `block` in place. Report problems with the `check` helpers (`core/check.ts`), which add the line number and the fix. `id` and true/false flags are already checked. `check.defaultWithin` only checks that each value is allowed, not that a list is complete or free of repeats. |
| `initialAnswer(block)` | The answer before the user touches anything. Build fields with `answerField(value, default)` so attribution works. `type` is added for you. |
| `rawBody` | Optional. The field that receives the text below a `---` line, such as `'default'` for drafts. |
| `isValidValue(block, value)` | Whether a value is one this block could produce. Used on submitted answers, and to decide if an old one survives a revision. `null` means unanswered and is always valid. By default, any JSON up to 64 KB. `isPick` covers choosing from a list. |
| `isAnswered(block, answer)` | Whether a `required` block has been answered. By default, when its value isn't empty. |
| `acceptAnswer(block, answer)` | Checks a submitted answer and returns it with attribution recomputed. Throws `badRequest(...)` (`core/errors.ts`) if it's malformed. Never trust what the browser says about who chose what. |
| `carryAnswer({ oldBlock, block, answer, fresh, revision })` | The answer to start a new revision with. `fresh` is its initial answer and `revision` the one `answer` is from. Use `carryField` for each field, or `carryValue` for the block's own. Keep anything else the user typed. |
| `signedParts(block)` | `[{ part, content }]` for parts that are reviewed one by one. Each `part` gets a `sig` computed from `content`, for `carryAnswer` to compare. The block itself always has one. |
| `fields(answer)` | The attributed fields inside an answer, for counting. Most blocks have one, the answer itself; triage has two per row. |
| `reviewedParts(answer)` | `{ [part id]: field }` when parts are flagged "needs review" one by one, as triage rows are. `null`, the default, when the whole answer is. |
| `imageRefs(block)` | `[{ get, set }]` for each image, so the store can copy local ones and point the block at the copies. |
| `summarize(id, answer, summary)` | Adds this block's lines to the Markdown summary the agent reads: `summary.answer(label, field, note)`, `summary.note(label, text)`, and `summary.code(value)` for a value in backticks. |

An unchanged question must keep its signature, or people are asked to check answers that are fine. Fields you add in `validate` are part of it; `default` and `rationale` are not.

## `view.ts`

Export `mount(block, answer, ctx)` and return an element. `ctx` is a `ViewContext` (`web/src/types.ts`). It's called once; after that the view redraws itself. `answer` is the live answer: change it in place, then call `ctx.changed()` to save.

- `ctx.readonly`: draw it, but accept no input.
- `ctx.boot`: the page's data: `meta`, `document`, `rev`, `basePath`.
- `ctx.review[block.id]`: `true` if this answer arrived flagged by a revision, or `{ rows: { [part id]: true } }` for blocks with `reviewedParts`. The page's own Reset draws every block again from fresh answers. A Reset button inside a block has to put back `initialAnswer`'s fields and this flag itself; see `triage/filters.ts`.

Export `prepare(boot)` too if something asynchronous has to happen before the first draw.

The page adds an "Add note" link under every question and keeps the text as `note` on the answer, so a block has nothing to do for it, and `acceptAnswer` never sees it. Export `questionNote` with other words for the link if "Add note" could be about one part of the block, or `false` if the block has its own place for a note on the whole question.

Export `fillsPage(block)` returning true for a block that should take over the whole window when it is the only thing on the page, as a comparison matrix does.

`choice/view.ts` shows the usual shape: draw everything once, then one `update()` that brings classes and labels in line with the answer. Redrawing less keeps focus where the user left it.

Use what's already there so a new block looks and behaves like the others:

| From | Use |
|---|---|
| `web/src/dom.ts` | `el`, `button` |
| `web/src/answer-ui.ts` | `growingField`: a text field as tall as its text. `answerFoot` and `resetAnswer`: the Keep and Reset line under a question answered in place. `blockSection`: the outer element, as wide as prose and with the shared marks in the margin. Pass `{ wide: true }` for the full column, `{ marksParts: true }` if parts carry their own marks. Toggle `is-overridden` on it when the user changes the answer. `pickOption` and `syncOption`: record a click on an option, and show how it stands. `textField`: a labelled one-line field. `reviewHint`: "Changed in this revision". `notAShortcut`: whether to ignore a key press. |
| `core/answers.ts` | `setAnswer`, for answers that aren't a pick from options. Also set `answer.needs_review = false`; `pickOption` does both. `isModified`: whether to show the "you changed this" mark. |
| `web/src/ordered-list.ts` | `orderedList`: numbered rows the user can drag or move with the keyboard |
| `web/src/row-note.ts`, `web/src/row-shortcuts.ts` | The "Add note" field on a row, and the keys for a list of rows |
| `core/action-rows.ts` | `actionRows`: the answer members for a list whose rows each take an action and a note |
| `core/order.ts` | `insertMissing`: fits the user's order to a list the agent added to |
| `web/src/markdown.ts` | `renderInline`, `renderMarkdown` |
| `web/src/styles/tokens.css` | Color tokens |

If the question is required and unanswered on submit, the page focuses the block's first enabled `input`, `button` or `textarea`.

There is no unmount. A listener on `document` or `window` has to remove itself once `section.isConnected` is false.

When a view outgrows one file, split it into files beside `view.ts` and keep `view.ts` as the place that puts them together. `triage/`, `gallery/` and `fields/` do this; each lists its files at the top of `view.ts`. Pass what the parts share as one object rather than through module variables, because a page can hold several blocks of the same type.
