# Pages and responses

What an agent writes, and what it reads back. Commands, storage and the HTTP API are in [reference.md](reference.md).

A page is a UTF-8 Markdown file: optional frontmatter, prose, and questions in fenced blocks named `qsheet:<type>`. `create` and `update` check it first. A mistake is reported with its line number and a fix, and nothing is published.

## Frontmatter

YAML between two `---` lines, starting on line 1. Every field is optional, and unknown fields are ignored.

| Field | Default | Meaning |
|---|---|---|
| `title` | the first heading, else `Untitled` | Shown at the top of the page and in the Inbox. A heading with the same text isn't drawn twice. |
| `session` | | Any text that groups related pages. `Next canvas` prefers the same session. |
| `harness` | | Which agent wrote the page. Shown in the lists, and the Inbox can filter by it. |
| `summary` | the first question's `prompt` or `title` | One line under the title in the Inbox. |
| `tags` | `[]` | A list of strings, or one string with commas. The Inbox text filter matches them. |
| `mode` | `interactive` | `report` is for documents that only need comments: the button reads `Done` or `Send N annotations` instead of `Submit`. |
| `allow_general_note` | `true` | `false` removes the "General note" box at the end. |
| `id` | | Your own name for the page, returned as `slug`. The page still gets a generated ID. |

A revision keeps the old title, session, harness, summary, tags and mode where the new file leaves them out.

## Prose

GitHub-flavored Markdown, plus:

