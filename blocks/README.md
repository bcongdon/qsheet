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
4. `npm run check`.

To remove a type, delete its folder and those lines.

## `schema.mjs`

The default export is an object. Only `type`, `validate` and `initialAnswer` are required; `core/block.mjs` supplies the rest.

| Member | What it does |
|---|---|
| `type` | The name after `qsheet:`. |
| `rawBody` | Optional. The field that receives the text below a `---` line, such as `'default'` for drafts. |
| `validate(block, check)` | Checks the author's YAML and fills in defaults, changing `block` in place. Report problems with the `check` helpers (`core/check.mjs`), which add the line number and the fix. |
| `initialAnswer(block)` | The answer before the user touches anything. Build fields with `answerField(value, default)` so attribution works. |
| `isValidValue(block, value)` | Whether a value is one this block could produce. Used to decide if an old answer survives a revision. |
| `acceptAnswer(block, answer)` | Checks a submitted answer and returns it with attribution recomputed. Throws `badRequest(...)` if it's malformed. Never trust what the browser says about who chose what. |
| `carryAnswer({ oldBlock, block, answer, fresh, revision })` | The answer to start a new revision with. |
| `fields(answer)` | The attributed fields inside an answer. Most blocks have one, the answer itself; triage has two per row. Used for counts and "needs review". |
| `imageRefs(block)` | Optional. `[{ get, set }]` for each local image, so the store can copy it. |
| `summarize(id, answer, line)` | Optional. Adds this block's lines to the Markdown summary the agent reads. |

## `view.js`

Export `mount(block, answer, ctx)` and return an element. Change `answer` in place with the helpers in `core/answers.mjs` (`setAnswer`, `toggleMulti`), set `answer.needs_review = false` when the user answers, then call `ctx.changed()` to save.

- `ctx.readonly`: draw it, but accept no input.
- `ctx.boot`: the page's data: `meta`, `document`, `rev`, `basePath`.
- `ctx.review`: which answers arrived flagged by a revision, so a reset can restore the flag.

Export `prepare(boot)` too if something asynchronous has to happen before the first draw.

Use what's already there so a new block looks like the others: `el` and `button` (`web/src/dom.js`), `activeClass` and `reviewHint` (`web/src/answer-ui.js`), `renderInline` and `renderMarkdown` (`web/src/markdown.js`), and the color tokens in `web/src/styles/tokens.css`.
