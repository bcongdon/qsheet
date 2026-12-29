---
title: Kitchen sink — every block and state
session: qsheet-demo
harness: claude
summary: One page with every block type, layout and answer state
tags: [qsheet, demo]
---
Every block qsheet can draw, each in as many states as fit on one page. Grey means the agent suggested it, teal means you picked it, and an amber `~` means the agent changed the question after you answered.

> [!IMPORTANT]
> **Nothing here does anything.** Click, edit, reset and submit freely.

## Writing

A paragraph with **bold**, *italic*, `inline code`, a [link](https://example.com/qsheet) and a footnote.[^one] Select any text to annotate it, or use the + in the margin. The rollout starts on Tuesday at 9am.

This second paragraph is long enough to wrap, so you can judge the measure, the line height and the gap between paragraphs. Review pages mix reading with deciding, and the reading part should feel like a document rather than a form.

### Lists and quotes

- A short item
- A longer item that carries on past the end of the first line, to show how wrapped text hangs under its own bullet rather than under the marker
  - A nested item

1. First step
2. Second step

> An ordinary quotation, without a label.

### Tables and code

| Engine | Draws | Loaded |
| --- | --- | --- |
| Mermaid | Sequence diagrams | On demand |
| Graphviz | Dependency graphs | On demand |
| KaTeX | Typeset math | On demand |

```js
const response = { revision: 2, status: 'submitted' };
for (const [id, block] of Object.entries(response.blocks ?? {})) console.log(id, block.value);
```

[^one]: Footnotes sit under the paragraph that cites them.

## Callouts

> [!NOTE]
> Background that is useful but not urgent.

> [!TIP]
> Press `j` and `k` to move between rows, and a number to pick an action.

> [!WARNING]
> **Some questions changed since you answered.** They are marked further down.

> [!CAUTION]
> Something here could be hard to undo.

## Diagrams and math

```mermaid
sequenceDiagram
    participant Agent
    participant qsheet
    participant You
    Agent->>qsheet: Publish
    qsheet->>You: Show canvas
    You->>qsheet: Submit answers
    qsheet-->>Agent: JSON
```

```dot
digraph modules {
  CLI -> Parser;
  CLI -> Daemon;
  Parser -> Store;
  Daemon -> Store;
}
```

Given scores $s_i$ and $s_j$, the probability is:

$$P(i > j) = \frac{e^{s_i}}{e^{s_i} + e^{s_j}}$$

## Questions

```qsheet:choice
id: suggested
prompt: One choice, with a suggestion you haven't touched
default: canary
options:
  - { value: canary, label: Canary first, description: "5% of traffic for an hour, then everyone." }
  - { value: all, label: Everyone at once }
  - { value: wait, label: Wait until January, description: "Skips the holiday freeze entirely." }
```

```qsheet:choice
id: picked
prompt: One choice, answered by you
rationale: A line of context can sit under the question.
default: email
allow_other: true
other_placeholder: Somewhere else
options:
  - { value: email, label: Email }
  - { value: chat, label: Team chat }
```

```qsheet:choice
id: changed
prompt: Several choices, changed since you answered (now includes the wiki)
mode: multi
options:
  - { value: changelog, label: Changelog }
  - { value: docs, label: Docs site, description: "Includes the upgrade guide." }
  - { value: wiki, label: Wiki }
```

```qsheet:choice
id: chips
prompt: Several choices on one line
mode: multi
layout: chips
default: [static, dark]
options:
  - { value: static, label: Static export }
  - { value: dark, label: Dark mode }
  - { value: phone, label: Phone layout }
  - { value: offline, label: Offline }
```

```qsheet:choice
id: size
prompt: One choice on one line
layout: chips
default: m
options:
  - { value: s, label: Small }
  - { value: m, label: Medium }
  - { value: l, label: Large }
```

```qsheet:rank
id: order
prompt: A list to put in order
rationale: Drag a row, or focus it and hold Shift with the arrow keys.
default: [backups, alerts, docs]
items:
  - { id: alerts, label: Quieter alerts, description: "Half of last month's pages needed no action." }
  - { id: backups, label: Tested backups }
  - { id: docs, label: Setup guide }
```

## Triage

### List layout

```qsheet:triage
id: errands
title: This week's errands
columns:
  - { key: n, label: "#", type: number }
  - { key: task, label: Task }
  - { key: when, label: When }
  - { key: owner, label: Owner, type: badge }
actions:
  - { value: keep, label: Keep, key: k }
  - { value: move, label: Move, key: m }
  - { value: drop, label: Drop, key: x }
rows:
  - id: books
    group: Today
    cells: { n: 1, task: "Return the [library books](https://example.com/library)", when: "Before 6pm", owner: you }
    detail: "Two are overdue as of **yesterday**; the third is due Friday."
    default: keep
    rationale: "The branch is on the way home, and the fines start tomorrow."
  - id: cleaning
    group: Today
    cells: { n: 2, task: "Pick up the dry cleaning", when: "After lunch", owner: you }
    default: keep
  - id: permit
    group: Later this week
    cells: { n: 3, task: "Renew the parking permit", when: "Now due Wednesday", owner: shared }
    detail: "Form is at `permits/renewal.pdf`; it needs the new plate number."
    default: keep
  - id: haircut
    group: Later this week
    cells: { n: 4, task: "Book a haircut", when: "Friday", owner: you }
  - id: taxes
    group: Later this week
    cells: { n: 5, task: "A row with a title long enough to wrap onto a second line when the window is narrow, or when the sidebar is open", when: "Any day", owner: shared }
    detail: "And a detail line that is also long, so you can see how the text column behaves next to the actions when there is a lot to say about one item."
    default: move
```

### Table layout

```qsheet:triage
id: upgrades
title: Dependency upgrades
layout: table
columns:
  - { key: n, label: "#", type: number }
  - { key: pkg, label: Package, type: code }
  - { key: change, label: Change }
  - { key: risk, label: Risk, type: badge }
  - { key: notes, label: Notes, type: markdown }
actions:
  - { value: merge, label: Merge, key: a }
  - { value: hold, label: Hold, key: h }
  - { value: close, label: Close, key: x }
rows:
  - id: marked
    group: Runtime
    cells: { n: 1, pkg: marked, change: "15.0 → 16.1", risk: low, notes: "[Changelog](https://example.com/marked) is all bug fixes." }
    default: merge
  - id: mermaid
    group: Runtime
    cells: { n: 2, pkg: mermaid, change: "11.4 → 12.1", risk: high, notes: "Major version; **renderer API changed**." }
    detail: "Snapshot tests for sequence diagrams fail on 12.1. Needs a pass over `enhanceRich`."
    rationale: "Holding until someone has looked at the snapshot diffs."
    default: hold
  - id: playwright
    group: Build only
    cells: { n: 3, pkg: playwright-core, change: "1.55 → 1.56", risk: low, notes: "Test-only dependency." }
    default: merge
  - id: esbuild
    group: Build only
    cells: { n: 4, pkg: esbuild, change: "0.25 → 0.27", risk: medium, notes: "No suggestion, so it starts empty." }
```

### Matrix layout

```qsheet:triage
id: slots
title: When should each task happen?
layout: matrix
columns:
  - { key: task, label: Task }
actions:
  - { value: early, label: Early slot }
  - { value: late, label: Late slot }
  - { value: skip, label: Skip }
rows:
  - id: summary
    group: Work
    cells: { task: "Write the quarterly summary" }
    options: { early: "**Tue 8–10am** before standup", late: "Thu 3–5pm, after the review" }
    default: early
    rationale: "Tuesday morning is the longest uninterrupted block this week."
  - id: vendor
    group: Work
    cells: { task: "Reply to the vendor thread" }
    options: { early: "Mon 9am, 10 minutes", late: "Fri 4pm with other email", skip: "Let it go" }
    default: late
  - id: garage
    group: Home
    cells: { task: "Clean out the garage" }
    options: { early: "Sat morning", late: "Sun afternoon" }
    detail: "Needs the car moved out first."
```

```qsheet:triage
id: channels
title: Which channels for each announcement?
layout: matrix
selection: multi
allow_notes: false
columns:
  - { key: item, label: Announcement }
actions:
  - { value: email, label: Email }
  - { value: chat, label: Team chat }
  - { value: wiki, label: Wiki page }
rows:
  - id: closed
    cells: { item: "Office closed Dec 24–26" }
    options: { email: "All staff", chat: "#general", wiki: "Holiday calendar" }
    default: [email, chat]
  - id: expenses
    cells: { item: "New expense tool" }
    options: { email: "Finance only", chat: "#ops", wiki: "How-to page" }
    default: [wiki]
```

## Drafts and widgets

```qsheet:draft
id: notes
label: A draft you have edited
format: markdown
---
## v0.2.0

- Added table and matrix layouts.
- Fixed column widths moving when you pick an option.
```

```qsheet:html
id: budget
label: A custom widget
height: 120
default: { latency: 120 }
---
<style>body{font:13px -apple-system,BlinkMacSystemFont,sans-serif;color:#17202a;margin:16px;background:#fff}label{display:inline-grid;gap:8px}input{accent-color:#0f766e}output{display:block;margin-top:14px}</style>
<label>Target p99 latency <input id="latency" type="range" min="40" max="400"></label>
<output id="readout"></output>
<script>
latency.value = window.qsheet.initialValue.latency;
function update(send) { const value={latency:Number(latency.value)};readout.textContent=value.latency+' ms';if(send)window.qsheet.setValue(value); }
latency.oninput=()=>update(true);update(false);
</script>
```

## Forms, plans and tables

```qsheet:fields
id: trip
prompt: A short form
fields:
  - { id: people, label: People, type: number, unit: seats, default: 4 }
  - { id: day, label: Day, type: date, default: 2027-01-15 }
  - { id: name, label: Name, placeholder: Who the booking is for }
  - { id: window, label: Window seats, type: boolean, default: true, description: At a small extra cost }
```

```qsheet:steps
id: move
prompt: A plan to edit
steps:
  - { id: list, text: List what is in the old store }
  - { id: copy, text: Copy it over, description: Takes about an hour }
  - { id: check, text: Compare the two }
```

```qsheet:compare
id: tagline
prompt: Text to pick from
default: plain
format: markdown
options:
  - { value: plain, label: Plain, text: "Put decisions on a page." }
  - { value: warm, label: Warm, text: "Decide things **together**, on one page.", description: One word is bold }
```

```qsheet:diff
id: patch
prompt: A patch
---
--- a/settings.ini
+++ b/settings.ini
@@ -3,4 +3,4 @@ [cache]
 size = 64
-ttl = 60
+ttl = 300
 
 [log]
@@ -12,2 +12,3 @@ [log]
 level = info
+format = json
 path = app.log
```

```qsheet:table
id: contacts
prompt: Values to check
columns:
  - { key: name, label: Name }
  - { key: city, label: City }
  - { key: orders, label: Orders, type: number }
rows:
  - { id: c1, cells: { name: Robin Example, city: Lyon, orders: 12 } }
  - { id: c2, cells: { name: Sam Sample, city: Porto, orders: 7 }, unsure: [city] }
```

## Gallery

```qsheet:gallery
id: header
prompt: Pick a direction
mode: single
columns: 3
default: B
allow_variant_notes: true
variants:
  - { id: A, src: './assets/matrix/a-home.svg', label: Crisp neutral, caption: Closest to what we have today }
  - { id: B, src: './assets/matrix/b-home.svg', label: Compact dense, caption: 'Fits twice as many rows on a laptop, but the headings are small and need a second look on phones', meta: { Rows: 24, Width: 1280 } }
  - { id: C, src: './assets/matrix/c-home.svg', label: Editorial hairline }
```