- **Callouts:** `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`.
- **Diagrams:** `mermaid`, and `dot` or `graphviz`, as fenced code.
- **Math:** `$inline$` and `$$display$$`, drawn by KaTeX. An inline formula can't start or end with a space or have a digit right after it, so "$5 and $10" stays text. `\$` is always a plain dollar sign.
- **Footnotes:** `[^id]`, with a one-line definition anywhere in the file.
- **Code:** highlighted for `js`, `css`, `html` and close relatives. Other languages are shown plain.
- **Images:** local files, relative to the Markdown file, or `data:` URIs. Local images are copied into the store when you publish, and a missing one is an error. Images on other sites are blocked by the page's security policy.
- **HTML and SVG:** used as written, unless [safe HTML](reference.md#security) is on.

Prose is cut at blank lines and each piece is rendered alone. A table, HTML element or nested list with a blank line inside it breaks, and a `[ref]: url` link definition only works in its own piece. Fenced code stays whole; the first word after the fence is its language, and anything after that is ignored.

Every piece can be annotated, and gets an ID from its headings, kind and position, such as `rollout-plan/p1` or `rollout-plan/mermaid-1`. Put `<!-- anchor: freeze -->` before a piece to choose its ID yourself.

## Blocks

Every block needs an `id`, unique on the page, made of letters, digits, `.`, `_` and `-`. IDs of rows and variants, and the `value` of options and actions, must be strings, so quote numbers. **Keep IDs stable across revisions:** answers are matched by them.

`default` is the agent's suggestion. It must be one of the allowed values, or a list of them where several can be picked. Every block takes `required`. Submitting while a required one is unanswered (for triage, while any row is) scrolls to it and offers `Submit anyway`, so responses can still have gaps. Only single `choice` blocks are required by default.

Draft, html and diff blocks can hold raw text below a line with only `---`. If that text contains a code fence, use four backticks for the outer one. (`galley:` in place of `qsheet:` still works, for old pages.)

### choice

One question with a few options.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | The question, as plain text. |
| `options` | list, required | | Each has `value` and `label` (required), and `description`. |
| `mode` | `single`, `multi` | `single` | |
| `layout` | `list`, `chips` | `list` | `chips` puts short options on one line. |
| `default` | value or list | | |
| `rationale` | string | | A line under the prompt. |
| `allow_other` | boolean | `false` | Adds "Other" with a text field. Its value is `other`, so don't use that for an option. |
| `other_placeholder` | string | `Describe another option...` | |

````markdown
```qsheet:choice
id: rollout
prompt: "How should this roll out?"
default: canary
rationale: "A canary catches token problems before everyone is on it."
allow_other: true
options:
  - { value: canary, label: "10% for two hours", description: "Then everyone, if errors stay under 0.1%" }
  - { value: all, label: "Everyone now" }
```
````

### triage

The same few actions for each of many rows.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `actions` | list, required | | Strings, or `{ value, label, key }`. `key` is a one-character shortcut. Avoid `j`, `k`, `n` and `r`, which are taken. |
| `rows` | list, required | | See below. |
| `title` | string | | Heading above the rows. |
| `columns` | list | one per cell key | `{ key, label, type }`. `type` is `text` (default), `markdown`, `link`, `badge`, `number` or `code`. |
| `layout` | `list`, `table`, `matrix` | `list` | `table` has real columns. `matrix` also gives each action a column. |
| `selection` | `single`, `multi` | `single` | `multi` allows several actions per row. |
| `allow_notes` | boolean | `true` | A note field on each row. |
| `note_placeholder` | string | `Add note...` | Rows can set their own. |

| Row field | Type | Meaning |
|---|---|---|
| `id` | string, required | Unique in the block. |
| `cells` | mapping, required | Column key to text or number. `text` and `markdown` cells take inline Markdown. A `link` cell is a bare URL. |
| `default` | action or list | |
| `rationale` | string | Opens from a link on the row. |
| `detail` | string | A second line of inline Markdown. |
| `group` | string | Rows with the same group sit under one subheading. |
| `options` | mapping | Action to inline Markdown, shown in that action's cell in the `matrix` layout. |
| `disabled` | boolean | Shows the row but takes no answer. |

The `list` layout shows every cell, with the first one and `summary` on the row's title line. `table` and `matrix` show only the cells that have a column.

````markdown
```qsheet:triage
id: prs
title: Open PRs
columns:
  - { key: pr, label: PR, type: markdown }
  - { key: summary, label: Summary }
actions: [{ value: merge, label: Merge, key: m }, { value: hold, label: Hold }]
rows:
  - id: pr-412
    cells: { pr: "[#412](https://example.com/412)", summary: "Rotate refresh tokens" }
    default: merge
    rationale: "Tests pass and the change stays inside AuthService."
  - id: pr-418
    group: Blocked
    cells: { pr: "[#418](https://example.com/418)", summary: "Switch signing to EdDSA" }
    detail: "Clients older than v4.2 can't verify the new signatures."
```
````

````markdown
```qsheet:triage
id: chores
layout: matrix
actions: [tonight, monday]
rows:
  - { id: backup, cells: { task: "Run the backup" }, options: { tonight: "Before 9pm", monday: "First thing" }, default: tonight }
  - { id: rotate, cells: { task: "Rotate the keys" } }
```
````

### draft

Text the user can edit, with Preview and Diff tabs.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `label` | string, required | | Heading. |
| `default` | string | empty | The text. Usually written below `---` instead. |
| `format` | `plain`, `markdown` | `plain` | `markdown` adds formatting buttons. |
| `rows` | number | `6` | Height of the editor in lines. |
| `placeholder` | string | | |
| `rationale` | string | | A line under the label. |
| `copy_button` | boolean | `true` | |

````markdown
```qsheet:draft
id: announcement
label: "Message for #releases"
format: markdown
---
Shipping **#412** tonight behind a 10% canary. #418 is on hold.
```
````

### gallery

Compare images and pick one. Without `rows` it is a grid with one image per variant. With `rows` it is a matrix of variants by screens.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `variants` | list, required | | See below. |
| `rows` | list | | The screens: `id` and `label` (required), and `description`. |
| `prompt` | string | `Compare variants` | |
| `mode` | `single`, `multi` | `single` | |
| `default` | variant ID or list | | Hidden while the gallery is blind. |
| `columns` | number | up to 3 | Grid only. |
| `default_axis` | `variants_as_columns`, `screens_as_columns` | `variants_as_columns` | Matrix only. |
| `density` | `compact`, `medium`, `large` | `medium` | Matrix only. Thumbnail size. |
| `blind` | boolean | `false` | Shuffles the variants and names them Option A, B, C. |
| `allow_unblind` | boolean | `false` | Lets the user switch blind labels on and off. Without it a blind gallery stays blind. |
| `rationale` | string | | A line under the prompt. |
| `allow_variant_notes`, `allow_overall_note` | boolean | `true` | |
| `allow_cell_notes` | boolean | `true` with `rows`, else `false` | Notes on single images. |

| Variant field | Meaning |
|---|---|
| `id`, `label` | Required. Don't use `:` in variant or row IDs; it separates them in the response. |
| `src` | Required without `rows`: the image's path. |
| `images` | Required with `rows`: row ID to image path. A row left out shows "Not captured". |
| `subtitle` | A line under the label. |
| `caption`, `meta` | Grid only. A line of text, and a mapping shown as `key: value`. |

A blind gallery hides `subtitle`, `caption` and `meta` too. File names are still in the page's source.

````markdown
```qsheet:gallery
id: header
prompt: "Which header?"
variants:
  - { id: a, label: "Minimal", src: "./shots/a.png", caption: "Type only" }
  - { id: b, label: "Illustrated", src: "./shots/b.png" }
```
````

````markdown
```qsheet:gallery
id: redesign
prompt: "Which direction for settings?"
blind: true
rows:
  - { id: home, label: Home }
  - { id: mobile, label: Mobile, description: "390px wide" }
variants:
  - { id: cards, label: "Soft cards", images: { home: "./shots/cards-home.png", mobile: "./shots/cards-mobile.png" } }
  - { id: rail, label: "Split rail", images: { home: "./shots/rail-home.png" } }
```
````

### rank

A short list to put in order of priority.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | The question, as plain text. |
| `items` | list, required | | Each has `id` and `label` (required), and `description`. |
| `default` | list of item IDs | | Your suggested order, most important first. It must name every item once. Without it the items are shown as listed, and the answer is `null` until the user moves one or keeps the order. |
| `rationale` | string | | A line under the prompt. |

````markdown
```qsheet:rank
id: priorities
prompt: "What should we fix first?"
default: [search, login, export]
rationale: "Search affects everyone; the export has a workaround."
items:
  - { id: login, label: "Login timeouts", description: "About 2% of sign-ins" }
  - { id: search, label: "Slow search" }
  - { id: export, label: "Broken CSV export" }
```
````

### fields

Several short answers at once.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | Heading. |
| `fields` | list, required | | See below. |
| `rationale` | string | | A line under the prompt. |

| Field of a field | Type | Meaning |
|---|---|---|
| `id`, `label` | string, required | |
| `type` | `text`, `number`, `date`, `boolean` | `text` if left out. `boolean` is a Yes and a No. |
| `default` | of that type | Your suggestion. Dates are `YYYY-MM-DD`. |
| `description`, `placeholder` | string | A line under the label, and grey text in an empty field. |
| `unit` | string | Shown at the end of a number. |
| `optional` | boolean | With `required` on the block, this field may stay empty. |

````markdown
```qsheet:fields
id: booking
prompt: "A few details for the booking"
fields:
  - { id: size, label: "Party size", type: number, unit: people, default: 4 }
  - { id: date, label: Date, type: date, default: 2027-01-15 }
  - { id: name, label: "Name for the table" }
  - { id: outdoors, label: "Outdoors is fine", type: boolean }
```
````

### steps

A plan to edit: the user can reword, move, remove and add steps.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | Heading. |
| `steps` | list, required | | Your plan, in order. Each has `id` and `text` (required), one line of plain text, and `description`. |
| `allow_add` | boolean | `true` | `false` takes away "Add a step". |
| `rationale` | string | | A line under the prompt. |

There is no `default`: the steps are the suggestion.

````markdown
```qsheet:steps
id: migration
prompt: "My plan for the migration"
rationale: "I'll do what is left, in this order."
steps:
  - { id: backup, text: "Back up the orders table", description: "About 20 minutes" }
  - { id: column, text: "Add the new column, empty" }
  - { id: copy, text: "Copy the values over in batches" }
```
````

### compare

Pick between pieces of text, side by side, and edit the one you pick.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | The question, as plain text. |
| `options` | list, required | | Each has `value`, `label` and `text` (required), and `description`. |
| `default` | option value | | |
| `format` | `plain`, `markdown` | `plain` | How `text` is shown. |
| `allow_edit` | boolean | `true` | |
| `rationale` | string | | A line under the prompt. |

````markdown
```qsheet:compare
id: reply
prompt: "Which reply should I send?"
default: short
options:
  - value: short
    label: Short
    text: "This is fixed in 2.4, out on Tuesday."
  - value: detailed
    label: Detailed
    text: |
      Thanks for the clear steps.

      Two saves at the same moment could overwrite each other. 2.4 puts them in a queue.
```
````

### diff

Edits to accept or reject one by one, each with a comment.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | Heading. |
| `edits` | list | | Edits written out; see below. Leave it out if you give a patch. |
| `default` | `accept`, `reject` | | Your suggestion for every edit without its own. |
| `allow_notes` | boolean | `true` | A comment field on each edit. |
| `rationale` | string | | A line under the prompt. |

The easy way is to put the output of `git diff` below `---`. Each hunk becomes an edit with the ID `<file>:<line>`, where the line is the first one it changes in the old file. A patch that renames a file, changes its mode or changes a binary file is an error, because there would be no lines to show; `git diff --no-renames` avoids the first. If the patch contains a code fence, open the block with four backticks.

````markdown
```qsheet:diff
id: retries
prompt: "One edit to the retry settings"
default: accept
---
--- a/retry.yaml
+++ b/retry.yaml
@@ -7,3 +7,3 @@
 timeout: 30s
-max_retries: 5
+max_retries: 2
 backoff: fixed
```
````

| Edit field | Type | Meaning |
|---|---|---|
| `id`, `file` | string, required | |
| `before`, `after` | string | The old and new lines. Leave one out for a pure addition or removal. |
| `line` | number | Where the change starts, for the user to find it. |
| `default` | `accept`, `reject` | |
| `rationale` | string | A line above the edit. |

````markdown
```qsheet:diff
id: wording
prompt: "Two edits to the welcome email"
edits:
  - { id: greeting, file: welcome.txt, line: 1, before: "Dear customer,", after: "Hi there," }
  - id: closing
    file: welcome.txt
    rationale: "Nobody reads the last paragraph."
    before: |
      We look forward to a long and fruitful relationship.
      Regards,
    after: |
      See you soon,
```
````

### table

Values you read out of something, for the user to correct.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `prompt` | string, required | | Heading. |
| `columns` | list, required | | Each has `key` and `label` (required). `type: number` lines numbers up and reads what is typed as a number. `decimals: 2` shows at least that many, as in `71.50`. |
| `rows` | list, required | | Each has `id` and `cells` (required): column key to text, a number, or true or false. A cell left out is blank. |
| `rationale` | string | | A line under the prompt. |

`unsure` on a row lists the columns you may have read wrong. They are marked until the user changes them or says they are right. There is no `default`: the cells are the suggestion.

````markdown
```qsheet:table
id: receipts
prompt: "What I read from your receipts"
columns:
  - { key: shop, label: Shop }
  - { key: total, label: Total, type: number, decimals: 2 }
rows:
  - { id: r1, cells: { shop: "Corner Hardware", total: 38.20 } }
  - { id: r2, cells: { shop: "Blue Door Cafe", total: 71.50 }, unsure: [total] }
```
````

### html

Your own widget, for when nothing else fits.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `label` | string | | Heading, and the frame's accessible name. |
| `default` | any JSON | | The first value. |
| `height` | number | `180` | Height in pixels until the widget reports its own. |

The HTML goes below `---` and runs in an iframe with `sandbox="allow-scripts"`. It can't reach the page, cookies or storage, and can't load anything from other sites. The frame resizes to fit its content, between 80 and 4,000 pixels.

| In the frame | |
|---|---|
| `qsheet.initialValue` | The saved answer, else `default`, else `null`. |
| `qsheet.setValue(value, meta?)` | Records the answer. Both must be plain JSON, up to 64 KB together; anything else throws. `meta` is returned beside the value. |
| `qsheet.resize(height?)` | Sets the height, or measures again. Rarely needed. |

With safe HTML on, inline handlers such as `oninput=` don't run. Use `addEventListener` in a `<script>`, which works either way.

````markdown
```qsheet:html
id: threshold
label: "Alert threshold"
default: 50
---
<input id="level" type="range" aria-label="Threshold">
<script>
  level.value = qsheet.initialValue;
  level.addEventListener('input', () => qsheet.setValue(Number(level.value)));
</script>
```
````

## The response

`qsheet read <id>` prints the latest response as JSON, and each one is a file in the store.

| Field | Meaning |
|---|---|
| `schema_version` | `"1.0"` |
| `canvas_id`, `slug`, `session` | `slug` and `session` only if the page has them. |
| `revision` | The revision that was answered. |
| `status` | `submitted`, or `cancelled` if the user dismissed the page. Answers in a cancelled response were not approved. |
| `submitted_at`, `duration_ms` | ISO time, and how long the page had been open. |
| `summary_stats` | Counts: `total_fields`, `ai_default_untouched`, `ai_default_confirmed`, `user_overrides`, `user_inputs`, `annotations`, `question_notes`. A triage row or an edit has two fields, its action and its note. |
| `blocks` | Answers by block ID. |
| `annotations` | Notes on the prose. |
| `general_note` | Text, or `""`. |

### Who chose what

Every answer says where its value came from. The server works this out from the page and doesn't trust the browser for it.

| Field | Meaning |
|---|---|
| `value` | The answer. `null`, `[]` or `""` when there is none. |
| `source` | `ai_default`: equal to the suggestion. `user_override`: there was a suggestion and this isn't it. `user_input`: there was no suggestion. |
| `untouched` | `true` if the user never acted on it. `ai_default` with `untouched: false` means they clicked the suggestion to confirm it. |
| `ai_default` | The suggestion, if there was one. |
| `confirmed` | Several-answer questions only: the values the user clicked. Others in `value` are suggestions left as they were. |
| `carried_from_revision` | The answer came from this earlier revision. |
| `needs_review` | `true` if a revision changed the question and the user hasn't answered it again. `false` or absent otherwise. |

### Blocks in the response

Each has its `type`. All but triage, diff and fields hold the fields above directly.

Any of them can have a `note`: what the user wrote under the question as a whole, which may be feedback or a question back. It is missing if they wrote nothing. A gallery has its `overall_note` instead. A note doesn't answer a `required` question, so submitting still warns about it.

| Type | `value` | Also |
|---|---|---|
| `choice` | option value, or a list | `other_text`: what was typed under Other. |
| `triage` | | `rows`: `{ <row id>: { action, note } }`, each with the fields above. |
| `draft` | the whole text | `edited`: whether it differs from the suggestion. |
| `gallery` | variant ID, or a list | `layout` (`grid` or `matrix`), `variant_notes` by variant ID, `cell_notes` by `variant:row` (`variant:image` without `rows`), `overall_note`, and `blind_order`: the real IDs behind Option A, B, C. |
| `rank` | every item ID, most important first | |
| `fields` | | `fields`: `{ <field id>: { value, … } }`, each with the fields above. A number is a number, or the text if they typed something else, such as `6–8`. A date is `YYYY-MM-DD`, Yes and No are `true` and `false`, and an empty field is `null`. |
| `steps` | the plan as it now stands: a list of `{ id, text }`. A step the user added has an ID starting with `added-`. | `removed`: the steps they took out, in the same form. |
| `compare` | option value | `text`: what the picked option says, with the user's edits. `edits`: their version of each option they changed, by value. |
| `diff` | | `rows`: `{ <edit id>: { action, note } }`, as in a triage. The action is `accept` or `reject`. |
| `table` | every cell: `{ <row id>: { <column key>: value } }` | `changes`: what was corrected, as `{ row, column, from, to }`. `unchecked`: the `unsure` cells the user left alone, as `{ row, column }`. `checked`: `true` for each one they said is right, by `row/column`. Text typed in a number column stays text if it isn't a number. |
| `html` | what the widget set | `meta`, if the widget sent it. |

An annotation has `id`, `block_id`, `heading_path` and `comment`, and may have `quote` (the selected text) and `tag` (`change`, `question`, `nit` or `approve`). After a revision it can also have `needs_review` and `edited_in_revision`.

```json
{
  "rollout": { "type": "choice", "value": "other", "source": "user_override", "untouched": false, "ai_default": "canary", "other_text": "25% for 45 minutes" },
  "prs": { "type": "triage", "rows": { "pr-412": {
    "action": { "value": "merge", "source": "ai_default", "untouched": true, "ai_default": "merge" },
    "note": { "value": "", "source": "user_input", "untouched": true }
  } } }
}
```

### Markdown summary

`qsheet read <id> --format markdown` prints the same response in fewer words. A suggestion the user added a note to is listed with the changes, and so is a question left unanswered, as `null`. A note on a whole question has a line of its own.

Where a question takes several answers and had suggestions, its line says which values the user clicked, which suggestions they removed, and which are still there only because they were suggested. It is listed with the changes if they clicked or removed anything, even when the result equals the suggestion. `(confirmed)` there means they clicked every suggestion and added nothing. If a revision carried the answer over, a suggestion missing from it is "suggested, but not in the answer", since it may be newer than the answer.

```markdown
<!-- qsheet-response: g_abcdefghijklmnop@v1 status=submitted -->
## qsheet Response: Friday PR triage (`g_abcdefghijklmnop` v1)

### Overrides & User Input
- `prs` / `pr-418`: `hold` — Note: "Ask for a v4.1 fallback"
- `rollout`: `other` (overrode AI default `canary`) — Note: "25% for 45 minutes"
- `reviewers`: `["maya","devon"]` — user clicked: `["devon"]`; only suggested, not clicked: `["maya"]`
- Note on `rollout`: "Who watches it on Saturday?"

### Unchanged AI Defaults
- `prs` / `pr-412`: `merge` (untouched)

### Inline Annotations (1)
- `[change]` `friday-pr-triage/p1` ("until Monday"): Until Tuesday, please.

General note: Thanks!

Full JSON: `/path/to/submissions/v1-20260102T030405678Z-0a1b2c.json`
```

## Revisions

`qsheet update <id> <file>` replaces the page in place and makes it pending again. Old revisions stay readable from the version menu.

Each question is compared with the last revision by a signature of its content. `default` and `rationale` aren't part of it, and neither is whitespace. Everything else in a block is, including labels, layout and image paths. An image changed under the same path is not noticed. A triage row is compared on its own, by `cells`, `options`, and the block's `actions` and `selection`, so editing one row leaves the others alone. So is each edit of a `diff`, by its file and text, and each field of a `fields` block.

| Before | Question unchanged | Question changed |
|---|---|---|
| The user answered it, or confirmed the suggestion | Kept | Kept if still allowed, else cleared. `needs_review: true` either way |
| Nobody touched it | Takes the new `default`, if any | The same, with `needs_review: true` |
| New block or row | Starts fresh | |
| Removed block or row | Gone from the new revision, still in the old one | |

When items are added to or removed from a `rank` block, the user's order is kept for the rest and new items go after the one they follow in the suggestion. A `steps` block does the same, and keeps the user's wording, the steps they added and the ones they removed. A step they reworded stays even if you drop it. An edit of a patch keeps its answer when only its line number changed. In a `table`, corrected cells stay corrected and the rest take your new values.

To show the user the plan they made, publish it with the same IDs, including those of the steps they added.

Notes on questions, rows, variants and images stay while the thing they are about exists, and so does text typed under Other or in a gallery's overall note. An annotation follows its quoted text if that moved, and is flagged if the passage changed. The general note stays.

A page that is open during an update doesn't switch by itself. `Load vN` takes Submit's place in the footer, and answers given before the user loads it are carried over too.
