---
name: qsheet
description: Put decisions to the user on an interactive page (a "qsheet") instead of a wall of chat, then read their answers back as structured data. Use when the user has several things to decide or review at once — triaging PRs, tasks, alerts or dependency upgrades, choosing between approaches, comparing screenshots or drafts, filling in missing details, editing a message or a plan, approving edits to a file, or checking data you extracted — or when they say "make me a qsheet" or "run it by me". Not for a single yes/no question; ask that in chat.
---

# qsheet

qsheet is a decision canvas for agents. You write a Markdown file with typed blocks, the user opens it in a browser, changes or confirms your suggestions, and submits. You read back what they picked, what they changed, and their notes. It all runs on the user's machine; nothing is uploaded.

## Setup

Needs git and Node 22.18+. There is nothing to build or install.

```sh
command -v qsheet || git clone --depth 1 https://github.com/bcongdon/qsheet ~/.local/share/qsheet
```

If `qsheet` isn't on PATH, run `node ~/.local/share/qsheet/bin/qsheet.mjs` wherever this page says `qsheet`. If the clone already exists, use it.

If this skill isn't installed yet, offer to install it so later sessions have it. Don't do it unasked:

```sh
# Claude Code
mkdir -p ~/.claude/skills && ln -s ~/.local/share/qsheet/skills/qsheet ~/.claude/skills/qsheet
# Codex
mkdir -p ~/.agents/skills && ln -s ~/.local/share/qsheet/skills/qsheet ~/.agents/skills/qsheet
```

## The loop

1. **Do the homework first.** Read the PRs, the code or the thread. A qsheet is for the decisions left over once you've looked, not for questions you could answer yourself.
2. **Write the file** next to the work it's about, for example `plan.qsheet.md`.
3. **Open it:** `qsheet create plan.qsheet.md --json`. This checks the file, starts the local server if needed, and prints `id`, `url` and `localUrl`. If a block is wrong it names the line and the fix; correct it and run it again.
4. **Give the user the `url`** in one short line, saying what you need from them. Don't repeat the questions in chat.
5. **Wait for the submission.** Always do this rather than moving on or guessing, but without blocking the conversation:
   - Claude Code: run `qsheet watch <id> --once --since-rev <rev>` in the background. It prints one line and exits when they submit.
   - Codex, or anywhere without background commands: end your turn and ask the user to tell you when they've submitted.
6. **Read it:** `qsheet read <id> --format markdown`. Use `--format json` for the full record.
7. **Act on the answers,** then say briefly what you did.

To ask a follow-up on the same page, edit the file and run `qsheet update <id> plan.qsheet.md --json`, then watch again with the new `rev`. Until the new revision is answered, `read` returns the previous response, so check `revision`. Answers carry over wherever the question hasn't changed, and changed questions are flagged, so **keep block and row ids stable**.

## Reading the answers

The Markdown summary has three parts that matter:

- **Overrides & User Input:** what they changed or typed. Start here. `Note on <question>` is what they wrote under a question as a whole. If it asks you something, answer it, and hold off on that decision when the answer could change it, even if your suggestion is still in place.
- **Unchanged AI Defaults:** `confirmed` means they clicked your suggestion, or every one of them if there were several. `untouched` means they submitted without touching it, which is weaker: before doing anything destructive, public or hard to undo on an `untouched` answer, check with them.
- **Inline Annotations and notes:** a `change` is an instruction, a `question` needs an answer, a `nit` is optional and `approve` is a sign-off. A note beats the option it's attached to.

A question with several answers can mix the user's picks with your own suggestions, so its line tells them apart:

```markdown
- `snacks`: `["figs","nuts"]` — user clicked: `["nuts"]`; only suggested, not clicked: `["figs"]`
```

Only the clicked values are the user's picks. Treat the others as `untouched`. If your next step needs a single pick and it isn't clear which one they meant, ask.

If they dismissed the page, `status` is `cancelled` and `watch` exits with code 2. Treat that as "not now", not as approval.

## Writing a good one

- **Suggest an answer** with `default` whenever you have a view, and give the reason in `rationale`. Leave `default` out when you don't know; never invent a preference.
- **Don't pre-select favorites.** When you're asking which one they like best, or about any matter of taste, leave `default` out and put your recommendation in the text. A pre-selected option is submitted along with theirs. If only one can win, use `mode: single`.
- **Make each row decidable where it sits.** Say what it is and what's at stake, and link to the source. The user shouldn't have to go and look things up.
- **Keep it short.** Lead with the decision that matters most. Drop anything you'd do the same way whatever they said.
- **Name actions as verbs** that say what happens: Merge, Hold, Close.
- **Quote YAML strings** that contain `:` or `#`, or start with `@` or a backtick.

## Blocks

Everything outside a `qsheet:*` fence is ordinary Markdown: tables, code, images, `> [!WARNING]` alerts, Mermaid and Graphviz diagrams, and `$math$`. The user can annotate any of it. For a document that only needs comments, set `mode: report` in the frontmatter and use no blocks.

Start the file with frontmatter:

```yaml
---
title: Friday PR triage
session: auth-work      # groups related pages
harness: claude         # or codex, or whatever you are
summary: Triage two PRs and pick a rollout
---
```

