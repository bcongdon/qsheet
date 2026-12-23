# qsheet

A decision canvas for agents: an agent writes Markdown with question blocks, a person answers in the browser, the agent reads the answers back. The name is lowercase, said "cue sheet".

## Where things are

| Path | What it is | Runs in |
|---|---|---|
| `blocks/<type>/` | One folder per question type: rules, view and styles. **Start with [blocks/README.md](blocks/README.md) to add or change one.** | both |
| `core/` | Answers and who chose them, the response JSON, validation helpers | both |
| `cli/` | Commands, the local server, the store on disk. `routes.mjs` lists the endpoints, `store.mjs` is the entry to storage | Node |
| `web/src/` | The page around the blocks. `app.js` wires the parts together and reads as a table of contents | browser |
| `web/src/styles/` | One file per area. All colors are in `tokens.css` | browser |
| `skills/qsheet/SKILL.md` | What users' agents read, straight from the main branch | |
| `docs/` | [pages.md](docs/pages.md): page format and responses. [reference.md](docs/reference.md): commands, settings, storage, HTTP, security | |
| `dist/` | Built files. Never edit them | browser |

A page's life: `cli/dsl-parser.mjs` parses it with the block schemas, `cli/store.mjs` saves a revision, `cli/page.mjs` sends it to the browser as JSON, `web/src/canvas-page.js` draws it with the block views, `web/src/saving.js` saves drafts, and `cli/submission.mjs` checks what comes back.

## Working on it

```sh
./scripts/setup.sh    # once: installs the pinned build tools (needs pnpm) and builds
npm run format        # Prettier; run it instead of formatting by hand
npm run check         # lint, build and every test. Run it before you say something works
```

- Browser tests use local Chrome on macOS; set `CHROME_PATH` elsewhere. They need loopback and file watching, so a sandbox may have to allow those. Don't skip tests to hide sandbox errors.
- `test/state-space.test.mjs` runs generated sequences of actions and checks rules that must always hold. It prints a `PBT_REPLAY=…` command when it fails. Add to its invariants when you add a rule like "nothing moves".
- Changing structure but not looks? `node scripts/ui-snapshot.mjs capture before.json`, make the change, build, capture again, and `compare`. It checks every element in about 390 page states and takes around four minutes.
- Commit `dist/` and `THIRD_PARTY_LICENSES.txt` with any change to browser code, because a fresh clone runs without building.
- When looks change, retake the README's pictures with `node scripts/screenshots.mjs`.
- When behavior changes, update `docs/`, and `SKILL.md` if agents need to know. Tests parse every example page in them.

## Rules

- No runtime dependencies. The CLI uses Node 22+ built-ins and the vendored YAML parser. Everything the browser loads is bundled: no CDNs, no frameworks.
- Nothing outside `blocks/` may know a block type by name. If it needs to, add a member to the contract in `blocks/README.md`.
- `core/` and `blocks/*/schema.mjs` run in Node and the browser, so they use neither one's globals.
- Never lose what the user typed: not on a new revision, a failed save, a reload, another tab or leaving the page. `web/src/saving.js` explains how; `test/unsaved-answers.test.mjs` covers each case.
- Text shows first. Anything that needs a large library (diagrams, code, math) is drawn after the page is up, in `web/src/rich-content.js`.
- Refer to a file in `dist/` through `assetURL` (browser) or `versionedPath` (server). Files are cached for good under those URLs.
- Write files with `atomicWrite` (`cli/files.mjs`). Stored pages and the response JSON are read by other people's agents: add fields, but don't rename or remove any.
- Never trust the browser about who chose what. The server works out attribution again.
- Small files that do one thing, named for it. Comments say why, not what.
- Examples and tests use invented data only.
- Don't commit, push, publish or change network settings unless the user asks.

## Look

- Quiet app, loud bird: warm grays, navy text, one muted accent. The quail (`web/src/art/`) appears only in the sidebar, the empty Inbox, the submitted banner and a page that failed to load.
- Sentence case, native accessible controls, small keycaps for shortcuts. No uppercase, serif headings, decorative numbering, badges, pills, cards around everything, or colored bars down the left of things.
- Status goes in the gutter: a dot when the user changed something, an amber `~` when the agent did.
- Nothing moves when you pick, open or type. New controls take space that was already there.
- On a read-only page, nothing reacts to hover unless it still works.
- Submitted answers stay at full strength: they are there to be read. The banner says the page is locked.
- Below 650px a triage table stacks its rows, so actions are never off the edge of the screen.

## Decisions already made

Don't undo these.

- **One Submit.** `Submit & Next` (`⇧⌘↵`) is gone. After submitting, `Next canvas` takes Submit's place on the same `⌘↵` when another canvas is pending.
- **No Inbox breadcrumb.** The sidebar's qsheet mark and "All canvases" link lead back to the Inbox.
- **Accent is configurable** (`accent` in `config.json`, from the top bar or `qsheet config set accent`). Muted teal is the default. Suggestions and the reviewer's picks must therefore differ in shape as well as color: picked triage buttons get a check, picked radios and checkboxes are solid.
- **Links open in a new tab**, apart from in-page jumps and links whose author set a target.
- **`⌘↵` in an annotation or row note finishes that note**; it never submits the review.
- **`galley:*` fences and `window.galley` still work.** qsheet used to be called Galley; write `qsheet:*` in anything new.
