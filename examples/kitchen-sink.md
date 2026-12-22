---
title: Kitchen Sink — All qsheet Blocks
session: qsheet-demo
harness: claude
summary: Try the review controls and compare banners
---
## Markdown, inline annotations & alerts

qsheet presents Markdown reviews and writes a structured response on submit. Select any text to annotate it, or use the margin + button.

Each canvas edit appends an immutable revision. Earlier proposals stay available without clobbering reviewer notes.

> [!NOTE]
> All interactive blocks serialize to one typed JSON response.

> [!WARNING]
> Review the migration before choosing Run.

> [!CAUTION]
> The example does not execute the proposed actions.

## Diagrams & math

```mermaid
sequenceDiagram
    participant Agent
    participant Daemon
    participant Browser
    Agent->>Daemon: Publish Markdown
    Daemon->>Browser: SSE update
    Browser->>Daemon: Submit response
    Daemon-->>Agent: JSON event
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

| Engine | Purpose |
| --- | --- |
| Mermaid | Sequence diagrams |
| Graphviz | Dependency graphs |
| KaTeX | Typeset math |

```js
const response = { revision: 1, status: 'submitted' };
```

A small footnote explains the format.[^format]

[^format]: Responses use schema version 1.0.

```qsheet:choice
id: features
prompt: Included capabilities
mode: multi
layout: chips
default: [zero_deps, static]
options:
  - { value: typescript, label: TypeScript }
  - { value: zero_deps, label: Zero runtime deps }
  - { value: dark, label: Dark mode }
  - { value: tailscale, label: Tailscale }
  - { value: static, label: Static HTML }
```

```qsheet:choice
id: transport
prompt: Local transport
default: local
allow_other: true
other_placeholder: Describe your transport
options:
  - { value: local, label: Localhost only }
  - { value: tailnet, label: Tailscale serve (tailnet HTTPS) }
```

```qsheet:triage
id: release_actions
title: Release actions
actions: [Run, Skip]
columns:
  - { key: summary, label: Action }
  - { key: detail, label: Details, type: code }
rows:
  - id: migration
    cells: { summary: Run migration, detail: 0014_canvas_revisions.sql }
    default: Run
  - id: publish
    cells: { summary: Publish npm package, detail: Dry-run passed }
    default: Skip
```

```qsheet:draft
id: changelog
label: Release changelog draft
format: markdown
---
## v0.1.0 — qsheet

- Added interactive Markdown review blocks.
- Added immutable revisions and structured JSON responses.
```

```qsheet:html
id: budget
label: Latency vs. monthly spend tradeoff
height: 140
default: { latency: 120, spend: 340 }
---
<style>body{font:13px -apple-system,BlinkMacSystemFont,sans-serif;color:#17202a;margin:16px;background:#fff}label{display:inline-grid;gap:8px;margin-right:24px}input{accent-color:#0f766e}output{display:block;margin-top:18px}</style>
<label>Target p99 latency <input id="latency" aria-label="Target latency" type="range" min="40" max="400" value="120"></label>
<label>Monthly spend <input id="spend" aria-label="Monthly spend" type="range" min="50" max="1200" value="340"></label>
<output id="readout"></output>
<script>
const initial = window.qsheet.initialValue;
latency.value = initial.latency; spend.value = initial.spend;
function update(send) { const value={latency:Number(latency.value),spend:Number(spend.value)};readout.textContent=value.latency+' ms · $'+value.spend+'/mo';if(send)window.qsheet.setValue(value); }
latency.oninput=spend.oninput=()=>update(true);update(false);
</script>
```

## 1D variant gallery

```qsheet:gallery
id: banner_variant
prompt: Pick the release header direction
mode: single
columns: 3
default: B
allow_variant_notes: true
variants:
  - { id: A, src: './assets/matrix/a-home.svg', label: Crisp neutral }
  - { id: B, src: './assets/matrix/b-home.svg', label: Compact dense }
  - { id: C, src: './assets/matrix/c-home.svg', label: Editorial hairline }
```
