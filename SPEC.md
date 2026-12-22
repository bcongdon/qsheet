# qsheet — Locked v1 Specification (2026-12-14)

- **Compiled:** 2026-12-14
- **Status:** Locked v1 spec (build-ready; all architectural forks resolved)
- **Project / Binary / Package:** `qsheet` (CLI binary `qsheet`; npm package `qsheet` if available)
- **State Directory:** `$XDG_STATE_HOME/qsheet` (default `~/.local/state/qsheet`, override via `QSHEET_DIR` or `--store`)
- **Environment Variables:** `QSHEET_PORT`, `QSHEET_PUBLIC_URL`, `QSHEET_DIR`, `QSHEET_TOKEN`, `QSHEET_SAFE_HTML`

---

## 1. Overview, Goals & Non-Goals

qsheet is a Markdown-native interactive review canvas for AI coding agents (Claude Code P0, Codex, and Pi). An agent writes a plain `.md` file containing standard GFM prose, diagrams, and typed interactive fenced blocks (`qsheet:*`), publishes it with one CLI command, and receives a structured, attribution-aware response the instant the human clicks **Submit** in a browser on `localhost`, a laptop over Tailscale, or an iPhone.

**Core philosophy:** qsheet is not a standalone SaaS product or walled garden. It is a canonical, hackable, zero-runtime-dependency reference implementation (~600 LOC Node 22+ ESM core + ~550 LOC plain JS/CSS frontend) that an engineer installs in one prompt, uses across concurrent agent sessions, and can read in 15 minutes to fork or recombine.

### Locked v1 Scope (All 9 Capabilities)

1. **`qsheet:triage`** — Decision and PR/item triage tables with AI-preselected defaults, expandable rationales, and per-row inline notes.
2. **`qsheet:gallery`** — Both **1D flat variant grids** and **2D Variant × Screen comparison matrices** (20–40+ screenshots), with Transpose, thumbnail density controls, blind mode, 2D keyboard navigation, 2D Lightbox, and lockstep 2-Up Compare.
3. **`qsheet:draft`** — Markdown and plain-text reply/message drafter with formatting toolbar, Write/Preview toggle, clipboard copy, and diff-vs-AI-draft.
4. **`mode: report` + Inline Markdown Annotations** — Output-only memos/specs with deterministic block anchors and inline text-selection margin comments (available in both `report` and `interactive` modes).
5. **Rich Output Rendering** — GFM tables/code/footnotes, GitHub alerts (`[!NOTE]` through `[!CAUTION]`), Mermaid, Graphviz DOT (`@viz-js/viz` WASM), KaTeX math, scoped local image serving, and inline HTML/SVG.
6. **`qsheet:html`** — Sandboxed iframe escape hatch with `window.qsheet` bridge (`initialValue`, `setValue()`, `resize()`).
7. **In-Place Revisions & Multi-Canvas Sessions** — `v1 → v2` structural diffing with `sig`-based answer preservation, mid-edit merge protection, and multi-canvas sessions grouped in the Inbox rail.
8. **Multi-Session Inbox, Live Watch & Remote Transparency** — Singleton loopback daemon (`127.0.0.1:4242`), `qsheet watch <id>` / `qsheet watch --all` (NDJSON + replay-on-start), static compiler (`qsheet render --static`), 100% relative URLs, `QSHEET_PUBLIC_URL`, and Host/Origin/`X-Qsheet-Request` CSRF defenses.
9. **Open-Source Packaging** — `.claude-plugin/marketplace.json` + `$CLAUDE_PLUGIN_ROOT` zero-global-install fallback, `npx skills`, one-prompt agent install, MIT license, hackable README, and CI-dogfooded GitHub Pages kitchen-sink demo.

### Explicit Non-Goals (Out of Scope for v1 and Beyond)

1. **Kanban boards, persistent backlogs, or issue trackers.** Multi-month state belongs in Linear, GitHub, or a task manager, not an ephemeral review canvas.
2. **Real-time multiplayer CRDT co-editing (Yjs / Automerge).** qsheet is a 1:1 turn-taking loop between one human and one agent.
3. **Bradley-Terry / Elo statistical tournament engines.** Pairwise ranking loops run on the agent side across rounds of `qsheet:gallery`.
4. **Runtime React / MDX / Vite / Slidev build pipelines.** No per-canvas bundler step; every canvas renders in <50 ms.
5. **Databases, user accounts, or cloud sync.** All state is plain JSON and Markdown files on disk.

---

## 2. Visual Design System & Reference Screenshots

qsheet uses the **V4 Split Studio** aesthetic in calibrated Light and Dark modes: a calm, tool-grade workspace with a cool neutral stone chrome frame surrounding a crisp document sheet.

### 2.1 Locked Visual & Anti-Slop Rules

Every rule below is mandatory across the Canvas view, Matrix view, Lightbox, and Inbox:

- **Cool neutral chrome, never warm paper.** Chrome is cool stone (`#f2f4f7`) in light mode and deep slate (`#0f141a`) in dark mode. No cream, beige, or warm sepia tints.
- **Calm Sentence case everywhere.** Zero all-caps labels, table headers, section kickers, or button text (`text-transform: uppercase` is forbidden in `styles.css`).
- **No AI-slop badges or chrome clutter:**
  - **No** "Accept AI defaults" button. Submitting a canvas naturally confirms untouched preselected items; users only touch what they want to change.
  - **No** "AI default" or "User override" chips, dots, or text badges.
  - **No** "tailscale ready" / connection telemetry pills, stat-card strips, or faux-dashboard counters.
- **Quiet visual encoding for preselection vs. override:**
  - **AI-preselected control:** soft neutral active fill (`var(--ai-active-bg)` with `var(--ai-active-border)` and primary ink). Visually settled, low contrast demand.
  - **User-overridden / user-selected control:** solid teal fill (`var(--teal)`) with crisp inverted text, plus a subtle `3px solid var(--teal)` left accent bar on the containing row or card.
  - **Linear-style `<kbd>` keycap badges:** Every surfaced keyboard shortcut renders as a subtle recessed `<kbd>` keycap directly inside its button or toolbar (`11px` tabular monospace, `1px solid var(--border-strong)`, `inset 0 -1px 0 var(--border-strong)` bottom weight, `4px` radius; translucent white tint inside solid teal buttons). Examples: `Submit` `<kbd>⌘</kbd><kbd>↵</kbd>`, `Submit & Next` `<kbd>⇧</kbd><kbd>⌘</kbd><kbd>↵</kbd>`, `Compare 2-Up` `<kbd>C</kbd>`, `Transpose` `<kbd>T</kbd>`, `Payload` `<kbd>P</kbd>`.
- **Full Tab & keyboard accessibility:** Every interactive control (segmented triage buttons, radio/checkbox options, variant `Select` buttons, matrix cells, per-screenshot note triggers, toolbar switches, and sidebar links) is natively Tab-focusable with a crisp `:focus-visible` outline (`2px solid var(--teal)`), proper `role="radiogroup"` / `aria-pressed` / `aria-checked` attributes, and `Space` / `Enter` activation. Tab order never traps focus.

### 2.2 Exact CSS Color & Typography Tokens

