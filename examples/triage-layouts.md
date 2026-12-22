---
title: Triage layouts — test canvas
session: qsheet-demo
tags: [qsheet, demo]
---
Test canvas for the triage table options: inline markdown and detail lines in every layout, row groups, `layout: table`, and `layout: matrix`. Rows with a preselection start grey; click to confirm or change them.

## 1. List layout with groups, links and detail lines

The default layout. Text cells now render inline markdown, so links, **bold** and `code` work in any column. A line break inside a cell is kept, and `detail` adds a second line under the row.

```qsheet:triage
id: list_layout
title: This week's errands
columns:
  - { key: task, label: Task }
  - { key: when, label: When }
actions:
  - { value: keep, label: Keep, key: k }
  - { value: move, label: Move, key: m }
  - { value: drop, label: Drop, key: x }
rows:
  - id: e1
    group: Today
    cells: { task: "Return the [library books](https://example.com/library)", when: "Before 6pm" }
    detail: "Two are overdue as of **yesterday**; the third is due Friday."
    default: keep
  - id: e2
    group: Today
    cells: { task: "Pick up dry cleaning", when: "After lunch\nor tomorrow morning" }
    default: move
    rationale: "The shop closes at 5 today and the afternoon is booked."
  - id: e3
    group: Later this week
    cells: { task: "Renew the parking permit", when: "Thu" }
    detail: "Form is at `permits/renewal.pdf`; it needs the new plate number."
  - id: e4
    group: Later this week
    cells: { task: "Book a haircut", when: "Fri" }
    default: drop
```

## 2. Table layout

`layout: table` shows real columns under a header row. Detail, rationale and the note field sit on a second line under each row. Rows in the same `group` sit under a subheading that sticks while you scroll.

```qsheet:triage
id: table_layout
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
  - id: d1
    group: Runtime
    cells: { n: 1, pkg: marked, change: "15.0 → 16.1", risk: low, notes: "[Changelog](https://example.com/marked) is all bug fixes." }
    default: merge
  - id: d2
    group: Runtime
    cells: { n: 2, pkg: mermaid, change: "11.4 → 12.0", risk: high, notes: "Major version; **renderer API changed**." }
    detail: "Snapshot tests for sequence diagrams fail on 12.0. Needs a pass over `enhanceRich`."
    rationale: "Holding until the snapshot diffs are reviewed by hand."
    default: hold
  - id: d3
    group: Build only
    cells: { n: 3, pkg: playwright-core, change: "1.55 → 1.56", risk: low, notes: "Test-only dependency." }
    default: merge
  - id: d4
    group: Build only
    cells: { n: 4, pkg: esbuild, change: "0.25 → 0.27", risk: medium, notes: "No preselection on this row, so it starts empty." }
```

## 3. Matrix layout (one pick per row)

`layout: matrix` turns each action into a column. A row's `options` gives the text for each cell, so every option can say something different. Click a cell to pick it. A cell without text is just a radio.

```qsheet:triage
id: matrix_single
title: When should each task happen?
layout: matrix
columns:
  - { key: task, label: Task }
actions:
  - { value: early, label: Early slot }
  - { value: late, label: Late slot }
  - { value: skip, label: Skip }
rows:
  - id: m1
    group: Work
    cells: { task: "Write the quarterly summary" }
    options: { early: "**Tue 8–10am** before standup", late: "Thu 3–5pm, after the review" }
    default: early
    rationale: "Tuesday morning is the longest uninterrupted block this week."
  - id: m2
    group: Work
    cells: { task: "Reply to the vendor thread" }
    options: { early: "Mon 9am, 10 minutes", late: "Fri 4pm batch with other email", skip: "Let it go; they will follow up" }
    default: late
  - id: m3
    group: Home
    cells: { task: "Clean out the garage" }
    options: { early: "Sat morning", late: "Sun afternoon" }
    detail: "Needs the car moved out first. See the [checklist](https://example.com/garage)."
  - id: m4
    group: Home
    cells: { task: "Call about the insurance renewal" }
    options: { early: "Wed lunch", late: "Thu lunch", skip: "Renews automatically if you do nothing" }
    default: skip
```

## 4. Matrix layout with several picks per row

With `selection: multi`, each cell gets a checkbox and you can pick any number per row.

```qsheet:triage
id: matrix_multi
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
  - id: c1
    cells: { item: "Office closed Dec 24–26" }
    options: { email: "All staff", chat: "#general", wiki: "Holiday calendar" }
    default: [email, chat]
  - id: c2
    cells: { item: "New expense tool" }
    options: { email: "Finance list only", chat: "#ops", wiki: "How-to page" }
    default: [wiki]
  - id: c3
    cells: { item: "Parking garage repaving" }
    options: { email: "Commuters list", chat: "#building" }
```