### triage: the same few actions for many items

````markdown
```qsheet:triage
id: prs
title: Open PRs
columns:
  - { key: pr, label: PR, type: markdown }
  - { key: summary, label: Summary }
  - { key: author, label: Author }
actions:
  - { value: merge, label: Merge }
  - { value: hold, label: Hold }
  - { value: close, label: Close }
rows:
  - id: pr-412
    cells: { pr: "[#412](https://example.com/412)", summary: "Rotate refresh tokens on password reset", author: "@maya" }
    default: merge
    rationale: "Tests pass and the change stays inside AuthService."
  - id: pr-418
    cells: { pr: "[#418](https://example.com/418)", summary: "Switch JWT signing to EdDSA", author: "@devon" }
    detail: "Clients older than v4.2 can't verify the new signatures."
```
````

- `layout: table` shows real columns. `layout: matrix` makes each action a column, and a row's `options: { merge: "Tonight", hold: "Monday" }` gives each cell its own text.
- `selection: multi` allows several actions per row; `default` is then a list.
- `group: Backend` on rows puts them under a subheading.
- Column types: `text`, `markdown`, `link`, `badge`, `number`, `code`.

### choice: one question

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

Use `mode: multi` to allow several answers, and `layout: chips` for short labels.

### draft: text the user can edit

````markdown
```qsheet:draft
id: announcement
label: "Message for #releases"
format: markdown
---
Shipping **#412** tonight behind a 10% canary. #418 is on hold.
```
````

Send or use the edited text exactly as it comes back.

### gallery: compare images

````markdown
```qsheet:gallery
id: header
prompt: "Which header?"
variants:
  - { id: a, label: "Minimal", src: "./shots/a.png" }
  - { id: b, label: "Illustrated", src: "./shots/b.png" }
```
````

Image paths are relative to the Markdown file, and the images are copied in. For many screens per variant, add `rows: [{ id: home, label: Home }]` and give each variant `images: { home: ./shots/a-home.png }` instead of `src`. `blind: true` hides the variant names; add `allow_unblind: true` to let the user reveal them.

### rank: put a short list in order

````markdown
```qsheet:rank
id: priorities
prompt: "What should we fix first?"
default: [search, login]
items:
  - { id: login, label: "Login timeouts", description: "About 2% of sign-ins" }
  - { id: search, label: "Slow search" }
```
````

`default` is your suggested order and must name every item once. The answer is the list of IDs, most important first.

### fields: several short answers at once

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

Types are `text` (the default), `number`, `date` and `boolean`. Add `required: true` to the block if you can't go on without them, and `optional: true` to the fields you can.

### steps: a plan to edit before you start

````markdown
```qsheet:steps
id: migration
prompt: "My plan for the migration"
steps:
  - { id: backup, text: "Back up the orders table", description: "About 20 minutes" }
  - { id: copy, text: "Copy the values over in batches" }
```
````

Do exactly the steps in the answer, in its order. `removed` lists what they took out: don't do those.

### compare: pick between pieces of text

````markdown
```qsheet:compare
id: reply
prompt: "Which reply should I send?"
default: short
options:
  - { value: short, label: Short, text: "This is fixed in 2.4, out on Tuesday." }
  - value: detailed
    label: Detailed
    text: |
      Two saves at the same moment could overwrite each other. 2.4 puts them in a queue.
```
````

The user can edit the one they pick, so use `text` from the answer rather than your own copy.

### diff: edits to accept or reject

Put the output of `git diff` below `---`. Use this for changes that won't become a pull request.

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

Each hunk is one edit, answered under the ID `<file>:<line>`. Without a patch, list them: `edits: [{ id, file, line, before, after }]`. Apply only what comes back as `accept`, and read the comments.

### table: values for the user to correct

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

List the columns you may have misread under `unsure`. The answer's `value` is the corrected table, `changes` what they fixed, and `unchecked` the unsure cells they never looked at.

### html: when nothing else fits

HTML, CSS and script below a `---` line run in a sandboxed frame. Read `window.qsheet.initialValue` and call `window.qsheet.setValue(value)` with anything JSON-serializable. Give the block an `id`, a `label` and a `default`. Prefer the other blocks.

Full syntax: `docs/pages.md` in the clone. Worked examples: `examples/`, starting with `pr-triage.md`; `spring-launch.md` has forms, plans, edits and tables, and `every-state.md` uses every block.

## When something's off

- **The user is on another machine** (you're on a remote box): `url` points at localhost there. Give them `ssh -N -L 4242:127.0.0.1:4242 <user>@<host>`, or if they already have a private HTTPS address for the port, `qsheet config set publicUrl https://…`. Never expose the port to the public internet.
- **Codex's sandbox blocks the server:** ask for permission to run `qsheet create` outside the sandbox.
- **You lost track of a page** after a restart: `qsheet list --all --json`, then `qsheet read <id>`. Don't create it again.
- **Anything else:** `qsheet doctor`.
- **They dismissed the page, then reopened it:** `watch` reports the old dismissal first. Pass its time: `--after <submitted_at>`.