```css
:root {
  /* Surfaces */
  --chrome: #f2f4f7;
  --chrome-subtle: #e9edf2;
  --chrome-hover: #e3e8ef;
  --sheet: #ffffff;
  --sheet-subtle: #f8fafc;

  /* Typography */
  --ink: #17202a;
  --ink-secondary: #5a6675;
  --ink-muted: #7b8794;

  /* Borders */
  --border: #dde2e8;
  --border-subtle: #ebeff4;
  --border-strong: #c8d1dc;

  /* Primary interactive accent (user selections & overrides) */
  --teal: #0f766e;
  --teal-hover: #0d635c;
  --teal-soft: #e6f4f1;
  --teal-border: #99d5cc;
  --teal-ink: #0b5d56;
  --teal-on-solid: #ffffff;

  /* Quiet neutral fill for AI-preselected controls (no badge, no loud tint) */
  --ai-active-bg: #e7ecf2;
  --ai-active-border: #c5cfd9;
  --ai-active-ink: #1f2b37;

  /* Semantic callouts & action tones */
  --ok-bg: #eefaf2;
  --ok-ink: #15803d;
  --ok-border: #b7e4c7;
  --warn-bg: #fef9ec;
  --warn-ink: #b45309;
  --warn-border: #f0d08a;
  --danger-bg: #fef2f2;
  --danger-ink: #b91c1c;
  --danger-border: #f1bcbc;
  --info-bg: #eef5fc;
  --info-ink: #1d5b96;
  --info-border: #bfd7ee;

  /* Elevation & geometry */
  --shadow-sheet: 0 1px 2px rgba(23, 32, 42, 0.04), 0 0 0 1px rgba(23, 32, 42, 0.02);
  --shadow-modal: 0 16px 40px rgba(15, 23, 32, 0.22);
  --radius-sm: 5px;
  --radius-md: 8px;
  --rail-width: 272px;
  --drawer-width: 380px;

  /* Fonts */
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
}

[data-theme="dark"] {
  --chrome: #0f141a;
  --chrome-subtle: #161d26;
  --chrome-hover: #1d2632;
  --sheet: #151c24;
  --sheet-subtle: #1a232d;

  --ink: #e6edf3;
  --ink-secondary: #98a6b5;
  --ink-muted: #6e7d8c;

  --border: #26313d;
  --border-subtle: #1f2934;
  --border-strong: #344354;

  --teal: #14998e;
  --teal-hover: #17b0a3;
  --teal-soft: #102d2b;
  --teal-border: #1e5c57;
  --teal-ink: #5eead4;
  --teal-on-solid: #081312;

  --ai-active-bg: #222d3a;
  --ai-active-border: #364659;
  --ai-active-ink: #d5dfe9;

  --ok-bg: #12281c;
  --ok-ink: #4ade80;
  --ok-border: #1e4d33;
  --warn-bg: #292011;
  --warn-ink: #f5b942;
  --warn-border: #594318;
  --danger-bg: #2c1618;
  --danger-ink: #f87171;
  --danger-border: #5e262b;
  --info-bg: #142436;
  --info-ink: #7bb4e8;
  --info-border: #254363;

  --shadow-sheet: 0 1px 3px rgba(0, 0, 0, 0.28);
}
```

- **Typography scale:** Base body `14px / 1.55`, compact table & chrome UI `13px / 1.45`, monospace `12.5px` with `font-variant-numeric: tabular-nums`, H1 `21px / 1.3` (weight `600`, tracking `-0.015em`), H2 `16px / 1.35` (weight `600`), H3 `14px / 1.4` (weight `600`).
- **Theme persistence:** Respects `prefers-color-scheme` on first visit; manual Light/Dark toggle stores `qsheet:theme` in `localStorage` and updates `document.documentElement.dataset.theme`.

### 2.3 Layout Anatomy

