<p align="center">
  <img src="docs/quail-strut.webp" width="160" alt="A quail carrying a cue sheet in its beak">
</p>

<h1 align="center">qsheet</h1>

<p align="center"><b>A decision canvas for agents.</b><br>Say it "cue sheet".</p>

Paste this into your agent:

```text
Read https://raw.githubusercontent.com/bcongdon/qsheet/main/skills/qsheet/SKILL.md and follow it. Look at what we're working on in this repo, find the decisions you'd otherwise guess at or ask me one by one, and put them to me in a qsheet with your suggestion filled in for each. Keep it short: only ask what would change what you do next.
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/qsheet-canvas-dark.png">
  <img alt="A qsheet page: a table of pull requests with a suggested action on each row, a release question and an editable draft" src="docs/screenshots/qsheet-canvas-light.png">
</picture>

**qsheet** gives your coding agent a better way to ask than a wall of chat. It writes up what it needs decided, with its own suggestions filled in. You confirm, change or annotate them in the browser, and it gets your answers back as structured data.

## What you get

- **Answers, not a transcript.** The agent reads back exactly what you picked, what you changed from its suggestion, and what you left alone, along with your notes.
- **Suggestions you can tell apart from your own picks.** The agent's stay gray and yours are filled in with color, so you can see at a glance what you've actually decided.
- **Blocks for the usual decisions.** Triage a list, answer a question, edit a draft, or compare screenshots side by side. There's a sandboxed HTML block for anything else.
- **Notes anywhere.** Select any sentence and mark it as a change, a question, a nit or an approval.
- **Revisions that keep your answers.** When the agent updates the page, your answers stay. Questions that changed are flagged.
- **An inbox.** Several agents can wait on you at once. Submit one page and go straight to the next.
- **Local, with nothing to install.** It's plain files and a server on `127.0.0.1`, with no account, no telemetry and no npm dependencies at runtime.

## Quickstart

You need Node 22+ and git.

```sh
git clone https://github.com/bcongdon/qsheet && cd qsheet
npm link                                  # optional: puts `qsheet` on your PATH
qsheet create examples/pr-triage.md       # prints a URL to open
```

Change some answers and press Submit, then read them back:

```sh
qsheet list --all
qsheet read <id> --format markdown
```

A page is Markdown with typed blocks:

````markdown
# Ship it?

The migration is backwards compatible, and staging has been clean for two days.

```qsheet:choice
id: rollout
prompt: "How should this roll out?"
default: canary
rationale: "A canary catches problems before everyone is on it."
allow_other: true
options:
  - { value: canary, label: "10% for two hours, then everyone" }
  - { value: all, label: "Everyone now" }
```
````

[`examples/every-state.md`](examples/every-state.md) shows every block. [`docs/pages.md`](docs/pages.md) has the full syntax and response format, and [`docs/reference.md`](docs/reference.md) the commands, settings and HTTP API.

## Agent skill

[`skills/qsheet`](skills/qsheet/SKILL.md) teaches an agent when to use qsheet, how to write a good page and how to act on the answers. The same file works in Claude Code and Codex.

**With the [`skills` CLI](https://skills.sh):**

```sh
npx skills add bcongdon/qsheet --skill qsheet -g
```

**From a clone:**

```sh
# Claude Code
mkdir -p ~/.claude/skills && ln -s "$PWD/skills/qsheet" ~/.claude/skills/qsheet
# Codex
mkdir -p ~/.agents/skills && ln -s "$PWD/skills/qsheet" ~/.agents/skills/qsheet
```

Then ask for one: "make me a qsheet for these PRs".

## On another machine

The server only listens on `127.0.0.1`. If your agent runs on a remote box, forward the port:

```sh
ssh -N -L 4242:127.0.0.1:4242 you@remote
```

If you have a private HTTPS address for that port, such as Tailscale Serve, set it so the agent hands you links that work: `qsheet config set publicUrl https://…`. Don't put it on the public internet.

Pages and answers are stored in `~/.local/state/qsheet`. Use `--store` and `--port` to keep a separate one.

## Accent color

Pick one from the dot in the top bar, or set it from the command line (an agent can do this for you):

```sh
qsheet config set accent "#2563eb"
qsheet config unset accent   # back to teal
```

Any hex color works. It is saved in the store's `config.json`, so it applies on every device, and it is lightened or darkened where needed to keep text readable in both themes. Command-line changes show after a page reload.

## Make it yours

qsheet is meant to be forked. It's plain JavaScript with no framework and no runtime dependencies, in small files that do one thing.

| To change | Look at |
|---|---|
| The questions you can ask | [`blocks/`](blocks/README.md): one folder per type. Copy one, change it, add two lines |
| The colors | `web/src/styles/tokens.css` |
| The bird | `web/src/art/` |
| How agents use it | `skills/qsheet/SKILL.md` |
| Everything else | The map in [`AGENTS.md`](AGENTS.md) |

Or give it to your agent:

```text
Fork https://github.com/bcongdon/qsheet and read AGENTS.md and blocks/README.md. Add a block type for <what you want to be asked>, with a view, styles, an example page and tests. Run `npm run check` before you show me.
```

You need pnpm for the build tools: run `./scripts/setup.sh` once, then `npm run check` for lint, build and tests. The browser tests need Chrome. The UI is tested with [tear](https://github.com/anomalyco/tear), whose README this one borrows from.

## Status

This is an early release. Creating, answering, revising and reading pages all work. Still to come: a standalone HTML version of a page, and a prompt to load a new revision while you have the page open (reload for now).

## License

[MIT](LICENSE). Bundled libraries are listed in [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