```text
+--------------------+---------------------------------------------+---------------------+
| Inbox Rail (272px) | Topbar: [ [ ] Title · v2 [Diff]   [p] [☀/☾] | JSON Payload Drawer |
| collapsible via `[`|---------------------------------------------| (380px, toggle `p`) |
|                    |                                             |                     |
| Pending (3)        |  Centered Document Sheet                    | Live serialized     |
|  • Auth PR Triage  |  - Standard canvas: max-width 860px         | QsheetResponse JSON |
|  • Icon Matrix     |  - Wide 2D matrix: expands to 100% viewport | + Copy JSON button  |
|  • Q1 RFC Review   |    minus 32px horizontal gutter             |                     |
|                    |                                             |                     |
| Submitted (4)      |---------------------------------------------|                     |
|  ✓ Deploy Plan     | Sticky Footer:                              |                     |
|  ...               |  Autosaved · 2 modified   [Submit] [Submit & Next →]             |
+--------------------+---------------------------------------------+---------------------+
```

- **Inbox Rail:** Persistently available on desktop (`>= 1080px`), collapsible via `[` or header button; slide-over overlay on mobile/tablet (`< 1080px`). Groups canvases into `Pending`, `Submitted`, and `Archived`, showing session grouping when multiple canvases share `session`.
- **Responsive sheet width:** Prose, triage tables, choices, and drafts sit on a centered column up to `1180px` wide (revised 2026-12-21 at the owner's request; was `860px`), with running prose held to a readable measure of about 82ch inside it. When a canvas contains a 2D `qsheet:gallery` matrix, the matrix card breaks out smoothly up to `calc(100vw - rail - 48px)` so 4–6 columns remain legible without cramped thumbnails.
- **Sticky Footer:** Shows quiet autosave status (`Saved`), concise interaction summary when changed (e.g., `3 modified · 1 note`), and primary actions with inline Linear-style keycaps. The Payload drawer (`P`) is opened from the top bar only. The general note is a standing section at the end of the sheet, not a footer toggle.
  - **`Reset`**: after a confirmation dialog, restores every block to the agent's starting state and clears notes, annotations and the general note.
  - **`Dismiss`**: closes without answering (see Dismissal below).
  - **`Submit`** (`⌘↵` / `Ctrl+Enter`): submits current canvas and switches view to submitted confirmation state.
  - **`Submit & Next`** (`⇧⌘↵` / `Shift+Ctrl+Enter`): shown whenever another `pending` canvas exists in the Inbox; submits current canvas and navigates immediately to the next pending item (same session first, then global queue).

### 2.4 Global Keyboard Map

All shortcuts automatically disable while focus is inside `<input>`, `<textarea>`, or `[contenteditable]`. `Esc` blurs inputs, closes open modals/lightboxes, or clears active 2-Up compare pins.

| Context | Key | Action |
|---|---|---|
| Global | `[` | Toggle collapsible Inbox rail |
| Global | `p` | Toggle live JSON Payload drawer |
| Global | `Cmd/Ctrl+Enter` | Submit current canvas |
| Global | `Cmd/Ctrl+Shift+Enter` | Submit & advance to next pending canvas |
| Global | `m` | Annotate selected prose text (or focused prose block) |
| Triage table | `j` / `k` or `↓` / `↑` | Move row focus |
| Triage table | `1`–`9` or `action.key` | Select action on focused row & advance |
| Triage table | `n` / `r` | Focus row note input / toggle rationale sub-row |
| Choice group | `↑` / `↓` (or `←` / `→` in chips) | Move option focus; `Space`/`Enter` selects; `o` focuses `Other` |
| Draft editor | `Cmd/Ctrl+P` / `Cmd/Ctrl+Shift+C` | Toggle Write/Preview / copy draft text |
| 1D Gallery | `←` / `→` / `↑` / `↓` | Move tile focus; `Enter` picks; `Space` opens Lightbox; `n` focuses note; `b` toggles blind labels |
| 2D Matrix | `←` / `→` | Step across **variants** on the same screen |
| 2D Matrix | `↑` / `↓` | Step across **screens** for the same variant |
| 2D Matrix | `Space` | Open 2D Lightbox on focused `(variant, screen)` cell |
| 2D Matrix | `n` | Add or edit inline note on focused `(variant, screen)` screenshot cell |
| 2D Matrix | `c` | Toggle 2-Up Compare (pins focused variant on left, opens Lightbox on exact same screen) |
| 2D Matrix | `Enter` | Pick/toggle the focused variant |
| 2D Matrix | `t` | Transpose matrix axes (Variants × Screens ↔ Screens × Variants) |
| 2D Matrix | `1` / `2` / `3` | Thumbnail density: Compact / Medium / Large |
| Lightbox | `←` / `→` / `↑` / `↓` | Step variants (`←`/`→`) or screens (`↑`/`↓`) in lockstep; `n` focuses screenshot note; `f` Fit vs `1:1`; `c` toggles 2-Up Compare |

### 2.5 Visual Reference Screenshots

Screenshots of the current UI live in `spec-assets/screenshots/`. `spec-assets/reference-ui.html` is the original mockup.

---

## 3. Authoring DSL (`qsheet:*` Fenced Blocks)

qsheet uses **D1: Standard GFM Markdown + typed fenced code blocks (`qsheet:<type>`) with YAML payloads**.

- **Canonical fence namespace:** `qsheet:*` only (`qsheet:triage`, `qsheet:choice`, `qsheet:draft`, `qsheet:gallery`, `qsheet:html`). No legacy `canvas:*` alias is supported; keeping a single namespace avoids dual-grammar ambiguity in `SKILL.md` and linters.
- **Raw-body separator (`---`):** `qsheet:draft` and `qsheet:html` accept either pure YAML (`default: |`) **or** a YAML header block followed by a line containing `---` and raw unescaped body text. If a body itself contains triple backticks, wrap the outer fence in four backticks (```` ````qsheet:draft ````).
- **Strict validation on publish:** `qsheet create`, `qsheet update`, and `qsheet render` parse and validate every `qsheet:*` block before accepting the file. On YAML syntax errors (e.g., unquoted colons) or duplicate block/row IDs, the CLI exits non-zero (`exit 1`) with an exact line number and fix hint so the agent self-corrects in one turn.

### 3.1 Frontmatter Schema

Optional YAML frontmatter at line 1 of the `.md` file (CLI flags `--title`, `--session`, `--mode`, `--tags` override frontmatter values):

```yaml
---
id: pr-triage                  # optional human slug (daemon still assigns non-enumerable g_... URL ID)
title: Friday Auth PR Triage   # displayed in topbar & Inbox
mode: interactive              # interactive (default) | report
session: auth-triage           # optional logical session grouping in Inbox rail
tags: [auth, release]          # optional short labels
allow_general_note: true       # default: true (general note section at the end of the sheet)
---
```

### 3.2 Rich Output Blocks (Non-Interactive)

Rendered outside `qsheet:*` blocks:
- **GFM Markdown:** headings, tables, footnotes, strikethrough, read-only task lists, syntax-highlighted code fences.
- **GitHub Alerts:** `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`.
- **Diagrams & Math:** ```` ```mermaid ```` (Mermaid), ```` ```dot ```` / ```` ```graphviz ```` (`@viz-js/viz` WASM), `$inline$` and `$$display$$` (KaTeX).
- **Local Images & Data URIs:** `![alt](./assets/img.png)` and `data:image/...`. Relative paths resolve against `assetRoot` (the source `.md` file's directory or `--asset-root`) via `/c/:id/files/*`, strictly rejecting traversal outside `assetRoot`.
- **Inline HTML & SVG:** Rendered freely by default (`safeHtml: false`), sanitized with DOMPurify when `--safe-html` or `QSHEET_SAFE_HTML=1` is active.

### 3.3 `qsheet:triage`

Used for PR queues, task triage, alert review, dependency upgrades, and proposed agent actions.

```yaml
id: string                       # required, unique in canvas
title: string                    # optional heading above table
selection: single | multi        # default: single (segmented control); multi = checkboxes
layout: list | table | matrix    # default: list. table = real columns under a header row; matrix = one column per action
allow_notes: boolean             # default: true
note_placeholder: string         # default: "Add note..."
columns:
  - key: string                  # required
    label: string                # required (rendered in Sentence case)
    type: text | markdown | link | badge | number | code  # default: text (text cells render inline markdown; newlines are kept)
actions:                         # required; string shorthand or object
  - value: string
    label: string
    tone: positive | neutral | warn | danger  # optional subtle styling
    key: string                  # optional single-char hotkey when row is focused
rows:
  - id: string                   # required, unique in block, stable across revisions
    cells: { <col_key>: string | number }
    default: string | string[]   # optional AI preselection (soft neutral active fill)
    rationale: string            # optional; expandable via subtle info icon or `r`
    detail: string               # optional inline-markdown second line under the row
    group: string                # optional subheading; rows cluster under it by first appearance
    options: { <action>: string } # optional per-action cell text, shown in layout: matrix
    note_placeholder: string
    disabled: boolean            # optional read-only context row
```

**Copy-pasteable example:**

````markdown
```qsheet:triage
id: pr_triage
actions:
  - { value: approve, label: Approve, tone: positive, key: a }
  - { value: comment, label: Comment, tone: neutral, key: c }
  - { value: defer, label: Defer, tone: warn, key: d }
  - { value: close, label: Close, tone: danger, key: x }
allow_notes: true
columns:
  - { key: pr, label: PR, type: markdown }
  - { key: author, label: Author, type: text }
  - { key: risk, label: Risk, type: badge }
  - { key: summary, label: Summary, type: text }
rows:
  - id: pr-412
    cells:
      pr: "[#412](https://github.com/acme/api/pull/412)"
      author: "@maya"
      risk: low
      summary: "Rotate refresh tokens on password reset"
    default: approve
    rationale: "Unit and integration tests pass; scoped to AuthService."
  - id: pr-418
    cells:
      pr: "[#418](https://github.com/acme/api/pull/418)"
      author: "@devon"
      risk: high
      summary: "Switch JWT signing from RS256 to EdDSA"
    default: comment
    rationale: "Missing key-rotation fallback for mobile clients older than v4.2."
```
````

**Behavior:**
- Header filter chips: `All`, `Needs input` (rows the user has not acted on yet, including untouched AI preselections, plus rows flagged for review), `Modified` (user-overridden rows), plus a quiet `Reset` link shown only when at least one row has been modified.
- Preselected rows render with the soft neutral active button (`--ai-active-bg`). Acting on a row (changing it, or confirming the preselection) switches the chosen button to solid teal (`--teal`) and adds a `3px solid var(--teal)` left bar to the row; choice blocks show the same bar once answered. Clicking the already-preselected action confirms it explicitly (`untouched: false`, `source: "ai_default"`). Clicking an already-chosen action again clears it (single selection); choice blocks follow the same rule, and multi-select options render as checkboxes.

### 3.4 `qsheet:choice`

Used for architecture forks, rollout decisions, priority picks, and multi-select attribute chips.

```yaml
id: string                       # required, unique
prompt: string                   # required (inline Markdown allowed)
mode: single | multi             # default: single
layout: list | chips             # default: list
required: boolean                # default: true for single, false for multi
default: string | string[]       # optional AI preselection
rationale: string                # optional muted line beneath prompt
allow_other: boolean             # default: false
other_placeholder: string        # default: "Other..."
options:
  - value: string                # required
    label: string                # required
    description: string          # optional secondary line
    badge: string                # optional quiet tag
```

**Copy-pasteable example:**

````markdown
```qsheet:choice
id: rollout_strategy
prompt: "How should we roll out the approved auth changes?"
mode: single
default: canary
rationale: "Canary catches token-store regressions before the 14:00 PT freeze."
allow_other: true
other_placeholder: "Describe custom rollout window..."
options:
  - { value: canary, label: "10% canary for 2h", description: "Auto-promote if p99 error rate < 0.1%." }
  - { value: all, label: "100% immediate deploy", description: "Skip canary to clear queue before noon." }
  - { value: monday, label: "Hold until Monday post-freeze", description: "Merge now, deploy Monday 09:00 PT." }
```
````

### 3.5 `qsheet:draft`

Used for Slack messages, emails, commit messages, PR comments, and steering prompts.

```yaml
id: string                       # required, unique
label: string                    # required
format: plain | markdown         # default: plain
preview: none | tabs | split     # default: none for plain, tabs for markdown
rows: number                     # default: 6 (auto-grows)
required: boolean                # default: false
copy_button: boolean             # default: true
placeholder: string
default: string                  # optional; or place raw text after `---`
```

**Copy-pasteable example (with `---` raw body):**

````markdown
```qsheet:draft
id: slack_update
label: "Draft message for #eng-releases"
format: markdown
preview: tabs
---
Quick heads-up ahead of the **14:00 PT deploy freeze**:

- Shipping `#412` (refresh token rotation) via 10% canary in `AuthService`.
- Holding `#418` pending client compatibility checks.
```
````

**Behavior:**
- When `format: markdown`, renders a compact formatting toolbar (Bold, Italic, Code, List, Link) + `Write | Preview` tabs + `Diff` toggle (comparing current text against `default`, shown once edited) + `Reset` + `Copy`.

### 3.6 `qsheet:gallery` (1D Variant Grid + 2D Variant × Screen Matrix)

`qsheet:gallery` supports **two first-class layouts** using one unified block type:
1. **1D Variant Grid** (omits `rows`; each variant provides a single `src` image).
2. **2D Comparison Matrix** (includes `rows`; each variant provides an `images` map of `row_id -> src`, built for comparing 20–40+ screenshots across variants × screens/states).

```yaml
id: string                       # required, unique
prompt: string                   # optional
mode: single | multi             # default: single
blind: boolean                   # default: false (masks labels/subtitles/meta as Option A/B/C)
allow_unblind: boolean           # default: false (shows Reveal labels toggle `b`)
default: string | string[]       # optional AI preselection (hidden visually while blind=true)
rationale: string                # optional
allow_variant_notes: boolean     # default: true
allow_cell_notes: boolean        # default: true in 2D matrix mode (comment on any individual screenshot in grid or Lightbox)
allow_overall_note: boolean      # default: true

# --- 1D Grid options (used when `rows` is omitted) ---
columns: 2 | 3 | 4               # default: auto (fits variant count up to 3)

# --- 2D Matrix options (activated when `rows` is present) ---
default_axis: variants_as_columns | screens_as_columns  # default: variants_as_columns
density: compact | medium | large  # default: medium
rows:                            # presence activates 2D Matrix mode
  - id: string                   # required, unique within block
    label: string                # required (sticky row header)
    description: string          # optional quiet subtitle

# --- Variants (required in both modes) ---
variants:
  - id: string                   # required, unique within block
    label: string                # required (masked as Option A/B/C in blind mode)
    subtitle: string             # optional (masked in blind mode)
    caption: string              # optional (1D mode; masked in blind mode)
    meta: { <k>: string }        # optional key-value specs (masked in blind mode)
    src: string                  # required in 1D mode (relative path or data URI)
    images:                      # required in 2D mode
      <row_id>: string           # relative path or data URI; omitted row_id renders quiet "Not captured"
```

**Example 1 — 1D Variant Grid:**

````markdown
```qsheet:gallery
id: banner_variant
prompt: "Pick the release-notes header graphic"
mode: single
columns: 3
default: v2
rationale: "Architecture tint matches the Mermaid diagram without heavy dark chrome."
allow_variant_notes: true
variants:
  - { id: v1, src: "./assets/banner-minimal.png", label: "Minimal typographic" }
  - { id: v2, src: "./assets/banner-diagram.png", label: "Architecture tint" }
  - { id: v3, src: "./assets/banner-dark.png", label: "Dark mode high-contrast" }
```
````

**Example 2 — 2D Variant × Screen Comparison Matrix (4 variants × 8 screens = 32 screenshots):**

````markdown
```qsheet:gallery
id: settings_redesign
prompt: "Compare the 4 visual directions across all 8 app screens"
mode: single
blind: true
allow_unblind: true
density: medium
default_axis: variants_as_columns
allow_variant_notes: true
allow_cell_notes: true
rows:
  - { id: home, label: "Home feed", description: "Default landing state" }
  - { id: detail, label: "Item detail", description: "Long-form reader" }
  - { id: search, label: "Search results", description: "Active query + filters" }
  - { id: empty, label: "Empty state", description: "First-run onboarding" }
  - { id: settings, label: "Settings", description: "Grouped preferences" }
  - { id: billing, label: "Billing", description: "Plan & invoices" }
  - { id: modal, label: "Confirm dialog", description: "Destructive action" }
  - { id: mobile, label: "Mobile 390px", description: "Narrow viewport" }
variants:
  - id: dir-a
    label: "Slate minimal"
    subtitle: "Tighter 13px grid, hairline rules"
    images:
      home: "./shots/a-home.png"
      detail: "./shots/a-detail.png"
      search: "./shots/a-search.png"
      empty: "./shots/a-empty.png"
      settings: "./shots/a-settings.png"
      billing: "./shots/a-billing.png"
      modal: "./shots/a-modal.png"
      mobile: "./shots/a-mobile.png"
  - id: dir-b
    label: "Soft cards"
    subtitle: "Elevated panels on stone canvas"
    images:
      home: "./shots/b-home.png"
      detail: "./shots/b-detail.png"
      search: "./shots/b-search.png"
      empty: "./shots/b-empty.png"
      settings: "./shots/b-settings.png"
      billing: "./shots/b-billing.png"
      modal: "./shots/b-modal.png"
      mobile: "./shots/b-mobile.png"
  - id: dir-c
    label: "High contrast"
    subtitle: "Strong ink hierarchy, crisp borders"
    images:
      home: "./shots/c-home.png"
      detail: "./shots/c-detail.png"
      search: "./shots/c-search.png"
      empty: "./shots/c-empty.png"
      settings: "./shots/c-settings.png"
      billing: "./shots/c-billing.png"
      modal: "./shots/c-modal.png"
      mobile: "./shots/c-mobile.png"
  - id: dir-d
    label: "Split rail"
    subtitle: "Persistent left navigation + sheet"
    images:
      home: "./shots/d-home.png"
      detail: "./shots/d-detail.png"
      search: "./shots/d-search.png"
      empty: "./shots/d-empty.png"
      settings: "./shots/d-settings.png"
      billing: "./shots/d-billing.png"
      modal: "./shots/d-modal.png"
      mobile: "./shots/d-mobile.png"
```
````

**2D Matrix UX & Lightbox Specifications:**
- **Toolbar:** `Compact | Medium | Large` thumbnail density, `Transpose` (`T`), `Blind labels` (`B`, when `blind` or `allow_unblind` is set), and `Compare 2-Up` (`C`) with inline Linear-style `<kbd>` keycaps.
- **Sticky headers & per-screenshot notes:** Column headers stick to top of the matrix scroll viewport (showing variant title/subtitle, `Select` button, and inline per-variant note); row headers stick to the left edge (showing screen label + description). Every individual `(variant, screen)` screenshot cell supports its own comment (hover/focus trigger or `N` opens an inline note editor right beneath the thumbnail, and the same note is editable live inside the 2D Lightbox). Transposing swaps sticky top vs. sticky left without losing picks or notes.
- **Lazy image decoding:** All matrix thumbnails use `loading="lazy" decoding="async"` with fixed aspect-ratio containers so 40+ full-resolution screenshots scroll at 60 fps without layout thrash.
- **Blind mode:** Deterministically shuffles variant display order seeded by `sha256(canvas_id + ":" + revision + ":" + block_id)` so page refresh never jumps columns. Hides `label`, `subtitle`, `caption`, `meta`, and any AI preselection highlight until unblinded. Returned JSON always maps picks back to real `variant.id` values and records `blind_order`.
- **2D Lightbox + Lockstep 2-Up Compare:**
  - `Space` (or clicking any thumbnail) opens the Lightbox on `(variant, screen)`.
  - Inside Lightbox: `←`/`→` switches variant on the **exact same screen**; `↑`/`↓` switches screen for the **exact same variant**; `f` toggles Fit vs `1:1` pixel zoom; `Enter` picks the viewed variant.
  - Pressing `c` (either in the Matrix or Lightbox) pins the current variant to the left pane and opens **2-Up Side-by-Side Compare** on the exact same screen. Stepping `↑`/`↓` advances **both panes together** to the next screen; stepping `←`/`→` cycles the right-hand comparison variant against the pinned variant.

### 3.7 `qsheet:html` (Sandboxed Escape Hatch)

For one-off micro-widgets (audio A/B players, 2D tradeoff sliders, interactive SVG maps):

```yaml
id: string                       # required, unique
label: string                    # optional header above iframe
default: any                     # optional JSON-serializable initial value
height: number                   # optional initial height in px (auto-resized via ResizeObserver)
---
<raw HTML + CSS + JS fragment>
```

- **Isolation:** Rendered inside `<iframe sandbox="allow-scripts" srcdoc="...">` (no `allow-same-origin`; cannot read cookies, `localStorage`, or parent DOM).
- **Injected Bridge API (`window.qsheet`):**
  - `window.qsheet.initialValue`: read-only restored value or `default`.
  - `window.qsheet.setValue(value, meta?)`: JSON-clones and posts state to parent (capped at **64 KB**; throws in iframe console on non-serializable or oversized payloads). Marks block `source: "user_override"` (if `default` existed and differs) or `"user_input"`.
  - `window.qsheet.resize(heightPx?)`: auto-invoked via `ResizeObserver` on `document.body`, also manually callable.

### 3.8 `mode: report` & Inline Markdown Annotations

- Set `mode: report` in frontmatter for specs, memos, plans, or debriefs with no required form blocks. Footer primary button reads `Done` (0 annotations) or `Send N annotations` (N > 0).
- **Deterministic block anchors:** Every prose element outside `qsheet:*` (headings, paragraphs, list items, code blocks, alerts, Mermaid/DOT diagrams) receives a deterministic `block_id` computed from slugified heading path + element kind + 1-based ordinal (e.g., `rollout-plan/p1`, `open-auth-prs/mermaid-1`). Authors may pin a custom anchor via `<!-- anchor: deploy-freeze -->`.
- **Annotation UX (works in both `interactive` and `report` modes):**
  - Hovering any prose block shows a quiet `+` trigger in the right margin.
  - Selecting text pops a compact `Annotate (m)` button capturing the exact `quote`.
  - Margin card supports free-text `comment` plus optional intent tag (`change | question | nit | approve`).

---

## 4. Versioning, Revisions & Multi-Canvas Session State Machine

### 4.1 On-Disk Store Layout

All state lives as plain, human-inspectable files under `$XDG_STATE_HOME/qsheet` (default `~/.local/state/qsheet`, override via `QSHEET_DIR` or `--store`):

```text
~/.local/state/qsheet/
├── config.json                       # Optional user overrides { port, publicUrl, safeHtml, token }
├── daemon.json                       # { pid, port, version, startedAt }
├── daemon.lock                       # Advisory spawn lock (O_EXCL)
├── daemon.log                        # Append-only daemon stderr log
└── canvases/
    └── g_9f4k2m8p1x7q3r2n/           # 96-bit random base32 ID (non-enumerable)
        ├── meta.json                 # { id, slug, title, session, cwd, mode, status, currentRev, assetRoot, tags, createdAt, updatedAt }
        ├── revisions/
        │   ├── v1.md                 # Immutable Markdown snapshot
        │   ├── v2.md                 # Revised Markdown snapshot
        │   └── v2.diff.json          # Structural diff + sig map vs v1
        ├── latest.md                 # Atomic copy of current revision
        ├── draft.json                # Debounced browser autosave { rev, updatedAt, blocks, annotations, general_note }
        └── submissions/
            ├── v1-20261214T182210Z.json   # Immutable QsheetResponse payload
            └── v2-20261214T184005Z.json
```

**Atomicity rule:** Every JSON and Markdown write uses `writeFile(<target>.tmp.<pid>.<rand>) -> rename(tmp, target)` so `fs.watch`, SSE readers, and concurrent CLI invocations never observe truncated files.

### 4.2 In-Place Revisions (`v1 → v2 → vN`)

Pushed via `qsheet update <id> <file|-> [--note "..."]`. The daemon writes `revisions/v<N>.md`, computes `revisions/v<N>.diff.json` against `v<N-1>.md`, updates `meta.json` (`currentRev = N`, `status = "pending"`), and broadcasts `canvas.updated` over SSE.

**Structural diffing:**
- **Prose blocks:** Myers diff by Markdown block, toggled behind `Diff vs v(N-1)` in the topbar (green left rule = added, amber = modified, collapsible strikethrough = removed).
- **Interactive units:** Matched by stable `id` (block `id`, plus row `id` in `qsheet:triage` and variant `id` / row `id` in `qsheet:gallery`).
- **Prompt signature (`sig`):** `sha256` of normalized prompt/question text + allowed option values/labels + row cell content (excluding `default` and `rationale`).

**Exact answer-preservation rules:**

| Condition (`v(N-1)` → `vN`) | Carry-forward behavior | UI treatment in `vN` |
|---|---|---|
| Same `id`, same `sig`, prior answer was `user_override` or `user_input` | **Preserve user value** (`carried_from_revision: N-1`). Never overwrite with new AI default. | Value kept in place; subtle inline note if AI default changed (`New suggestion: X`). |
| Same `id`, same `sig`, prior answer was untouched `ai_default` and agent changed `default` | **Adopt new AI default.** | Updated neutral preselection. |
| Same `id`, **changed `sig`** (prompt, options, or row summary changed) | If prior value is still in option domain: keep value with `needs_review: true`. If invalid: clear it. | Amber left accent + expandable diff popover showing what changed. |
| New `id` in `vN` | Fresh field (with AI default if provided). | Quiet `New in vN` inline marker when Diff toggle is on. |
| Removed `id` | Omitted from `vN` form; still readable under read-only `v(N-1)` revision tab. | Visible in `v(N-1)` history tab only. |
| Inline prose annotations | Re-anchored by `(block_id, quote)`. If target prose changed, keep attached with `Text edited in vN` + one-click `Resolve`. | Margin card stays attached until resolved. |

**Mid-edit safety:** If `draft.json` contains unsaved edits for `v(N-1)` when `vN` arrives via SSE, the UI does **not** reload destructively. It displays a non-blocking top strip: `"Revision vN available — Load vN (preserving your K edits)"`, merging `draft.json` through the exact table above.

### 4.3 Multi-Canvas Sessions

Two distinct agent operations:
- **Revise in place (`qsheet update <id> <file>`):** Same decision surface iterating `v1 → v2`.
- **Create next stage (`qsheet create <file> --session <session>`):** Appends a new canvas under the same `session` group in the Inbox rail (e.g., `01 PR Triage` → `02 Rollout Plan` → `03 Post-Merge Report`). Prior submitted canvases remain clickable in read-only mode so the user can check earlier decisions while completing the current canvas.

---

## 5. Agent Response Contract

### 5.1 Attribution Semantics

Every answerable field records provenance explicitly:
- `source: "ai_default" | "user_override" | "user_input"`
  - `"ai_default"`: final value equals the block/row's `default` (either submitted untouched or explicitly clicked to confirm).
  - `"user_override"`: block/row had a `default` and the user changed it (`ai_default` is echoed alongside).
  - `"user_input"`: block/row had no `default` (notes, un-defaulted choices, custom HTML inputs).
- `untouched: boolean` — `true` if the user never interacted with the field before submitting; `false` if clicked, typed, or edited.
- `carried_from_revision?: number` — set when preserved from an earlier revision.

### 5.2 TypeScript / JSON Schema (`schema_version: "1.0"`)

```ts
export type ValueSource = "ai_default" | "user_override" | "user_input";

export interface AnswerField<T> {
  value: T;
  source: ValueSource;
  untouched: boolean;
  ai_default?: T;
  confirmed?: string[];   // multi-select only: checked values the user clicked; other checked values are untouched AI suggestions
  carried_from_revision?: number;
}

export type BlockResponse =
  | {
      type: "triage";
      rows: Record<string, { action: AnswerField<string | string[]>; note: AnswerField<string> }>;
    }
  | {
      type: "choice";
      value: string | string[];
      other_text?: string;
      source: ValueSource;
      untouched: boolean;
      ai_default?: string | string[];
      carried_from_revision?: number;
    }
  | {
      type: "draft";
      value: string;
      source: ValueSource;
      untouched: boolean;
      edited: boolean;
      ai_default?: string;
      carried_from_revision?: number;
    }
  | {
      type: "gallery";
      layout: "grid" | "matrix";
      value: string | string[];
      source: ValueSource;
      untouched: boolean;
      ai_default?: string | string[];
      blind_order?: string[];
      variant_notes: Record<string, string>;
      cell_notes?: Record<string, string>; // 2D matrix only, keyed as "<variant_id>:<row_id>"
      overall_note: string;
      carried_from_revision?: number;
    }
  | {
      type: "html";
      value: unknown;
      meta?: Record<string, unknown>;
      source: ValueSource;
      untouched: boolean;
      ai_default?: unknown;
    };

export interface InlineAnnotation {
  id: string;
  block_id: string;
  heading_path: string[];
  quote?: string;
  tag?: "change" | "question" | "nit" | "approve";
  comment: string;
}

export interface QsheetResponse {
  schema_version: "1.0";
  canvas_id: string;
  slug?: string;
  session?: string;
  revision: number;
  status: "submitted" | "cancelled" | "timeout";
  submitted_at: string; // ISO-8601
  duration_ms: number;
  summary_stats: {
    total_fields: number;
    ai_default_untouched: number;
    ai_default_confirmed: number;
    user_overrides: number;
    user_inputs: number;
    annotations: number;
  };
  blocks: Record<string, BlockResponse>;
  annotations: InlineAnnotation[];
  general_note: string;
}
```

**2D Matrix `gallery` response example:**

```json
{
  "settings_redesign": {
    "type": "gallery",
    "layout": "matrix",
    "value": "dir-d",
    "source": "user_input",
    "untouched": false,
    "blind_order": ["dir-b", "dir-d", "dir-a", "dir-c"],
    "variant_notes": {
      "dir-d": "Split rail handles Settings and Billing much better than stacked cards.",
      "dir-b": "Too much nested card padding on Mobile 390px."
    },
    "cell_notes": {
      "dir-d:empty": "Tighten vertical spacing above the primary CTA."
    },
    "overall_note": "Go with Option B (dir-d) and adopt dir-c's border contrast on inputs."
  }
}
```

### 5.3 Compact Delta-First Markdown Summary (`--format markdown`)

Persisting full JSON on disk while returning a compact delta-first Markdown view via `qsheet read <id> --format markdown` cuts agent context overhead by ~75% (typically ~150 tokens vs. ~750 tokens for full JSON):

```markdown
<!-- qsheet-response: g_9f4k2m8p1x7q3r2n@v1 status=submitted -->
## qsheet Response: Friday Auth PR Triage (`g_9f4k2m8p1x7q3r2n` v1)

### Overrides & User Input
- `pr_triage` / `pr-418`: `close` (overrode AI default `comment`) — Note: "Hold EdDSA for Q1; ask Devon to re-target."
- `pr_triage` / `pr-421`: `defer` (AI default, untouched) — Note: "Ping #infra for cron owner."
- `rollout_strategy`: `other` (overrode AI default `canary`) — "25% canary for 45m before 13:30 PT"
- `settings_redesign` (matrix): `dir-d` — Note: "Split rail handles Settings and Billing much better."
  - Cell `dir-d:empty`: "Tighten vertical spacing above the primary CTA."

### Unchanged AI Defaults
- `pr_triage` / `pr-412`: `approve` (untouched)

### Inline Annotations (1)
- `[change]` `top/callout-warning-1` ("Anything merged after 13:30 PT waits until Monday."): Freeze moved to 15:00 PT per #eng-releases.

Full JSON: `~/.local/state/qsheet/canvases/g_9f4k2m8p1x7q3r2n/submissions/v1-20261214T182210Z.json`
```

**Edge-case guardrails:**
- **Required fields never deadlock:** Submitting with missing `required: true` fields scrolls to and highlights the first missing field, with a quiet secondary `Submit anyway` escape button so the user is never trapped by an over-eager agent.
- **Dismissal:** Clicking `Dismiss` or closing while watching preserves `draft.json` intact; explicit dismissal writes `status: "cancelled"` (CLI exit code `2`). A dismissed canvas loads read-only with `Undo dismiss`, which returns it to `pending` (`POST /api/canvases/:id/reopen`) with the draft restored; a later submit is delivered as a new submission.

---

## 6. Runtime Architecture, HTTP/SSE API, Static Compiler & Localhost Security

qsheet uses **A3: Hybrid Static HTML Compiler + Optional Singleton Live Daemon**, implemented in **Node 22+ zero-runtime-dependency ESM** (`node:http`, `node:fs`, `node:crypto`, `node:child_process`).

### 6.1 Dual-Mode Transport (`web/src/transport.js`)

One frontend bundle serves both live daemon sessions and serverless static `.html` outputs via `window.__QSHEET_BOOT__`:

- **Live mode (`mode: "live"`):** `PUT ./api/canvases/:id/draft`, `POST ./api/canvases/:id/submit`, and `EventSource("./api/canvases/:id/events")` / `EventSource("./api/events")`. All fetches send `Content-Type: application/json` and `X-Qsheet-Request: 1`.
- **Static mode (`mode: "static"`):** Drafts persist to `localStorage` under `qsheet:draft:<docHash>`. Clicking **Submit** opens the Payload Drawer with the exact `QsheetResponse` v1.0 JSON, **Copy JSON for Agent**, and **Download `.response.json`**.

### 6.2 Lazy Singleton Daemon Lifecycle

- Binds strictly to `127.0.0.1:4242` (configurable via `QSHEET_PORT` or `config.json`). Never binds `0.0.0.0` by default.
- First `qsheet create` checks `GET http://127.0.0.1:<port>/api/health`. If unreachable, acquires `daemon.lock` (`O_EXCL`, 3 s timeout, stale-lock cleanup if PID dead), spawns detached `daemon.mjs`, waits up to 2.5 s for `/api/health`, and releases the lock.
- **Version-skew auto-upgrade:** `/api/health` returns `{ ok: true, version, pid, uptimeMs }`. If CLI `version !== daemon.version` and no submission is mid-flight, CLI sends `POST /api/admin/shutdown` and spawns the updated daemon cleanly.

### 6.3 HTTP & SSE Endpoints

All URLs in HTML/JS are root-relative or document-relative (zero hardcoded origins).

| Method & Path | Purpose |
|---|---|
| `GET /` | Multi-session Inbox UI |
| `GET /c/:id` | Canvas viewer (`?rev=N` for read-only historical revision) |
| `GET /c/:id/files/*` | Scoped read-only local image/asset server (realpath-jailed inside `meta.assetRoot`) |
| `GET /assets/*` | Bundled `core.js`, `core.css`, and lazy chunks (`vendor/{mermaid,viz,katex,dompurify}.js`) |
| `GET /api/health` | Daemon health, version, PID, pending count |
| `GET /api/canvases` | List canvases (`?status=pending\|submitted\|archived\|all&session=...`) |
| `GET /api/canvases/:id` | Canvas metadata, current/requested revision Markdown, diff JSON, draft, latest submission |
| `PUT /api/canvases/:id/draft` | Debounced autosave of partial answers/annotations to `draft.json` |
| `POST /api/canvases/:id/submit` | Validates + atomically writes `submissions/v<rev>-<ts>.json`, removes `draft.json`, broadcasts `submitted` SSE |
| `POST /api/canvases/:id/archive` | Marks canvas `archived`, broadcasts `archived` SSE |
| `GET /api/events` | Global SSE stream (`canvas.created`, `canvas.updated`, `canvas.submitted`, `canvas.archived`) |
| `GET /api/canvases/:id/events` | Per-canvas SSE stream powering live revision banner & `qsheet watch <id>` |

### 6.4 Static Compiler (`qsheet render --static`)

- Parses Markdown and inspects fenced code languages and math delimiters.
- Inlines `dist/core.js` + `dist/core.css` (~55 KB) plus **only** the vendor engines actually used by the document (`mermaid`, `viz`, `katex`, `dompurify`), plus local image paths optionally inlined as base64 data URIs (`--inline-images`, default `true` in `--static`).
- Plain Markdown + interactive widgets compiles to ~65–75 KB single HTML file. Optional `--assets-dir <dir>` keeps heavy vendor chunks external and browser-cacheable for GitHub Pages.

### 6.5 Localhost Security Middleware (`cli/security.mjs`)

Protects against cross-tab CSRF (malicious website submitting fake approvals to `127.0.0.1:4242`) and DNS rebinding (`evil.com` → `127.0.0.1`) with zero UX friction:

1. **Strict `Host` allowlist:** Accepts only `127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`, and the exact `host` parsed from `QSHEET_PUBLIC_URL` (if set). All other `Host` headers return `403`.
2. **Mutating-request CSRF gate (`POST`/`PUT`/`DELETE`):**
   - Requires `X-Qsheet-Request: 1` AND `Content-Type: application/json` (forces CORS preflight; server never sets `Access-Control-Allow-Origin`).
   - Validates `Origin` against allowed origins when present.
   - Rejects `Sec-Fetch-Site` values other than `same-origin` or `none`.
3. **Non-enumerable IDs:** `g_` + 16 base32 chars from `crypto.randomBytes(12)` (96 bits of entropy).
4. **Baseline headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: SAMEORIGIN`, and `Content-Security-Policy` forbidding external network requests (`connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:`).
5. **Opt-in safe HTML (`--safe-html` / `QSHEET_SAFE_HTML=1`):** Enables DOMPurify sanitization on prose HTML/SVG and tightens CSP (`script-src 'self'`).
6. **Optional bearer-to-cookie token (`QSHEET_TOKEN` / `--auth-token`):** For shared boxes or non-Tailscale proxies. `qsheet create` appends `?t=<token>`; first GET verifies via `crypto.timingSafeEqual`, sets `HttpOnly; SameSite=Lax` (`; Secure` over HTTPS) cookie `qsheet_auth`, and redirects `302 /c/:id` to strip the token from URL history and screenshots. All `/api/*` calls require `qsheet_auth` cookie or `Authorization: Bearer <token>`.

---

## 7. CLI Reference, Cross-Harness Integration & Tailscale Transparency

### 7.1 CLI Command Set

```bash
# Create a new canvas from file or stdin; validates DSL; lazily boots daemon unless --no-serve
qsheet create <file|-> [--title "..."] [--session <id>] [--mode interactive|report] \
  [--asset-root <dir>] [--tags a,b] [--store <dir>] [--public-url <url>] [--open] [--json]

# Push a new revision (v2, v3...) in-place; computes diff; notifies open browser tabs via SSE
qsheet update <id> <file|-> [--note "v2: added CI logs"] [--asset-root <dir>] [--json]

# Read metadata, source, draft, or submission directly from disk (works even if daemon is stopped)
qsheet read <id> [--rev latest|1] [--submission latest|all] [--include-source] \
  [--format markdown|json|both]

# List canvases across sessions (pending first by default)
qsheet list [--pending|--submitted|--archived|--all] [--session <id>] [--json]

# Stream NDJSON lifecycle events to stdout; diagnostics to stderr only
qsheet watch <id> [--once] [--quiet-start] [--since-rev <N>] [--after <iso>] \
  [--events submit,draft,update] [--timeout <sec>] [--format json|markdown]
qsheet watch --all [--session <id>] [--quiet-start] [--events submit,create] [--timeout 0]

# Archive a processed canvas
qsheet archive <id>

# Compile standalone serverless HTML (never starts daemon)
qsheet render <file|-> --static -o <out.html> [--title "..."] [--safe-html] \
  [--inline-images|--no-inline-images] [--assets-dir <dir>]

# Daemon, config, and diagnostics
qsheet serve [--port 4242] [--daemon|--foreground|--status|--stop]
qsheet config <get|set|unset|list> [key] [value]
qsheet doctor
```

**Replay-on-start guarantee (zero create→watch race):** On startup, `qsheet watch <id> --since-rev <N>` inspects `submissions/` on disk *before* opening SSE. If a submission for `rev >= N` already exists, it emits the `submitted` NDJSON line immediately and exits `0` when `--once` is set. If HTTP SSE is unreachable (e.g. inside a network sandbox), `qsheet watch` transparently falls back to `fs.watch` on `submissions/`.

**NDJSON stdout format (`qsheet watch`):**

```json
{"event":"submitted","id":"g_9f4k2m8p1x7q3r2n","rev":1,"submissionId":"v1-20261214T182210Z","path":"/Users/dev/.local/state/qsheet/canvases/g_9f4k2m8p1x7q3r2n/submissions/v1-20261214T182210Z.json","summary":"2 overrides, 1 note, 1 annotation"}
```

### 7.2 Cross-Harness Integration

#### Claude Code (P0) — `SKILL.md` + `Monitor` Tool
1. Agent writes a `.md` canvas file and calls `qsheet create <file> --title "..." --session "$CLAUDE_SESSION_ID" --json`.
2. Agent launches a non-blocking `Monitor` tool call on:
   ```bash
   qsheet watch <id> --once --quiet-start --since-rev <rev>
   ```
   (`--quiet-start` suppresses startup output so Claude burns zero tokens while the user thinks. For multi-canvas sessions, run one `Monitor` with `qsheet watch --all --session "$CLAUDE_SESSION_ID" --quiet-start`.)
3. Agent shares only the returned `url` (and `inbox` URL if multiple canvases are pending) and ends its turn.
4. When the user clicks Submit, `Monitor` wakes Claude instantly; Claude runs `qsheet read <id> --format markdown` if it wants the formatted delta summary, or uses the payload directly.
5. **Crash / resume recovery:** If the session restarts, the agent never re-creates the canvas first — it runs `qsheet list --submitted --json` and `qsheet read <id> --format markdown` straight from disk.
6. **Plugin zero-global-install fallback:** `SKILL.md` resolves the binary as `command -v qsheet || echo "node \"$CLAUDE_PLUGIN_ROOT/bin/qsheet.mjs\""`, so `/plugin install qsheet@qsheet` works immediately without requiring `npm i -g`.

#### Codex
- Loads `.agents/skills/qsheet/SKILL.md`.
- Supports workspace-local store (`--store ./.qsheet` or `QSHEET_DIR`) and pure `fs.watch` fallback when Codex's `workspace-write` sandbox blocks loopback HTTP.
- Default non-blocking flow: Turn 1 runs `qsheet create` and prints the URL; user submits in browser and replies; Turn 2 runs `qsheet read <id> --format markdown`.
- Strict no-loopback fallback: `qsheet render spec.md --static -o .qsheet/spec.html`.

#### Pi
- Loads `.agents/skills/qsheet/SKILL.md` directly via bash.
- Ships an optional ~65-line extension (`adapters/pi/qsheet.ts`) that tails `qsheet watch --all --quiet-start` to display a quiet footer badge (`qsheet: 2 pending`) and registers a typed `qsheet_present` tool calling `qsheet create` / `qsheet update` over stdin.

### 7.3 Localhost & Tailscale Remote Transparency

- **One stable loopback port (`127.0.0.1:4242`):** Compatible with macOS Application Firewall and single-rule Tailscale Serve or SSH tunneling:
  ```bash
  # Tailnet-only HTTPS on dedicated non-443 port (never touches :443, never uses funnel)
  tailscale serve --bg --https=8443 http://127.0.0.1:4242
  qsheet config set publicUrl https://<node>.tailxxxx.ts.net:8443

  # Or SSH tunnel from laptop:
  ssh -N -L 4242:127.0.0.1:4242 <user>@<host>
  ```
- **Public URL precedence:** `--public-url` flag > `QSHEET_PUBLIC_URL` env > `config.json` `publicUrl` > opt-in `"publicUrl": "auto"` (scans `tailscale serve status --json` for a proxy to `127.0.0.1:<port>`) > fallback `http://127.0.0.1:<port>`.
- **`qsheet create --json` returns both `url` and `localUrl`** plus `inbox`, so remote users can fall back to an SSH tunnel immediately if `.ts.net` MagicDNS flakes.
- **`qsheet doctor` checks:** Node >= 22, port availability / daemon health, `publicUrl` reachability, whether `SSH_CONNECTION` is set without `publicUrl`, and explicitly warns if `tailscale funnel` (public internet) is pointed at `QSHEET_PORT`.

---

## 8. Repository Layout, Pinned Bundle, Distribution & Demo

### 8.1 Canonical Repository Structure

```text
qsheet/
├── .claude-plugin/
│   ├── marketplace.json             # /plugin marketplace add <owner>/qsheet
│   └── plugin.json                  # Claude Code plugin manifest
├── skills/
│   └── qsheet/
│       ├── SKILL.md                 # Cross-harness instructions (Claude Code P0, Codex, Pi)
│       └── references/
│           └── syntax.md            # Compact qsheet:* YAML & 2D matrix cheat sheet
├── bin/
│   └── qsheet.mjs                   # #!/usr/bin/env node CLI entrypoint
├── cli/                             # Zero-dependency Node 22+ ESM core (~650 LOC)
│   ├── commands.mjs                 # create, update, read, list, watch, archive, render, serve, config, doctor
│   ├── daemon.mjs                   # Singleton HTTP + SSE server + scoped /files/ handler
│   ├── store.mjs                    # Atomic file store + revision diff/sig computation
│   ├── dsl-parser.mjs               # Frontmatter + qsheet:* validator + YAML parser (zero dep or vendored)
│   ├── summary.mjs                  # Delta-first Markdown summary formatter
│   ├── security.mjs                 # Host/Origin/X-Qsheet-Request gate + optional token cookie
│   ├── static-compiler.mjs          # Selective engine inliner for --static HTML
│   └── tailscale.mjs                # Public URL resolution + doctor checks
├── web/                             # Frontend source (pinned build-time deps -> dist/)
│   ├── package.json                 # Exact pins: marked, js-yaml, prismjs, mermaid, @viz-js/viz, katex, dompurify, esbuild
│   ├── pnpm-lock.yaml
│   ├── build.mjs                    # ~50-line esbuild script outputting dist/
│   └── src/
│       ├── app.js                   # Shell, theme, revision banner, keyboard router, payload drawer
│       ├── renderer.js              # GFM + alerts + anchors + lazy diagram/math loader
│       ├── blocks/
│       │   ├── triage.js            # qsheet:triage
│       │   ├── choice.js            # qsheet:choice
│       │   ├── draft.js             # qsheet:draft (Write/Preview/Diff)
│       │   ├── gallery.js           # qsheet:gallery (1D grid + 2D matrix + 2D Lightbox + 2-Up)
│       │   ├── html-sandbox.js      # qsheet:html iframe + window.qsheet bridge
│       │   └── annotations.js       # Inline prose annotations + text-selection popover
│       ├── inbox.js                 # Collapsible rail + full Inbox view
│       ├── transport.js             # Live (fetch + SSE) vs Static (localStorage + Copy/Download)
│       └── styles.css               # V4 Split Studio Light/Dark tokens (zero framework)
├── dist/                            # Built static assets (included in npm package & release tarballs)
├── adapters/
│   ├── pi/qsheet.ts                 # Optional ~65-line Pi status badge + qsheet_present tool
│   └── mcp/server.mjs               # Optional ~60-line stdio MCP wrapper for shell-less clients
├── examples/
│   ├── kitchen-sink.md              # All primitives + diagrams + math + annotations (CI demo source)
│   ├── matrix-32.md                 # 4-variant × 8-screen 2D gallery showcase
│   ├── pr-triage.md                 # Multi-PR triage + Slack draft
│   └── rfc-report.md                # mode: report spec review with inline annotations
├── docs/                            # GitHub Pages root (deployed by Actions)
│   ├── index.html                   # Pitch, 1-prompt install box, install tabs, demo links
│   └── demo.html                    # CI-generated via `qsheet render examples/kitchen-sink.md --static`
├── scripts/
│   └── setup.sh                     # Idempotent build/link helper for git-clone forkers
├── test/                            # node --test suite (zero external test runner needed)
├── .github/workflows/
│   ├── ci.yml                       # Node 22 unit + HTTP/SSE + static compile + Playwright matrix checks
│   └── pages.yml                    # Dogfoods `qsheet render examples/kitchen-sink.md --static -o docs/demo.html`
├── package.json                     # Zero runtime dependencies; `bin: { "qsheet": "./bin/qsheet.mjs" }`
├── LICENSE                          # MIT
└── README.md                        # "Canonical hackable reference — install in 10s or fork"
```

### 8.2 Pinned Offline Frontend Bundle

- **Zero external CDNs at runtime.** Every dependency is pinned to exact versions in `web/package.json` + `web/pnpm-lock.yaml` and bundled by `web/build.mjs` into `dist/core.js`, `dist/core.css`, and lazy chunks `dist/vendor/{prism,mermaid,viz,katex,dompurify}.js`.
- **CLI YAML parsing:** Bundle a single ~15 KB ESM build of `js-yaml` inside `cli/vendor/js-yaml.mjs` (or zero-dep subset? No — real YAML block scalars, flow objects, and quoting need spec-compliant `js-yaml`; vendoring one pinned minified ESM file keeps runtime `node_modules` at **zero** while guaranteeing 100% YAML 1.2 fidelity in both CLI validation and browser).
- **Git hygiene:** Do not commit multi-MB `dist/vendor/*.js` blobs into git history. Publish prebuilt `dist/` inside the npm tarball (`qsheet`) and GitHub Release tarballs; `scripts/setup.sh` builds `dist/` locally in <2 s for `git clone` users.

### 8.3 Progressive Distribution Paths

1. **One-Prompt Agent Install** (hero box on `README.md` and `docs/index.html`):
   ```text
   Install qsheet from https://github.com/<owner>/qsheet so you can present interactive Markdown canvases to me:
   1. Install the CLI globally (`npm i -g qsheet`, or clone to ~/.local/share/qsheet and run `./scripts/setup.sh`).
   2. Install `skills/qsheet/SKILL.md` into my active agent harness (~/.claude/skills/ or ~/.agents/skills/).
   3. Run `qsheet doctor` and verify everything works. If I'm on a remote box over Tailscale or SSH, ask whether I want to configure `publicUrl`.
   ```
2. **Claude Code Plugin Marketplace (P0):** `/plugin marketplace add <owner>/qsheet` → `/plugin install qsheet@qsheet` (works immediately via `$CLAUDE_PLUGIN_ROOT/bin/qsheet.mjs`).
3. **Cross-Harness `npx skills`:** `npm i -g qsheet && npx skills add <owner>/qsheet -g` (plus optional `ln -s .../adapters/pi/qsheet.ts ~/.pi/agent/extensions/qsheet.ts`).
4. **Fork & Recombine:** README includes a 10-minute Architecture Map of the 6 core files and a 20-line recipe for adding a custom `qsheet:<widget>` block.

---

## 9. Phased Implementation Plan & Verification Checklist

Each milestone ends with runnable automated verification (`node --test` + Playwright headless browser checks).

### Milestone M1: Core Store, DSL Parser, Daemon & Security Gate
- **Build:**
  - `cli/dsl-parser.mjs`: frontmatter + `qsheet:*` fence extraction, YAML parsing, schema validation for all 5 block types (including 1D and 2D `qsheet:gallery`), deterministic prose block anchor generator, and `sig` hashing.
  - `cli/store.mjs`: atomic tmp-rename file store, 96-bit `g_*` IDs, revision creation, structural diff + `v(N-1) → vN` answer-preservation engine.
  - `cli/security.mjs` + `cli/daemon.mjs`: loopback HTTP server, SSE streams (`/api/events`, `/api/canvases/:id/events`), scoped `/c/:id/files/*` realpath jail, `Host`/`Origin`/`X-Qsheet-Request` CSRF gate, optional `QSHEET_TOKEN` cookie redirect.
  - `cli/commands.mjs` + `bin/qsheet.mjs`: `create`, `update`, `read`, `list`, `watch` (with replay-on-start, `--quiet-start`, and `fs.watch` fallback), `archive`, `serve`, `config`, `doctor`, and `cli/summary.mjs`.
- **Verification:**
  - `test/dsl-parser.test.mjs`: valid & malformed YAML error line numbers, `---` raw bodies, 1D vs 2D gallery validation, duplicate ID rejection.
  - `test/store-revisions.test.mjs`: `v1 → v2` preservation matrix (unchanged sig keeps user override, untouched default adopts new default, changed sig flags `needs_review`, invalid old value clears, removed ID hides).
  - `test/security.test.mjs`: rejects spoofed `Host` (DNS rebinding), rejects `POST` without `X-Qsheet-Request: 1`, rejects cross-origin `Origin` and `Sec-Fetch-Site: cross-site`, rejects `/c/:id/files/../../etc/passwd` traversal, verifies `QSHEET_TOKEN` `?t=` → `302` + `HttpOnly` cookie flow.
  - `test/watch-race.test.mjs`: submit happens *before* `qsheet watch --once --quiet-start --since-rev 1` starts → watcher emits `submitted` NDJSON immediately and exits `0`.

### Milestone M2: V4 Split Studio Shell, Core Primitives & Rich Output
- **Build:**
  - `web/build.mjs` + `web/src/styles.css` (exact Light/Dark tokens, zero uppercase, zero AI badges/buttons).
  - `web/src/app.js`, `transport.js`, `renderer.js`, `inbox.js`: split workspace, collapsible rail (`[`), Payload drawer (`p`), sticky footer (`Submit` / `Submit & Next →`), GFM + alerts + lazy Mermaid/DOT/KaTeX.
  - `web/src/blocks/{triage,choice,draft,annotations,html-sandbox}.js`.
- **Verification:**
  - Playwright E2E against live daemon: create canvas → verify quiet neutral preselection vs. solid teal override + 3px left bar → edit draft & verify Diff toggle → add prose text-selection annotation → submit → verify exact `QsheetResponse` JSON on disk and delta-first `qsheet read --format markdown`.
  - Verify `qsheet:html` iframe has `sandbox="allow-scripts"` (no `allow-same-origin`), passes `window.qsheet.setValue()` into response JSON, and rejects >64 KB payloads.
  - Verify Light and Dark theme contrast and zero `text-transform: uppercase` rules in computed styles.

### Milestone M3: 1D + 2D `qsheet:gallery` Matrix, 2D Lightbox & Lockstep 2-Up Compare
- **Build:**
  - `web/src/blocks/gallery.js`: flat 1D grid AND 2D Variant × Screen matrix with sticky column/row headers, `Transpose` (`t`), `Compact | Medium | Large` density, deterministic blind shuffle + `allow_unblind` reveal (`b`), per-variant and optional per-cell notes.
  - Full 2D keyboard navigation (`←`/`→` variants on same screen, `↑`/`↓` screens on same variant, `Space` 2D Lightbox, `c` pin for lockstep 2-Up Compare, `Enter` pick, `f` Fit vs `1:1`).
- **Verification:**
  - Playwright E2E on `examples/matrix-32.md` (4 variants × 8 screens = 32 images):
    - Arrow navigation preserves screen index on `←`/`→` and variant index on `↑`/`↓`.
    - `Space` opens Lightbox on exact focused `(variant, screen)` cell.
    - `c` pins variant into 2-Up Compare; pressing `↓` advances both left and right panes to the next screen together; pressing `→` cycles right pane variant.
    - `t` transposes axes without losing selected variant or typed notes.
    - Blind mode masks labels across reload in deterministic order and maps submission back to real `variant.id` + `blind_order`.

### Milestone M4: Static Compiler, Revisions UI & Remote/Tailscale Flows
- **Build:**
  - `cli/static-compiler.mjs` (`qsheet render --static` with selective engine inlining + `--inline-images` + `--assets-dir`).
  - Browser mid-edit revision banner (`Load v2 (preserving your K edits)`), `Diff vs v1` prose diff toggle, and read-only historical revision viewer (`?rev=1`).
  - `cli/tailscale.mjs`: `publicUrl` precedence, SSH hint, `qsheet doctor` Funnel warning.
- **Verification:**
  - `qsheet render examples/kitchen-sink.md --static -o /tmp/demo.html` opens directly via `file://` in Playwright with **zero network requests**, renders Mermaid + DOT + KaTeX, and produces valid `QsheetResponse` JSON on static Submit.
  - Plain interactive `.md` without diagrams compiles to `< 90 KB` standalone HTML.
  - Live `qsheet update` while browser holds unsaved `draft.json` displays non-blocking banner and merges answers cleanly per Section 4.2 rules.

### Milestone M5: Packaging, Cross-Harness Adapters & CI GitHub Pages Demo
- **Build:**
  - `skills/qsheet/SKILL.md` + `skills/qsheet/references/syntax.md` (Claude Code P0 `Monitor` workflow, `$CLAUDE_PLUGIN_ROOT` fallback, Codex sandbox fallback, Pi instructions).
  - `.claude-plugin/{marketplace.json,plugin.json}`, `adapters/pi/qsheet.ts`, `adapters/mcp/server.mjs`, `scripts/setup.sh`.
  - `docs/index.html`, `.github/workflows/ci.yml`, `.github/workflows/pages.yml` (CI builds `docs/demo.html` from `examples/kitchen-sink.md`), `README.md`, MIT `LICENSE`.
- **Verification:**
  - Fresh `npm pack` tarball installs globally in a clean temp prefix with zero `node_modules` installed and passes `qsheet doctor`.
  - Claude Code local plugin load (`--plugin-dir ./qsheet`) executes `SKILL.md` via `$CLAUDE_PLUGIN_ROOT/bin/qsheet.mjs` without global install.
  - `pages.yml` workflow builds `docs/demo.html` cleanly and passes offline Playwright smoke check.
